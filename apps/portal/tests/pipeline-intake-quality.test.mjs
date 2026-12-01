import assert from "node:assert/strict";
import test from "node:test";
import { findRecentWebsiteIntakeLead } from "../lib/website-intake-dedupe.ts";
import { isLeadSeedReviewCandidate } from "../lib/lead-seed-review.ts";
import { blankEstimateDraftWhere, buildEstimateListWhere } from "../lib/estimates-store-core.ts";

const at = new Date("2026-12-01T17:00:00Z");
const candidate = { id: "first", customerId: "cust-1", contactName: "Test Person", businessType: "Patio", notes: null };
test("same-phone website inquiry received one minute later resolves to its existing same-org lead", async () => {
  const createdAt = new Date(at.getTime() - 60_000);
  const tx = { lead: { findMany: async ({ where, orderBy }) => {
    assert.equal(where.orgId, "velocity");
    assert.equal(where.phoneE164, "+12535550123");
    assert(where.createdAt.gte <= createdAt);
    assert.deepEqual(orderBy[0], { createdAt: "asc" });
    return [candidate];
  } } };
  const match = await findRecentWebsiteIntakeLead(tx, {
    orgId: "velocity", phoneE164: "+12535550123", at, name: "  TEST  PERSON ", reason: "Patio",
  });
  assert.equal(match.lead.id, "first");
  assert.equal(match.conflict, false);
  assert.equal(match.sameNamedContact, true);
  const conflicting = await findRecentWebsiteIntakeLead(tx, {
    orgId: "velocity", phoneE164: "+12535550123", at, name: "Another Person", reason: "Fencing",
  });
  assert.equal(conflicting.lead.id, "first");
  assert.equal(conflicting.conflict, true);
  assert.equal(conflicting.sameNamedContact, false);
});

test("a genuine intake does not get attached to a test lead sharing its phone", async () => {
  const tx = { lead: { findMany: async () => [{ ...candidate, contactName: "QA SMS Consent 2105" }] } };
  assert.equal(await findRecentWebsiteIntakeLead(tx, {
    orgId: "velocity", phoneE164: "+12535550123", at, name: "Real Person", reason: "Fencing",
  }), null);
});

test("test and reviewed seed names go into review; booked and owner-restored records are protected", () => {
  const row = {
    status: "NEW", invoiceStatus: "NONE", hasBooking: false, hasInvoice: false,
    hasEstimate: false, hasJob: false, restored: false, notes: "Signed website lead",
  };
  for (const contactName of ["QA SMS Consent 2105", "QA Browser Lead 0428 0359", "Zevv Rwzuzggs"]) {
    assert.equal(isLeadSeedReviewCandidate({ ...row, contactName }), true);
    assert.equal(isLeadSeedReviewCandidate({ ...row, contactName, restored: true }), false);
    assert.equal(isLeadSeedReviewCandidate({ ...row, contactName, status: "BOOKED", invoiceStatus: "SENT" }), false);
    assert.equal(isLeadSeedReviewCandidate({ ...row, contactName, hasInvoice: true }), false);
  }
  assert.equal(isLeadSeedReviewCandidate({ ...row, contactName: "Qadir Ashraf", businessType: "Testing soil" }), false);
});

test("main estimates query excludes only blank drafts and Blank drafts query can retrieve them", () => {
  const options = { orgId: "velocity", query: "", statusValues: [], includeArchived: false };
  assert.deepEqual(buildEstimateListWhere(options).NOT, blankEstimateDraftWhere);
  assert.deepEqual(buildEstimateListWhere({ ...options, blankDraftsOnly: true }).AND, [blankEstimateDraftWhere]);
  assert.equal(blankEstimateDraftWhere.status, "DRAFT");
  assert.equal(blankEstimateDraftWhere.total, 0);
  assert.equal(blankEstimateDraftWhere.leadId, null);
  assert(blankEstimateDraftWhere.AND.some((clause) => clause.OR?.some((value) => value.customerName === null)));
});
