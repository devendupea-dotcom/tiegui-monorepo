import assert from "node:assert/strict";
import test from "node:test";
import { leadQueueOrder } from "../lib/lead-queue-order.ts";

const leads = [
  { id: "a", createdAt: 10, updatedAt: 999, nextFollowUpAt: 3 },
  { id: "b", createdAt: 20, updatedAt: 21, nextFollowUpAt: 3 },
  { id: "c", createdAt: 20, updatedAt: 20, nextFollowUpAt: 1 },
];

function sortByQuery(order) {
  return [...leads].sort((a, b) => {
    for (const key of order) {
      const [[field, direction]] = Object.entries(key);
      const cmp = (a[field] > b[field]) - (a[field] < b[field]);
      if (cmp) return direction === "desc" ? -cmp : cmp;
    }
    return 0;
  }).map(lead => lead.id);
}

test("arrival order is newest first and stable when timestamps tie", () => {
  assert.deepEqual(leadQueueOrder(false), [{ createdAt: "desc" }, { id: "desc" }]);
  assert.deepEqual(sortByQuery(leadQueueOrder(false)), ["c", "b", "a"]);
});

test("the follow-up queue remains soonest due first", () => {
  assert.deepEqual(sortByQuery(leadQueueOrder(true)), ["c", "a", "b"]);
});
