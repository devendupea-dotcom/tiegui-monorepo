import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import * as timing from "../lib/estimate-follow-up.ts";
import { workerLeadScope } from "../lib/job-worker-scope.ts";
import { endeavorInboxDemoWhere } from "../lib/endeavor-demo.ts";

const code = ts.transpileModule(
  fs.readFileSync(new URL("../lib/quote-reminders.ts", import.meta.url), "utf8"),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
).outputText;

function fixture(estimate = {}) {
  const exports = {};
  const deps = { ...timing, endeavorInboxDemoWhere, workerLeadScope, prisma: { estimate } };
  vm.runInNewContext(code, { exports, Date, require: () => deps });
  return exports;
}

const due = new Date("2026-12-21T17:45:00.000Z");
const sentAt = new Date(due.getTime() - timing.ESTIMATE_FOLLOW_UP_DELAY_MS);
const scope = { orgId: "workspace", workerId: "worker" };

test("estimate actions only match the current reminder in the worker's scope", () => {
  const { matchingQuoteReminder } = fixture();
  const { id, AND: [eligible, dates] } = matchingQuoteReminder(scope, "estimate", due);
  assert.equal(id, "estimate");
  assert.equal(eligible.orgId, scope.orgId);
  assert.equal(eligible.followUpCompletedAt, null);
  assert.equal(eligible.archivedAt, null);
  assert.deepEqual([...eligible.status.in], ["SENT", "VIEWED"]);
  assert.equal(eligible.OR[0].createdByUserId, scope.workerId);
  assert.deepEqual(eligible.OR[1].lead.is.OR, workerLeadScope(scope.orgId, scope.workerId).OR);
  assert.equal(eligible.OR[1].lead.is.deletedAt, null);
  const [snooze, manual, legacy, normal] = dates.OR;
  assert.equal(snooze.followUpSnoozedUntil.equals.getTime(), due.getTime());
  for (const source of [manual, legacy, normal]) assert.equal(source.followUpSnoozedUntil, null);
  assert.equal(manual.lead.is.manualFollowUpAt.equals.getTime(), due.getTime());
  assert.equal(legacy.lead.is.manualFollowUpAt, null);
  assert.equal(legacy.lead.is.nextFollowUpAt.equals.getTime(), due.getTime());
  assert.equal(normal.sentAt.equals.getTime(), sentAt.getTime());
  assert.equal(normal.OR[1].lead.is.manualFollowUpAt, null);
  assert.equal(normal.OR[1].lead.is.nextFollowUpAt, null);
});

test("estimate page merges all sources by due time and ID and bounds each database read", async () => {
  const queries = [];
  const row = { status: "SENT", sentAt, archivedAt: null };
  const { loadDueQuotes } = fixture({
    async findMany(query) {
      queries.push(query);
      const sort = query.orderBy[0];
      if (sort.followUpSnoozedUntil) return [{ ...row, id: "h", followUpSnoozedUntil: due }];
      if (sort.lead?.manualFollowUpAt) return [{
        ...row, id: "e", lead: { manualFollowUpAt: due, nextFollowUpAt: new Date(0) },
      }];
      if (sort.lead?.nextFollowUpAt) return [{ ...row, id: "d", lead: { nextFollowUpAt: due } }];
      return ["c", "f", "g", "i"].map(id => ({ ...row, id }));
    },
    async count({ where }) {
      assert.equal(where.AND[1].sentAt.lte.getTime(), sentAt.getTime());
      return 21;
    },
  });
  const result = await loadDueQuotes(scope, due, 3, { at: due, id: "b" });
  assert.equal(result.count, 24);
  assert.deepEqual(Array.from(result.rows, r => r.id), ["c", "d", "e"]);
  assert.ok(result.rows.every(r => r.dueAt.getTime() === due.getTime()));
  assert.equal(queries.length, 4);
  for (const { where, orderBy, take } of queries) {
    assert.equal(where.OR[1].id.gt, "b");
    assert.equal(orderBy[1].id, "asc");
    assert.equal(take, 4);
  }
});
