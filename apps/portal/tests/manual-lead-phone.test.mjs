import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { normalizeManualLeadPhone } from "../lib/phone.ts";

const route = ts.transpileModule(
  readFileSync(new URL("../app/api/leads/route.ts", import.meta.url), "utf8"),
  { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } },
).outputText;

class AppApiError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

function fixture(allow = true, secondaryOwner = false) {
  const customers = [
    { id: "blank", orgId: "local", name: "Sample", phoneE164: null, email: "sample@example.test" },
    { id: "other", orgId: "other", name: "Other", phoneE164: "+12065550123" },
    { id: "match", orgId: "local", name: "Original", phoneE164: "+12065550123" },
  ];
  const writes = [], matches = [], alerts = [];
  const save = type => async ({ data }) => {
    const row = { ...data, id: type + writes.length };
    writes.push(row);
    if (type === "customer") customers.push(row);
    return row;
  };
  function find({ where }) {
    matches.push(where);
    return customers.filter(customer => Object.entries(where).every(([key, value]) => customer[key] === value));
  }
  const tx = {
    customer: { create: save("customer") }, lead: { create: save("lead") },
    leadNote: { create: save("note") }, event: { create: save("event") },
  };
  const deps = {
    AppApiError, normalizeManualLeadPhone, NextResponse: { json: Response.json },
    prisma: {
      user: { findMany: async () => [] },
      customer: { findMany: find, findFirst: params => find(params)[0] },
      $transaction: run => run(tx),
    },
    requireAppApiActor: async () => ({
      id: "owner", internalUser: false, orgId: "local", defaultOrgId: secondaryOwner ? "primary" : "local",
      accessSource: "organization_membership",
    }),
    assertCanCreateOrganicLead: async () => { if (!allow) throw new AppApiError("Denied", 403); },
    resolveActorOrgId: async () => "local", canManageAnyOrgJobs: () => secondaryOwner,
    addMinutes: (time, minutes) => new Date(time.getTime() + minutes * 60_000),
    parseUtcDateTime: input => new Date(input), syncLeadBookingState: () => "job",
    trackPortalEvent() {}, enqueueGoogleSyncJob() {}, hasLeadSeedSignal: () => false,
    capturePortalError(error) { if (!(error instanceof AppApiError)) throw error; },
    scheduleWorkspacePush(data, client) { assert.equal(client, tx); alerts.push(data.kind); },
    scheduleBookingPush(data, client) { assert.equal(client, tx); alerts.push("booking"); },
  };
  const exports = {};
  runInNewContext(route, { exports, require: () => deps });
  async function create(fields, manual = true) {
    const response = await exports.POST(new Request("https://example.test/api/leads", {
      method: "POST", headers: manual ? { "X-TieGui-Review-Matches": "1" } : {},
      body: JSON.stringify({ orgId: "ignored", name: " Sample ", ...fields }),
    }));
    return { status: response.status, ...await response.json() };
  }
  return { create, writes, matches, alerts };
}

test("name-only and email-only contact details create distinct records without a null phone lookup", async () => {
  const f = fixture();
  const ids = new Set();
  for (const fields of [{}, { phone: null }, { phone: "" }, { phone: "  ", email: " sample@example.test " }]) {
    const result = await f.create(fields);
    assert.equal(result.status, 200);
    assert.equal(result.customer.phoneE164, null);
    assert.equal(result.customer.email, fields.email?.trim() ?? null);
    assert.equal(result.lead.contactName, "Sample");
    assert.equal(result.lead.orgId, "local");
    assert.equal(result.lead.phoneE164, null);
    assert.equal(result.lead.customerId, result.customer.id);
    assert.notEqual(result.lead.customerId, "blank");
    assert.equal(result.linkedCustomerId, null);
    ids.add(result.customer.id);
  }
  assert.equal(ids.size, 4);
  assert.equal(f.matches.length, 0);
  assert.equal(f.writes.length, 8);
  assert.deepEqual(f.alerts, ["lead", "lead", "lead", "lead"]);
});

test("name, permission and phone validation still run before any lookup or write", async () => {
  const f = fixture();
  for (const fields of [{ name: " " }, { linkCustomerId: "blank" }, { phone: "   ", linkCustomerId: "match" },
    ...["123", "unknown", "bad2065550123", "+01234567890", "+1+2065550123", 2065550123, false, {}].map(phone => ({ phone }))]) {
    assert.equal((await f.create(fields)).status, 400);
  }
  assert.equal(f.matches.length + f.writes.length + f.alerts.length, 0);
  const denied = fixture(false);
  assert.equal((await denied.create({})).status, 403);
  assert.equal(denied.writes.length, 0);
});

test("manual entry reviews exact matches and cannot link stale or cross-workspace records", async () => {
  const f = fixture();
  const phone = "(206) 555-0123";
  const review = await f.create({ phone });
  assert.equal(review.status, 409);
  assert.deepEqual(review.possibleMatches.map(row => row.id), ["match"]);
  assert.equal((await f.create({ phone, linkCustomerId: "other" })).status, 404);
  assert.equal((await f.create({ phone: "+12065550124", linkCustomerId: "match" })).status, 404);
  assert.equal(f.writes.length, 0);
  const linked = await f.create({ phone, linkCustomerId: "match" });
  assert.equal(linked.lead.customerId, "match");
  assert.equal(linked.lead.phoneE164, "+12065550123");
  const existing = await f.create({ phone }, false);
  assert.equal(existing.linkedCustomerId, "match");
  assert.equal(existing.lead.customerId, "match");
  const separate = await f.create({ phone, ignorePossibleMatch: true });
  assert.notEqual(separate.lead.customerId, "match");
  assert.equal(separate.customer.phoneE164, "+12065550123");
});

test("a lead without a number can include a note, booking and both transactional alerts", async () => {
  const f = fixture();
  const result = await f.create({
    note: "Example", scheduleNow: true,
    schedule: { type: "ESTIMATE", startAt: "2027-01-01T12:00:00Z" },
  });
  assert.equal(result.status, 200);
  assert.equal(result.event.leadId, result.lead.id);
  assert.equal(result.event.customerId, result.customer.id);
  assert.equal(result.event.jobId, "job");
  assert.equal(f.writes.find(row => row.body === "Example").leadId, result.lead.id);
  assert.deepEqual(f.alerts, ["lead", "booking"]);
});

test("an authorized owner can self-schedule in a secondary workspace without opening assignments to outsiders", async () => {
  const f = fixture(true, true);
  const create = workerIds => f.create({
    scheduleNow: true, schedule: { type: "JOB", startAt: "2027-01-01T12:00:00Z", workerIds },
  });
  assert.equal((await create(["outsider"])).status, 400);
  assert.equal(f.writes.length, 0);
  for (const workers of [undefined, ["owner"]]) {
    const result = await create(workers);
    assert.equal(result.status, 200);
    assert.equal(result.event.assignedToUserId, "owner");
    assert.equal(result.event.orgId, "local");
  }
});
