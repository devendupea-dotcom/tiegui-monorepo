import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { normalizeWebsiteLeadPayload } from "../lib/public-website-leads.ts";
import { normalizeManualLeadPhone } from "../lib/phone.ts";
import { isActiveBookingEvent } from "../lib/booking-read-model.ts";
import { hasLeadSeedSignal } from "../lib/lead-seed-review.ts";
import * as compliance from "../lib/sms-compliance.ts";
import * as voice from "../lib/twilio-communication-events.ts";
import { selectOrgDispatchNotificationCandidate } from "../lib/org-owner-notification-core.ts";

// Exercise the real handlers without loading any database or provider clients.
const modules = new Map();
function load(path, dependencies) {
  if (!modules.has(path)) {
    const source = readFileSync(new URL("../" + path, import.meta.url), "utf8");
    modules.set(path, ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText);
  }
  const exports = {};
  vm.runInNewContext(modules.get(path), {
    exports, require: () => dependencies, Buffer, Response, URL,
    process: { env: {} }, console: { info() {}, warn() {}, error() {} },
  });
  return exports;
}

function fixture() {
  const pushes = [];
  let transaction = false;
  const prisma = {
    async $transaction(run) {
      transaction = true;
      try {
        return await run(prisma);
      } finally {
        transaction = false;
      }
    },
  };
  const dependencies = {
    prisma,
    NextResponse: { json: Response.json },
    scheduleWorkspacePush(input, tx) {
      assert.equal(transaction, true, "the source write and alert must share a transaction");
      assert.equal(tx, prisma);
      pushes.push({ ...input });
    },
    normalizeE164: (value) => value,
    normalizeManualLeadPhone,
    buildCommunicationIdempotencyKey: (...parts) => parts.join(":"),
    upsertCommunicationEvent: async () => ({ id: "communication" }),
    lockInboundLeadPhone: async () => {},
    findBlockedCallerByPhone: async () => null,
    hasLeadSeedSignal,
    isActiveBookingEvent,
  };
  return { pushes, prisma, dependencies };
}

test("booking alerts track actual local appointments, including start and end time changes", async () => {
  const { dependencies, pushes, prisma } = fixture();
  const { scheduleBookingPush } = load("lib/workspace-booking-push.ts", dependencies);
  const event = {
    id: "event-1", type: "JOB", provider: "LOCAL", status: "SCHEDULED",
    startAt: new Date(1000), endAt: new Date(2000),
  };
  const schedule = (changes, previous, holdId) => prisma.$transaction(tx => scheduleBookingPush({
    orgId: "org", actorUserId: "actor", event: { ...event, ...changes }, previous, holdId,
  }, tx));
  for (const change of [
    { type: "BLOCK" }, { type: "ADMIN" }, { type: "FOLLOW_UP" }, { type: "CALL" },
    { type: "DEMO" }, { provider: "GOOGLE" }, { status: "CANCELLED" }, { status: "COMPLETED" },
  ]) await schedule(change);
  await schedule({ status: "CONFIRMED", title: "New title", startAt: new Date(1000) }, event);
  await schedule({ status: "ON_SITE" }, event);
  assert.deepEqual(pushes, []);
  await schedule({});
  await schedule({ startAt: new Date(1300) }, event);
  await schedule({ endAt: new Date(2400) }, event);
  await schedule({ type: "ESTIMATE" }, undefined, "hold-1");
  assert.deepEqual(pushes, [
    "event:event-1:scheduled:1000:2000", "event:event-1:moved:1300:2000",
    "event:event-1:moved:1000:2400", "hold:hold-1:event:event-1",
  ].map((eventId) => ({ orgId: "org", actorUserId: "actor", kind: "booking", eventId })));
});

test("website intake alerts only for new non-fixture submissions in the verified source workspace", async () => {
  const { dependencies, pushes, prisma } = fixture();
  let result, signatureOk = true;
  prisma.websiteLeadSource = { findUnique: async () => ({
    id: "source", orgId: "verified", org: { portalVertical: "CONTRACTOR" }, active: true, hashedSecret: "test",
  }) };
  prisma.websiteLeadSource.update = async () => {};
  prisma.websiteLeadSubmissionReceipt = {
    findUnique: async () => result.status === 200 && !result.matchedExistingLead
      ? { createdLeadId: result.leadId, createdCustomerId: "customer" } : null,
    create: async () => ({ id: "receipt" }), update: async () => {},
  };
  prisma.customer = { findFirst: async () => null, create: async () => ({ id: "customer" }) };
  prisma.lead = { create: async () => ({ id: result.leadId }), updateMany: async () => {} };
  prisma.leadNote = { create: async () => {} };
  const { POST } = load("app/api/public/website-leads/route.ts", {
    ...dependencies, WEBSITE_LEAD_MAX_BODY_BYTES: 5000, healthIncident: async () => {},
    classifyWebsiteLeadReceiptReplay: existing => existing ? "duplicate" : "new",
    findRecentWebsiteIntakeLead: async () => result.matchedExistingLead ? { lead: { id: result.leadId } } : null,
    getClientIpFromHeaders: () => "127.0.0.1", checkSlidingWindowLimit: async () => ({ ok: true }),
    parseWebsiteLeadAuthHeaders: () => ({ ok: true, value: { sourceId: "source", idempotencyKey: "key" } }),
    parseWebsiteLeadTimestamp: () => ({ ok: true }), hashWebsiteLeadRequestBody: () => "hash",
    validateWebsiteLeadOrigin: () => ({ ok: true }), decryptIntegrationToken: () => "fixture",
    hashWebsiteLeadSourceSecret: () => "test", verifyWebsiteLeadSignature: () => signatureOk,
    normalizeWebsiteLeadPayload: (value) => ({ ok: true, value: { attribution: {}, ...value } }),
  });
  const submit = (name) => POST(new Request("https://example.test/intake", {
    method: "POST", body: JSON.stringify({ orgId: "wrong", name, phoneE164: "+12535550111" }),
  }));
  result = { leadId: "lead-1", status: 200 };
  assert.equal((await submit("Sample")).status, 200);
  result.matchedExistingLead = true;
  assert.equal((await submit("Sample")).status, 200);
  result = { leadId: "lead-2", status: 201 };
  assert.equal((await submit("QA Browser Lead")).status, 201);
  signatureOk = false;
  assert.equal((await submit("Sample")).status, 401);
  assert.deepEqual(pushes, []);
  signatureOk = true;
  assert.equal((await submit("Sample")).status, 201);
  assert.deepEqual(pushes, [{ orgId: "verified", kind: "lead", eventId: "lead-2" }]);
});

test("Endeavor email inquiries create a distinct customer, lead and project without phone matching or consent", async () => {
  const { dependencies, pushes, prisma } = fixture();
  const writes = {};
  const forbidden = () => assert.fail("email-only lead entered phone matching or SMS");
  prisma.websiteLeadSource = {
    findUnique: async () => ({
      id: "source", orgId: "verified", org: { portalVertical: "HOMEBUILDER" }, active: true,
      allowedOrigin: "https://endeavorhomesnw.com", hashedSecret: "test",
    }),
    update: async () => {},
  };
  prisma.websiteLeadSubmissionReceipt = {
    findUnique: async () => null, create: async () => ({ id: "receipt" }),
    update: async ({ data }) => { writes.receipt = data; },
  };
  prisma.customer = {
    findFirst: forbidden, update: forbidden,
    create: async ({ data }) => { writes.customer = data; return { id: "customer" }; },
  };
  prisma.lead = { create: async ({ data }) => { writes.lead = data; return { id: "lead" }; } };
  prisma.leadNote = { create: async () => {} };
  const { POST } = load("app/api/public/website-leads/route.ts", {
    ...dependencies, WEBSITE_LEAD_MAX_BODY_BYTES: 5000, healthIncident: async () => {},
    getClientIpFromHeaders: () => "127.0.0.1", checkSlidingWindowLimit: async () => ({ ok: true }),
    parseWebsiteLeadAuthHeaders: () => ({ ok: true, value: { sourceId: "source", idempotencyKey: "key" } }),
    parseWebsiteLeadTimestamp: () => ({ ok: true }), hashWebsiteLeadRequestBody: () => "hash",
    validateWebsiteLeadOrigin: () => ({ ok: true }), decryptIntegrationToken: () => "fixture",
    hashWebsiteLeadSourceSecret: () => "test", verifyWebsiteLeadSignature: () => true,
    classifyWebsiteLeadReceiptReplay: () => "new", normalizeWebsiteLeadPayload,
    findRecentWebsiteIntakeLead: forbidden, lockInboundLeadPhone: forbidden, recordManualSmsConsentChange: forbidden,
    createBuyerProjectForWebsiteLead: async ({ payload }) => { writes.project = payload; return { buyerProjectId: "project" }; },
  });
  const contact = { name: "Example Buyer", email: "example@example.com" };
  const response = await POST(new Request("https://example.test/intake", {
    method: "POST", body: JSON.stringify(contact),
  }));
  assert.equal(response.status, 201);
  assert.equal(writes.customer.email, contact.email);
  assert.equal(writes.project.email, contact.email);
  assert.equal(writes.lead.city, null);
  assert.equal(writes.project.smsOptIn, false);
  for (const row of [writes.customer, writes.lead, writes.project]) assert.equal(row.phoneE164, null);
  assert.equal(writes.receipt.createdBuyerProjectId, "project");
  assert.equal(writes.receipt.createdLeadId, "lead");
  assert.equal(writes.receipt.createdCustomerId, "customer");
  assert.deepEqual(pushes, [{ orgId: "verified", kind: "lead", eventId: "lead" }]);
});

test("manual lead and quick booking exclude the actor and use the resolved workspace", async () => {
  const { dependencies, pushes, prisma } = fixture();
  prisma.customer = { findMany: async () => [], create: async () => ({ id: "customer" }) };
  prisma.lead = { create: async () => ({ id: "lead" }) };
  prisma.event = { create: async ({ data }) => ({ ...data, id: "event", jobId: null }) };
  const { POST } = load("app/api/leads/route.ts", {
    ...dependencies, ...load("lib/workspace-booking-push.ts", dependencies),
    requireAppApiActor: async () => ({ id: "actor", internalUser: false }),
    resolveActorOrgId: async () => "org", assertCanCreateOrganicLead: async () => {},
    canManageAnyOrgJobs: () => false, parseUtcDateTime: (value) => new Date(value),
    addMinutes: (date, minutes) => new Date(date.getTime() + minutes * 60000),
    syncLeadBookingState: async () => "job", enqueueGoogleSyncJob: async () => {},
    trackPortalEvent: async () => {}, capturePortalError: async (error) => { throw error; },
  });
  const create = (name) => POST(new Request("https://example.test/leads", {
    method: "POST", body: JSON.stringify({
      name, phone: "+12535550123", orgId: "unverified", scheduleNow: true,
      schedule: { type: "ESTIMATE", startAt: "2027-01-01T10:00:00Z" },
    }),
  }));
  assert.equal((await create("QA Browser Lead")).status, 200);
  assert.deepEqual(pushes, []);
  assert.equal((await create("Sample Customer")).status, 200);
  assert.deepEqual(pushes, [
    { orgId: "org", actorUserId: "actor", kind: "lead", eventId: "lead" },
    { orgId: "org", actorUserId: "actor", kind: "booking", eventId: "event:event:scheduled:1798797600000:1798799400000" },
  ]);
});

function smsFixture({ paused, blocked, demo, denied, dnc, fail } = {}) {
  const { dependencies, pushes, prisma } = fixture();
  const messages = new Map();
  prisma.organization = { findFirst: async () => ({ id: "org", name: "Sample" }) };
  prisma.message = {
    findUnique: async ({ where }) => messages.get(where.providerMessageSid),
    create: async ({ data }) => {
      const row = { id: "message-" + (messages.size + 1) };
      messages.set(data.providerMessageSid, row);
      return row;
    },
  };
  prisma.lead = {
    findUnique: async () => ({ id: "lead", status: dnc ? "DNC" : "NEW" }),
    update: async () => {},
  };
  prisma.organizationUsage = { upsert: async () => { if (fail) throw new Error("rollback"); } };
  prisma.smsConsentCommand = { create: async () => {} };
  prisma.leadConversationState = prisma.smsDispatchQueue = { updateMany: async () => {} };
  const { POST } = load("app/api/twilio/sms/inbound/route.ts", {
    ...dependencies, ...compliance, Prisma: { DbNull: null },
    resolveSmsConsent: async () => ({ confirmed: true }),
    routeDemoInbound: () => demo ? new Response("demo") : null,
    getTwilioOrgRuntimeConfigByAccountSid: async () => ({ organizationId: "org", status: paused ? "PAUSED" : "ACTIVE" }),
    validateTwilioWebhook: () => ({ ok: !denied, status: 403, error: "denied" }),
    startOfUtcMonth: (date) => date, normalizeEnvValue: () => "",
    findBlockedCallerByPhone: async () => blocked ? { id: "blocked" } : null,
    ensureLeadAndContactForInboundPhone: async () => ({ leadId: "lead", createdLead: true }),
    handleConversationalSmsInbound: async () => {}, getSmsConsentState: async () => null,
    recordSmsStart: async () => {}, recordSmsStop: async () => {},
    recordOutboundSmsCommunicationEvent: async () => {},
  });
  return {
    pushes,
    inbound(Body = "Question", MessageSid = "sms-1", OptOutType = "") {
      return POST(new Request("https://example.test/sms", {
        method: "POST",
        body: new URLSearchParams({ AccountSid: "account", From: "+12535550123", To: "+12535550124", Body, MessageSid, OptOutType }),
      }));
    },
  };
}

test("inbound SMS on a new lead alerts once by saved message ID and retry stays quiet", async () => {
  const { inbound, pushes } = smsFixture();
  assert.equal((await inbound()).status, 200);
  assert.equal((await inbound()).status, 200);
  assert.deepEqual(pushes, [{ orgId: "org", kind: "message", eventId: "message-1" }]);
});

test("rejected, blocked, compliance, demo, unidentifiable and rolled-back texts never alert", async () => {
  for (const flag of ["paused", "blocked", "demo", "denied", "dnc"]) {
    const { inbound, pushes } = smsFixture({ [flag]: true });
    assert.equal((await inbound()).status, flag === "denied" ? 403 : 200);
    assert.deepEqual(pushes, [], flag);
  }
  for (const args of [["HELP"], ["STOP"], ["START"], ["Other", "sms-2", "STOP"], ["Message", ""]]) {
    const { inbound, pushes } = smsFixture();
    assert.equal((await inbound(...args)).status, 200);
    assert.deepEqual(pushes, [], args.join(" "));
  }
  const { inbound, pushes } = smsFixture({ fail: true });
  await assert.rejects(inbound(), /rollback/);
  assert.deepEqual(pushes, []);
});

test("voice start and subsequent outcome alert only for newly created, allowed callers", async () => {
  for (const scenario of ["allowed", "outcome-first", "blocked", "paused", "outbound", "caution", "voicemail", "unassessed"]) {
    const { dependencies, pushes, prisma } = fixture();
    let lead = null;
    prisma.customer = { findFirst: async () => ({ id: "customer" }) };
    prisma.lead = {
      findFirst: async () => lead,
      create: async () => (lead = { id: "lead" }),
      update: async () => {},
    };
    prisma.call = {
      upsert: async () => ({ id: "call" }),
      findUnique: async () => ({ id: "call", leadId: lead?.id }),
    };
    dependencies.findBlockedCallerByPhone = async () => scenario === "blocked" ? { id: "blocked" } : null;
    const resolver = load("lib/lead-contact-resolution.ts", dependencies);
    const { trackVoiceCallStart, recordVoiceDialOutcome } = load("lib/twilio-voice-webhook.ts", {
      ...dependencies, ...resolver, ...voice,
    });
    const form = new FormData();
    form.set("Direction", scenario === "outbound" ? "outbound-api" : "inbound");
    form.set("CallSid", "call-1");
    form.set("From", "+12535550123");
    form.set("To", "+12535550124");
    form.set("CallStatus", "completed");
    const input = {
      form, skipMissedCallRecovery: true,
      context: {
        organization: { id: "org" },
        twilioConfig: { status: scenario === "paused" ? "PAUSED" : "ACTIVE" },
      },
      riskAssessment: scenario === "unassessed" ? null : {
        disposition: scenario === "caution" ? "CAUTION" : scenario === "voicemail" ? "VOICEMAIL_ONLY" : "ALLOW",
      },
    };
    if (scenario !== "outcome-first") {
      const tracked = await trackVoiceCallStart(input);
      assert.equal("newLeadId" in tracked, false);
      assert.equal(tracked.status, "RINGING");
    }
    await recordVoiceDialOutcome(input);
    const expected = scenario === "allowed" || scenario === "outcome-first"
      ? [{ orgId: "org", kind: "lead", eventId: "lead" }] : [];
    assert.deepEqual(pushes, expected, scenario);
  }
});

test("dispatch changes use persisted event IDs and do not require an email or SMS channel", async () => {
  const { dependencies, pushes, prisma } = fixture();
  prisma.organization = { findUnique: async () => ({ id: "org" }) };
  prisma.job = { findFirst: async () => ({ dispatchStatus: "scheduled" }) };
  const { scheduleOrgDispatchPush, maybeSendOrgDispatchNotifications } = load("lib/org-owner-notifications.ts", {
    ...dependencies, selectOrgDispatchNotificationCandidate,
    dispatchCustomerNotificationJobSelect: { calendarEvents: {}, org: { select: { dashboardConfig: true } } },
    resolveTwilioVoiceForwardingNumber: async () => null,
    resolveOwnerAlertChannels: () => ({ hasAnyChannel: false }),
    ensureTimeZone: () => "UTC", dispatchStatusFromDb: (status) => status,
    getDispatchNotificationSchedule: () => ({ scheduledDate: "2027-05-03", scheduledStartTime: "11:00" }),
  });
  for (const [id, field] of [["first", null], ["moved", "scheduledDate"], ["other", "description"]]) {
    const source = {
      orgId: "org", jobId: "job", actorUserId: "actor",
      events: [{
        id, eventType: field ? "JOB_UPDATED" : "JOB_CREATED", createdAt: new Date(),
        metadata: field ? { changes: [{ field, from: "2027-05-02", to: "2027-05-03" }] } : null,
      }],
    };
    await prisma.$transaction(tx => scheduleOrgDispatchPush(tx, source));
    await maybeSendOrgDispatchNotifications(source);
  }
  assert.deepEqual(pushes, ["dispatch:first", "dispatch:moved"].map((eventId) => ({
    orgId: "org", actorUserId: "actor", kind: "booking", eventId,
  })));
});
