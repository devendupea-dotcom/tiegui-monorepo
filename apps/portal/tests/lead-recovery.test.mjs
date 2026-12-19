import assert from "node:assert/strict";
import test from "node:test";
import { scopeActiveLeadQueries } from "../lib/active-lead-queries.ts";
import { recoverableLeadWhere } from "../lib/lead-recovery.ts";

async function applyLeadScope(model, action, where) {
  return scopeActiveLeadQueries({ model, action, args: { where } }, async (params) => params.args.where);
}

test("lead detail, queues, counts, and mutations default to active leads", async () => {
  const where = { id: "lead", orgId: "tenant-a" };
  for (const action of ["findUnique", "findMany", "count", "update", "updateMany", "delete"]) {
    assert.deepEqual(await applyLeadScope("Lead", action, where), { ...where, deletedAt: null });
  }
  assert.deepEqual(await applyLeadScope("Customer", "findUnique", where), where);
});

test("explicit recovery queries retain tenant scope and a strict 30-day cutoff", async () => {
  const now = new Date("2026-12-02T17:30:00.000Z");
  const where = recoverableLeadWhere("tenant-a", now);
  assert.deepEqual(where, {
    orgId: "tenant-a",
    deletedAt: { gt: new Date("2026-11-02T17:30:00.000Z") },
  });
  assert.deepEqual(await applyLeadScope("Lead", "findMany", where), where);
});
