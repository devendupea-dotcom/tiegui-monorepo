import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import * as receipts from "../lib/client-mutation-receipts.ts";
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
  let actorId = "owner", orgId = "local";
  const saved = new Map(), sideEffects = [];
  const dbKey = ({ orgId, idempotencyKey }) => JSON.stringify([orgId, idempotencyKey]);
  const clientMutationReceipt = {
    async createMany({ data }) {
      const id = dbKey(data);
      if (saved.has(id)) return { count: 0 };
      saved.set(id, { ...data, id, responseJson: null });
      return { count: 1 };
    },
    async findUnique({ where }) {
      return saved.get(dbKey(where.orgId_idempotencyKey)) ?? null;
    },
    async update({ where, data }) {
      Object.assign(saved.get(where.id), data);
    },
  };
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
    clientMutationReceipt,
    user: { findMany: async () => [] },
    customer: { create: save("customer"), findMany: find, findFirst: params => find(params)[0] },
    lead: { create: save("lead") },
    leadNote: { create: save("note") }, event: { create: save("event") },
  };
  const deps = {
    ...receipts, createHash, AppApiError, normalizeManualLeadPhone, NextResponse: { json: Response.json },
    prisma: {
      clientMutationReceipt,
      async $transaction(run) {
        const snapshot = new Map(saved);
        try { return await run(tx); }
        catch (error) {
          saved.clear();
          for (const [k, v] of snapshot) saved.set(k, v);
          throw error;
        }
      },
    },
    requireAppApiActor: async () => ({
      id: actorId, internalUser: false, orgId, defaultOrgId: secondaryOwner ? "primary" : "local",
      accessSource: "organization_membership",
    }),
    assertCanCreateOrganicLead: async () => { if (!allow) throw new AppApiError("Denied", 403); },
    resolveActorOrgId: async () => orgId, canManageAnyOrgJobs: () => secondaryOwner,
    addMinutes: (time, minutes) => new Date(time.getTime() + minutes * 60_000),
    parseUtcDateTime: input => new Date(input), syncLeadBookingState: () => "job",
    trackPortalEvent() { sideEffects.push("track"); }, enqueueGoogleSyncJob() { sideEffects.push("sync"); }, hasLeadSeedSignal: () => false,
    capturePortalError(error) { if (!(error instanceof AppApiError)) throw error; },
    scheduleWorkspacePush(data, client) { assert.equal(client, tx); alerts.push(data.kind); },
    scheduleBookingPush(data, client) { assert.equal(client, tx); alerts.push("booking"); },
  };
  const exports = {};
  runInNewContext(route, { exports, require: () => deps, URL });
  async function create(fields, manual = true, headers = {}) {
    const response = await exports.POST(new Request("https://example.test/api/leads", {
      method: "POST", headers: { ...(manual ? { "X-TieGui-Review-Matches": "1" } : {}), ...headers },
      body: JSON.stringify({ orgId: "ignored", name: " Sample ", ...fields }),
    }));
    return { status: response.status, ...await response.json() };
  }
  const check = headers => exports.GET(new Request("https://example.test/api/leads?orgId=" + orgId, { headers }));
  const changeScope = (actor, org) => { actorId = actor; orgId = org; };
  return { create, writes, matches, alerts, saved, check, changeScope, sideEffects };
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

test("lost Quick Add responses can be retried with and without a phone, even after the save creates a match", async () => {
  for (const phone of [null, "+12065550140"]) {
    const f = fixture();
    const payload = { name: "Same name", phone, note: "Measure deck", scheduleNow: true,
      schedule: { type: "JOB", startAt: "2027-01-01T12:00:00Z" } };
    const headers = { "Idempotency-Key": "first", "X-TieGui-Actor": "owner" };
    assert.deepEqual(await (await f.check(headers)).json(), { ok: true, lead: null });
    const first = await f.create(payload, true, headers);
    assert.equal(first.status, 200);
    for (let attempt = 0; attempt < 2; attempt++) {
      const retry = await f.create(payload, true, headers);
      assert.equal(retry.status, 200);
      assert.equal(retry.lead.id, first.lead.id);
      assert.equal(retry.replayed, true);
    }
    const result = await f.check(headers);
    assert.equal(result.headers.get("cache-control"), "private, no-store");
    assert.deepEqual(await result.json(), { ok: true, lead: { id: first.lead.id } });
    assert.deepEqual(f.alerts, ["lead", "booking"]);
    assert.deepEqual(f.sideEffects, ["sync", "track"]);
    assert.equal(f.writes.length, 4);
    assert.equal(f.saved.size, 1);
    assert.equal((await f.create({ ...payload, note: "Different" }, true, headers)).status, 409);
    assert.equal(f.writes.length, 4);
    if (!phone) {
      const separate = await f.create(payload, true, { "Idempotency-Key": "second" });
      assert.notEqual(separate.lead.id, first.lead.id);
    }
  }
});

test("reviewing an existing customer rolls back the receipt and permits a confirmed match", async () => {
  const f = fixture();
  const headers = { "Idempotency-Key": "link" };
  const fields = { phone: "+12065550123" };
  assert.equal((await f.create(fields, true, headers)).status, 409);
  assert.equal(f.saved.size, 0);
  const linked = { ...fields, linkCustomerId: "match" };
  const first = await f.create(linked, true, headers);
  assert.equal(first.customer.id, "match");
  assert.equal((await f.create(linked, true, headers)).lead.id, first.lead.id);
  assert.equal(f.writes.length, 1);
});

test("Quick Add keys are isolated by user and workspace and cannot replay as a changed account", async () => {
  const f = fixture();
  const headers = { "Idempotency-Key": "one" };
  for (const key of ["", "bad key", "x".repeat(161)]) {
    assert.equal((await f.create({}, true, { "Idempotency-Key": key })).status, 400);
  }
  assert.equal(f.writes.length, 0);
  for (const [actor, org] of [["owner", "local"], ["owner", "other"], ["manager", "other"]]) {
    f.changeScope(actor, org);
    assert.equal((await (await f.check(headers)).json()).lead, null);
    const result = await f.create({}, true, headers);
    assert.equal(result.status, 200);
    assert.equal((await (await f.check(headers)).json()).lead.id, result.lead.id);
  }
  assert.equal(f.saved.size, 3);
  const stale = { ...headers, "X-TieGui-Actor": "owner" };
  assert.equal((await f.create({}, true, stale)).status, 403);
  assert.equal((await f.check(stale)).status, 403);
  assert.equal((await fixture(false).check(headers)).status, 403);
  assert.equal(f.writes.length, 6);
});
