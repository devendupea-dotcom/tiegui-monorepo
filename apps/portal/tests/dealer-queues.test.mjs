import assert from "node:assert/strict";
import test from "node:test";
import { dealerProjectsNeedingAttention, unreadBuyerUpdate } from "../app/app/builder/dealer-queues.ts";

test("dealer attention queue uses an active, organization-scoped project and time cutoff", () => {
  const time = new Date("2026-11-26T23:00:00.000Z");
  const filters = dealerProjectsNeedingAttention("dealer-a", time);
  assert.equal(filters.orgId, "dealer-a");
  assert.equal(filters.journeyCompletedAt, null);
  assert.deepEqual(filters.OR[3], { lead: { is: { orgId: { not: "dealer-a" } } } });
  const lead = filters.OR[4].lead.is;
  assert.equal(lead.orgId, "dealer-a");
  assert.deepEqual(lead.OR[1], { nextFollowUpAt: { lt: time } });
  assert.deepEqual(lead.OR[2].assignedTo.is.organizationMemberships.none, { organizationId: "dealer-a", status: "ACTIVE" });
});

test("buyer review queue includes only buyer-authored updates not already reviewed", () => {
  assert.deepEqual(unreadBuyerUpdate, { kind: "BUYER", reviewedAt: null });
});
