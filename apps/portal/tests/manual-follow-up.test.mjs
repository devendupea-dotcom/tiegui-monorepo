import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import test from "node:test";
import ts from "typescript";
import { deriveInboxFollowUp, needsInboxAttention } from "../lib/inbox-follow-up.ts";
import { compareDueLeads, editedReminder, visibleFollowUpWhere } from "../lib/manual-follow-up.ts";
import { fromDateTimeLocalInputValue, toDateTimeLocalInputValue } from "../lib/inbox-ui.ts";

const date = day => new Date(Date.UTC(2026, 11, day, 16));
const inbound = { at: date(16), kind: "text" };

test("a manual reminder becomes due on time, even after a reply or handling", () => {
  for (const resolution of [{ lastManualReplyAt: date(17) }, { handledThroughAt: date(16) }]) {
    const followUp = deriveInboxFollowUp({ inbound, ...resolution });
    const input = { followUp, manualFollowUpAt: date(20), nextFollowUpAt: date(10) };
    assert.equal(needsInboxAttention(input, date(19)), false);
    assert.equal(needsInboxAttention(input, date(20)), true);
    assert.equal(needsInboxAttention(input, date(21)), true);
    assert.equal(needsInboxAttention({ ...input, manualFollowUpAt: null }, date(21)), false);
    for (const leadStatus of ["DNC", "NOT_INTERESTED", "BOOKED"]) {
      assert.equal(needsInboxAttention({ ...input, leadStatus }, date(21)), false);
    }
  }
});

test("a reminder can stand alone; snoozing it never hides a new message or call", () => {
  const input = { nextFollowUpAt: date(10), manualFollowUpAt: date(20) };
  const followUp = { status: "no_action" };
  assert.equal(needsInboxAttention({ ...input, followUp }, date(18)), false);
  assert.equal(needsInboxAttention({ ...input, followUp }, date(21)), true);
  for (const status of ["waiting_reply", "needs_callback"]) {
    assert.equal(needsInboxAttention({ ...input, followUp: { status } }, date(18)), true);
  }
});

test("editing lead details preserves legacy reminders including sub-minute precision", () => {
  const nextFollowUpAt = new Date(date(18).getTime() + 31_234);
  const old = { nextFollowUpAt, manualFollowUpAt: null };
  assert.equal(editedReminder(old, date(18)), null);
  assert.equal(editedReminder({ ...old, nextFollowUpAt: null }, null), null);
  const change = editedReminder(old, date(20));
  assert.deepEqual(change.where, old);
  assert.deepEqual(change.data, { manualFollowUpAt: date(20), nextFollowUpAt: null });
  const later = editedReminder({ ...old, manualFollowUpAt: date(20) }, null);
  assert.deepEqual(later.data, { manualFollowUpAt: null });
  assert.deepEqual(later.where, { manualFollowUpAt: date(20) });
});

test("mixed manual and legacy dates sort before pagination and use the effective due date", () => {
  const rows = [
    { id: "x", manualFollowUpAt: date(20), nextFollowUpAt: date(11) },
    { id: "y", manualFollowUpAt: null, nextFollowUpAt: date(18) },
    { id: "a", manualFollowUpAt: date(18), nextFollowUpAt: null },
  ];
  assert.deepEqual(rows.sort(compareDueLeads).map(row => row.id), ["a", "y", "x"]);
  const range = { lte: date(19) };
  assert.deepEqual(visibleFollowUpWhere(range).OR, [
    { manualFollowUpAt: range }, { manualFollowUpAt: null, nextFollowUpAt: range },
  ]);
});

test("manual dates use the selected workspace timezone and reject skipped local times", () => {
  const zone = "America/New_York";
  assert.equal(fromDateTimeLocalInputValue("2026-12-20T11:00", zone), date(20).toISOString());
  assert.equal(toDateTimeLocalInputValue(date(20).toISOString(), zone), "2026-12-20T11:00");
  assert.equal(fromDateTimeLocalInputValue("2026-03-08T02:15", zone), null);
});

const code = ts.transpileModule(
  readFileSync(new URL("../app/api/leads/[leadId]/follow-up/route.ts", import.meta.url), "utf8"),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
).outputText;

function setup({ denied = false, worker = false } = {}) {
  let due = date(20);
  const writes = [];
  class AppApiError extends Error {
    constructor(message, status) { super(message); this.status = status; }
  }
  const deps = {
    AppApiError,
    NextResponse: { json: (json, init) => ({ json, status: init?.status ?? 200 }) },
    requireAppApiActor: async () => ({ id: "actor" }),
    resolveActorOrgId: async ({ requestedOrgId }) => requestedOrgId,
    assertCanMutateLeadJob: async () => { if (denied) throw new AppApiError("Forbidden", 403); },
    canManageAnyOrgJobs: () => !worker,
    workerLeadScope: (orgId, userId) => ({ orgId, OR: [{ assignedToUserId: userId }] }),
    activeBookingEventStatuses: ["SCHEDULED"], bookingEventTypes: ["JOB", "ESTIMATE"],
    prisma: {
      lead: {
        updateMany: async ({ where, data }) => {
          writes.push({ where, data });
          if (where.orgId !== "scope" || where.id !== "lead" || where.manualFollowUpAt.getTime() !== due?.getTime()) return { count: 0 };
          due = data.manualFollowUpAt;
          return { count: 1 };
        },
      },
    },
  };
  const exports = {};
  runInNewContext(code, { exports, require: () => deps, Date });
  const submit = (changes = {}) => exports.POST(
    { json: async () => ({ orgId: "scope", action: "done", expectedAt: date(20).toISOString(), ...changes }) },
    { params: Promise.resolve({ leadId: "lead" }) },
  );
  return { submit, writes, due: () => due };
}

test("a concurrent Done cannot undo Snooze; no consent, message or conversation state is changed", async () => {
  const h = setup({ worker: true });
  const until = new Date(Math.max(Date.now(), date(20).getTime()) + 86_400_000).toISOString();
  const [snooze, done] = await Promise.all([h.submit({ action: "snooze", until }), h.submit()]);
  assert.equal(snooze.status, 200);
  assert.equal(snooze.json.manualFollowUpAt, until);
  assert.equal(done.status, 409);
  assert.equal(h.due().toISOString(), until);
  for (const { where, data } of h.writes) {
    assert.equal(where.OR[0].assignedToUserId, "actor");
    assert.equal(where.deletedAt, null);
    assert.equal(where.orgId, "scope");
    assert.equal(where.events.none.orgId, "scope");
    assert.ok(where.events.none.status.in.includes("SCHEDULED"));
    assert.ok(where.status.notIn.includes("DNC"));
    assert.deepEqual(Object.keys(data), ["manualFollowUpAt"]);
  }
  assert.equal((await h.submit({ expectedAt: until })).status, 200);
  assert.equal(h.due(), null);
  assert.equal((await h.submit({ expectedAt: until })).status, 409);
});

test("invalid or unauthorized reminder changes fail before writing", async () => {
  const denied = setup({ denied: true });
  assert.equal((await denied.submit()).status, 403);
  assert.equal(denied.writes.length, 0);
  const h = setup();
  for (const changes of [
    { orgId: "" }, { expectedAt: null }, { expectedAt: "invalid" }, { action: "send" },
    { action: "snooze" }, { action: "snooze", until: date(15).toISOString() },
  ]) assert.equal((await h.submit(changes)).status, 400);
  assert.equal(h.writes.length, 0);
  assert.equal((await h.submit({ orgId: "other" })).status, 409);
  assert.equal(h.due().toISOString(), date(20).toISOString());
});
