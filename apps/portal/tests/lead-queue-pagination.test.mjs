import assert from "node:assert/strict";
import test from "node:test";
import { getLeadQueuePage, collectLeadQueueSignals } from "../lib/lead-queue-pagination.ts";

const leads = Array.from({ length: 1000 }, (_, index) => ({ id: String(index + 1) }));

test("1,000 leads are navigable without duplicating or omitting any row", () => {
  const first = getLeadQueuePage(leads, "");
  assert.deepEqual([first.page, first.lastPage, first.from, first.to, first.total], [1, 34, 1, 30, 1000]);
  const bulk = Array.from({ length: first.lastPage }, (_, index) => getLeadQueuePage(leads, String(index + 1)).rows).flat();
  assert.deepEqual(bulk, leads);
  const final = getLeadQueuePage(leads, "999999999");
  assert.deepEqual([final.page, final.from, final.to, final.rows.length], [34, 991, 1000, 10]);
  assert.deepEqual(getLeadQueuePage([], "42").rows, []);
  assert.equal(getLeadQueuePage(leads, "-1").page, 1);
});

test("classification examines all candidate rows in bounded parallel chunks", async () => {
  const batchSizes = [];
  let inFlight = 0, maxInFlight = 0;
  const result = await collectLeadQueueSignals(leads, async (rows) => {
    batchSizes.push(rows.length);
    maxInFlight = Math.max(maxInFlight, ++inFlight);
    await new Promise((resolve) => setTimeout(resolve, 1));
    inFlight--;
    return new Map(rows.map((row) => [row.id, row.id === "1000"]));
  });
  assert.deepEqual(batchSizes, [250, 250, 250, 250]);
  assert.equal(maxInFlight, 3);
  assert.equal(result.size, 1000);
  assert.equal(result.get("1000"), true);
});
