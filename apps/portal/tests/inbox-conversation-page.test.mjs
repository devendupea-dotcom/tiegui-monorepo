import assert from "node:assert/strict";
import test from "node:test";
import { encodeInboxPageBoundary, inboxIdentityFilter, inboxPageBoundaryFilter, normalizeInboxListQuery, parseInboxPageBoundary, rankInboxActivity } from "../lib/inbox-conversation-page.ts";

const at = new Date("2026-11-27T19:00:00.000Z");

test("cursor round-trips the exact sort tuple and rejects malformed boundaries", () => {
  const boundary = { leadId: "lead-1", at };
  assert.deepEqual(parseInboxPageBoundary(encodeInboxPageBoundary(boundary)), boundary);
  for (const value of ["bad", "2026-11-27~lead-1", "2026-11-27T19:00:00.000Z~a~b", "2026-11-27T19:00:00.000Z~x y", "x".repeat(191)]) {
    assert.equal(parseInboxPageBoundary(value), null);
  }
});

test("rank merges both channels by newest activity without duplicate contacts", () => {
  const older = new Date(at.getTime() - 1);
  assert.deepEqual(rankInboxActivity([
    { leadId: "lead-z", at: older }, { leadId: "lead-a", at }, { leadId: "lead-z", at },
    { leadId: null, at }, { leadId: "ignored", at: null },
  ]), [{ leadId: "lead-a", at }, { leadId: "lead-z", at }]);
});

test("cursor excludes newer messages and calls in the same workspace before grouping", () => {
  const q = inboxPageBoundaryFilter("org-test", "all", { leadId: "lead-1", at });
  assert.deepEqual(q.OR, [
    { id: { gt: "lead-1" }, AND: [{ messages: { none: { orgId: "org-test", createdAt: { gt: at } } } }, { calls: { none: { orgId: "org-test", startedAt: { gt: at } } } }] },
    { id: { lte: "lead-1" }, AND: [{ messages: { none: { orgId: "org-test", createdAt: { gte: at } } } }, { calls: { none: { orgId: "org-test", startedAt: { gte: at } } } }] },
  ]);
  assert.equal(inboxPageBoundaryFilter("org-test", "sms", { leadId: "lead-1", at }).OR[0].AND.length, 1);
});

test("literal search is bounded, checks scoped customer email, and accepts formatted phone input", () => {
  assert.equal(normalizeInboxListQuery("  A    B  "),"A B");
  assert.equal(normalizeInboxListQuery("x".repeat(999)).length,80);
  assert.equal(inboxIdentityFilter(" ", "org-test"), null);
  assert.equal(inboxIdentityFilter("Agency_50%", "org-test").OR[0].contactName.contains, "Agency\\_50\\%");
  assert.equal(inboxIdentityFilter("buyer@example.test", "org-test").OR[2].customer.is.orgId, "org-test");
  assert.deepEqual(inboxIdentityFilter("(253) 555-0100", "org-test").OR.at(-1), { phoneE164: { contains: "2535550100" } });
  assert.equal(inboxIdentityFilter("Agency Lead 1000", "org-test").OR.length, 3);
});
