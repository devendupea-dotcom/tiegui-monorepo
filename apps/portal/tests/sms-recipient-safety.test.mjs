import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { normalizeE164 } from "../lib/phone.ts";

// Inject only synthetic data and fail if these paths try to reach a provider.
function load(path, dependencies = {}) {
  const source = readFileSync(new URL("../" + path, import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  const fixtures = { normalizeE164, ...dependencies };
  vm.runInNewContext(compiled.outputText, { exports, require: () => fixtures });
  return exports;
}

const recipient = "+12065550100";
const other = "+12065550101";
const missing = [null, "", "  ", "not a number"];

test("empty inbound numbers never match an empty contact or an old lead reference", async () => {
  const { ensureLeadAndContactForInboundPhone } = load("lib/lead-contact-resolution.ts");
  for (const phoneE164 of missing) {
    const result = await ensureLeadAndContactForInboundPhone({}, {
      orgId: "org", existingLeadId: "lead", phoneE164,
    });
    assert.equal(result.leadId, null);
    assert.equal(result.contactId, null);
  }
});

test("manual send and caller blocking reject missing numbers after access checks, before mutations", async () => {
  let checked = 0;
  const deps = {
    prisma: { lead: { findUnique: async () => ({ id: "lead", orgId: "org", phoneE164: null }) } },
    NextResponse: { json: Response.json },
    AppApiError: class extends Error {
      constructor(message, status) { super(message); this.status = status; }
    },
    normalizeManualSmsIdempotencyKey: () => "send-key",
    requireAppApiActor: async () => ({ id: "actor" }),
    assertOrgWriteAccess() {},
    assertOrgReadAccess() {},
    assertCanMutateLeadJob: async () => { checked += 1; },
    canManageAnyOrgJobs: () => false,
  };
  for (const path of ["app/api/inbox/send/route.ts", "app/api/leads/[leadId]/spam/route.ts"]) {
    const { POST } = load(path, deps);
    const res = await POST({ json: async () => ({ leadId: "lead", body: "test" }) }, { params: { leadId: "lead" } });
    assert.equal(res.status, 422);
    assert.match((await res.json()).error, /valid phone number/i);
  }
  assert.equal(checked, 2);
});

test("intake, conversation and manual send stop before lookup, linking, or sending to an absent phone", async () => {
  const lead = { id: "lead", orgId: "org", phoneE164: null };
  const organization = { id: "org", intakeAutomationEnabled: true, smsFromNumberE164: other };
  const prisma = { lead: { findUnique: async () => lead }, organization: { findUnique: async () => organization } };
  const { getConversationLead } = load("lib/conversational-sms-state.ts", { prisma });
  const { advanceLeadIntakeFromInbound } = load("lib/intake-automation.ts", { prisma });
  const { sendManualLeadSms } = load("lib/manual-outbound-sms.ts", {
    prisma, canComposeManualSms: () => true,
    getPackageEntitlements: () => ({ canUseLiveSms: true }),
    resolveTwilioMessagingReadiness: () => ({ code: "ACTIVE" }),
  });
  for (const phoneE164 of missing) {
    lead.phoneE164 = phoneE164;
    assert.equal(await getConversationLead(lead.id), null);
    await advanceLeadIntakeFromInbound({ organization, leadId: lead.id, inboundBody: "hello" });
    const result = await sendManualLeadSms({ lead, body: "test" });
    assert.equal(result.deliveryState, "SUPPRESSED");
    assert.equal(result.liveSend, false);
  }
  lead.phoneE164 = recipient;
  assert.equal((await getConversationLead(lead.id)).phoneE164, recipient);
});

test("queue creation requires the active lead to still own that phone", async () => {
  let current = null;
  let inserted = 0;
  const tx = {
    lead: { findFirst: async ({ where }) => {
      assert.equal(where.id, "lead");
      assert.equal(where.orgId, "org");
      assert.equal(where.phoneE164, recipient);
      return current === where.phoneE164 ? { id: "lead" } : null;
    } },
    smsDispatchQueue: {
      findFirst: async () => null,
      create: async () => ({ id: String(++inserted) }),
    },
  };
  const { queueSmsDispatch } = load("lib/sms-dispatch-queue.ts", {
    prisma: { $transaction: run => run(tx) }, lockActiveLead: async () => true, addMinutes: date => date,
  });
  const input = { orgId: "org", leadId: "lead", toNumberE164: recipient, sendAfterAt: new Date() };
  for (const toNumberE164 of missing) assert.equal(await queueSmsDispatch({ ...input, toNumberE164 }), null);
  assert.equal(await queueSmsDispatch(input), null);
  current = other;
  assert.equal(await queueSmsDispatch(input), null);
  current = recipient;
  assert.equal((await queueSmsDispatch(input)).created, true);
  assert.equal(inserted, 1);
});

test("a claimed SMS is canceled without checking consent or sending when its recipient has changed", async () => {
  const jobs = [null, "", other, recipient].map((phoneE164, i) => ({
    id: String(i), status: "QUEUED", orgId: "org", toNumberE164: recipient, sendAfterAt: new Date(),
    lead: { orgId: i === 3 ? "other-org" : "org", phoneE164 },
  }));
  const canceled = [];
  const { processDueSmsDispatchQueue } = load("lib/sms-dispatch-queue.ts", {
    addMinutes: date => date,
    prisma: { smsDispatchQueue: {
      findMany: async () => jobs,
      findUnique: async ({ where, select }) => {
        assert.equal(select.lead.select.phoneE164, true);
        return jobs[Number(where.id)];
      },
      updateMany: async ({ where, data }) => {
        if (data.status === "FAILED") canceled.push(where.id);
        return { count: 1 };
      },
    } },
  });
  const summary = await processDueSmsDispatchQueue();
  assert.equal(summary.skippedStale, jobs.length);
  assert.equal(summary.sent, 0);
  assert.deepEqual(canceled, jobs.map(job => job.id));
});
