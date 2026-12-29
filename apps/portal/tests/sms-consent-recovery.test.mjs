import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

// Run the actual route, consent store, worker, eligibility checks and transport
// with no database, credentials, network, or provider clients in the sandbox.
const modules = new Map();
function load(path, deps) {
  if (!modules.has(path)) {
    const source = readFileSync(new URL("../" + path + ".ts", import.meta.url), "utf8");
    modules.set(path, ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText);
  }
  const exports = {};
  runInNewContext(modules.get(path), {
    exports, require: () => deps, Response, Date, process: { env: { TWILIO_SEND_ENABLED: "true" } },
    console: { warn() {}, error() {}, info() {} },
  });
  return exports;
}

const orgId = "synthetic";
const phone = "+12535550106";
const sender = "+12535550105";
function fixture({ endeavor = false } = {}) {
  let state = {
    pending: [], messages: [], received: 0, consent: "OPTED_IN", lead: { id: "abc", status: "NEW" },
    queue: ["scheduled"], fee: 0, replies: 0, sends: 0, updates: 0,
  };
  const faults = { remove: false, save: false, reserve: false };
  const matches = (where, row) => Object.entries(where).every(([k, v]) => v === undefined || v === row[k]);
  const prisma = {
    async $transaction(run) {
      const previous = structuredClone(state);
      try { return await run(prisma); }
      catch (error) { state = previous; throw error; }
    },
    organization: {
      findFirst: () => ({ id: orgId, name: "Test business" }),
      findUnique: () => ({ id: orgId, package: "MANAGED", smsMonthlyLimit: 0 }),
    },
    lead: {
      findUnique: () => state.lead,
      findFirst: () => null, update() {},
      updateMany: ({ data }) => { state.lead.status = data.status; },
    },
    leadConversationState: { updateMany: ({ data }) => { state.stage = data.stage; } },
    smsDispatchQueue: {
      updateMany({ where }) {
        assert.equal(where.orgId, orgId);
        assert.equal(where.toNumberE164, phone);
        assert.equal(where.status, "QUEUED");
        state.queue = [];
      },
    },
    message: {
      findUnique: ({ where }) => state.messages.find(row => matches(where, row)),
      findFirst: ({ where }) => {
        assert.equal(where.orgId, orgId);
        assert.equal(where.fromNumberE164, phone);
        assert.equal(where.lead.deletedAt, null);
        return state.lead ? { lead: state.lead } : null;
      },
      create({ data }) {
        const row = { ...data, id: "fixture-" + state.messages.length };
        state.messages.push(row);
        if (data.direction === "OUTBOUND") state.replies++;
        return row;
      },
    },
    organizationUsage: {
      upsert({ create }) { state.received += create.smsReceivedCount || 0; },
      updateMany() {
        state.fee++;
        if (faults.reserve) state.pending.push({ orgId, phoneE164: phone, keyword: "STOP" });
        return { count: 1 };
      },
      findUnique: () => ({ smsSentCount: state.fee, smsCostEstimateCents: state.fee }),
      update() { state.fee--; },
    },
    smsConsentCommand: {
      create({ data }) {
        if (faults.save) throw Error("Simulated unavailable receipt store");
        assert.deepEqual(Object.keys(data).sort(), ["id", "keyword", "orgId", "phoneE164"]);
        state.pending.push({ ...data, createdAt: new Date(), sequence: BigInt(state.received) });
      },
      findFirst: ({ where }) => state.pending.find(row => matches(where, row)),
      findMany: ({ where, orderBy, take }) => {
        assert.equal(orderBy.sequence, "asc");
        return state.pending.filter(row => matches(where, row)).slice(0, take);
      },
      delete({ where }) {
        if (faults.remove) throw Error("Simulated interrupted transaction");
        state.pending = state.pending.filter(row => row.id !== where.id);
      },
      groupBy: ({ where }) => state.pending.filter(row => matches(where, row)).slice(0, 1),
    },
    smsConsent: {
      findUnique: () => ({ status: state.consent, source: "TWILIO_START" }),
      upsert({ create }) {
        assert.equal(create.orgId, orgId);
        assert.equal(create.phoneE164, phone);
        assert.ok(["START", "STOP"].includes(create.lastMessageBodyPreview));
        state.consent = create.status;
        state.updates++;
        return create;
      },
    },
  };
  const deps = {
    prisma, Prisma: { DbNull: null, JsonNull: null }, normalizeE164: value => value,
    normalizeEnvValue: value => value, startOfUtcMonth: value => value,
    lockInboundLeadPhone(tx, org, value) {
      assert.equal(tx, prisma);
      assert.equal(org, orgId);
      assert.equal(value, phone);
    },
    getTwilioOrgRuntimeConfigByAccountSid: () => ({ organizationId: orgId, status: endeavor ? "PAUSED" : "ACTIVE", phoneNumber: sender }),
    ENDEAVOR_CALLBACK_ORG: endeavor ? orgId : "endeavor",
    allowsEndeavorInbound: (workspace, to) => endeavor && workspace === orgId && to === sender,
    scheduleWorkspacePush() {},
    isEmailDeliveryConfigured: () => false,
    handleConversationalSmsInbound: () => { state.sends++; },
    validateTwilioWebhook: () => ({ ok: true }), routeDemoInbound: () => null,
    ensureLeadAndContactForInboundPhone: () => ({ leadId: "abc" }),
    findBlockedCallerByPhone: () => null, buildCommunicationIdempotencyKey: () => "test",
    upsertCommunicationEvent() {}, recordOutboundSmsCommunicationEvent() {},
    practiceWorkspace: { licenseNumber: "sample" },
    getPackageEntitlements: () => ({ canUseLiveSms: true }),
    getTwilioOrgRuntimeConfigByOrgId: () => ({ status: "ACTIVE", phoneNumber: sender }),
    checkSlidingWindowLimit: () => ({ ok: true }), getConfiguredBaseUrl: () => null,
    sendTwilioMessageWithConfig: () => { state.sends++; return { ok: true }; },
    mapTwilioInitialSendStatus: () => "SENT",
  };
  for (const name of ["sms-compliance", "sms-consent", "sms-outbound-compliance", "sms-consent-recovery", "sms"]) {
    Object.assign(deps, load("lib/" + name, deps));
  }
  const { POST } = load("app/api/twilio/sms/inbound/route", deps);
  return {
    state: () => state, faults, drain: deps.drainSmsConsentCommands,
    send: () => deps.sendOutboundSms({ orgId, toNumberE164: phone, body: "fixture" }),
    async inbound(Body, MessageSid = "test-1", OptOutType = "") {
      const result = await POST(new Request("https://example.test/inbound", {
        method: "POST",
        body: new URLSearchParams({ AccountSid: "fixture", From: phone, To: sender, Body, MessageSid, OptOutType }),
      }));
      return { status: result.status, response: await result.text() };
    },
  };
}

test("an interrupted STOP never confirms early, suppresses sends and safely resumes on redelivery", async () => {
  const f = fixture();
  f.faults.remove = true;
  const failed = await f.inbound("STOP");
  assert.equal(failed.status, 503);
  assert.doesNotMatch(failed.response, /unsubscribed|<Message>/);
  assert.equal(f.state().consent, "OPTED_IN");
  assert.equal(f.state().replies, 0);
  assert.equal(f.state().pending.length, 1);
  assert.equal(f.state().lead.status, "NEW");
  assert.equal(f.state().queue.length, 1);
  assert.equal((await f.send()).compliance.code, "SMS_CONSENT_PENDING");
  assert.equal(f.state().sends, 0);
  assert.equal((await f.drain()).failed, 1);
  f.faults.remove = false;
  assert.match((await f.inbound("STOP")).response, /unsubscribed/);
  assert.doesNotMatch((await f.inbound("STOP")).response, /<Message>/);
  assert.equal(f.state().received, 1);
  assert.equal(f.state().replies, 1);
  assert.equal(f.state().consent, "OPTED_OUT");
  assert.equal(f.state().lead.status, "DNC");
  assert.equal(f.state().queue.length, 0);
  assert.equal(f.state().pending.length, 0);
  assert.equal((await f.send()).compliance.code, "SMS_CONSENT_OPTED_OUT");
  assert.equal(f.state().sends, 0);
});

test("a failed receipt rolls back the original SMS, then a retry creates exactly one receipt", async () => {
  const f = fixture();
  f.faults.save = true;
  await assert.rejects(f.inbound("STOP"), /receipt store/);
  assert.equal(f.state().received, 0);
  assert.equal(f.state().messages.length, 0);
  f.faults.save = false;
  assert.doesNotMatch((await f.inbound("carrier control", "sid", "STOP")).response, /<Message>/);
  assert.equal(f.state().received, 1);
  assert.equal(f.state().consent, "OPTED_OUT");
});

test("recovery is scoped to the requested workspace and survives a deleted lead without sending", async () => {
  const f = fixture();
  f.faults.remove = true;
  await f.inbound("STOP");
  f.state().lead = null;
  f.faults.remove = false;
  assert.equal((await f.drain({ orgId: "unrelated" })).processed, 0);
  assert.equal((await f.drain({ orgId })).processed, 1);
  assert.equal((await f.drain()).processed, 0);
  assert.equal(f.state().consent, "OPTED_OUT");
  assert.equal(f.state().queue.length, 0);
  assert.equal(f.state().sends + f.state().replies, 0);
});

test("STOP and START are applied in arrival order and an old replay cannot undo a newer choice", async () => {
  const f = fixture();
  f.faults.remove = true;
  await f.inbound("STOP", "one");
  const response = await f.inbound("START", "two");
  assert.equal(response.status, 503);
  assert.doesNotMatch(response.response, /re-subscribed/);
  assert.equal((await f.send()).compliance.code, "SMS_CONSENT_PENDING");
  f.faults.remove = false;
  assert.equal((await f.drain()).processed, 2);
  assert.equal(f.state().stage, "ASKED_WORK");
  assert.equal(f.state().queue.length, 0);
  assert.equal(f.state().consent, "OPTED_IN");
  assert.doesNotMatch((await f.inbound("STOP", "one")).response, /<Message>/);
  assert.equal(f.state().updates, 2);
  assert.equal(f.state().replies, 0);
  assert.equal((await f.send()).status, "SENT");
  assert.equal(f.state().sends, 1);
});

test("a STOP arriving during quota reservation blocks the final transport call and refunds usage", async () => {
  const f = fixture();
  f.faults.reserve = true;
  const result = await f.send();
  assert.equal(result.suppressed, true);
  assert.equal(result.compliance.code, "SMS_CONSENT_PENDING");
  assert.equal(f.state().fee, 0);
  assert.equal(f.state().sends, 0);
});


test("Endeavor receives a fresh customer text without starting an automation, and persists STOP without a second reply", async () => {
  const f = fixture({ endeavor: true });
  const sent = await f.inbound("Can someone answer a question about the home?", "SM" + "a".repeat(32));
  assert.doesNotMatch(sent.response, /<Message>/);
  assert.equal(f.state().received, 1);
  assert.equal(f.state().sends, 0);
  const stop = await f.inbound("STOP", "SM" + "b".repeat(32));
  assert.doesNotMatch(stop.response, /<Message>/);
  assert.equal(f.state().consent, "OPTED_OUT");
  assert.equal(f.state().replies, 0);
});
