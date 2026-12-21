import test from "node:test";
import assert from "node:assert/strict";
import { estimateInvoicePaymentState } from "../lib/estimate-invoice-payment.ts";
import { estimateSendFields, getOpenQuoteFollowUpDueAt } from "../lib/estimate-follow-up.ts";

test("no recorded money means not paid regardless of the quote decision", () => {
  assert.equal(estimateInvoicePaymentState({ total: 400, balanceDue: 400, amountPaid: 0 }), "unpaid");
  assert.equal(estimateInvoicePaymentState({ total: 400, balanceDue: 0, amountPaid: 0 }), "unpaid");
});
test("partial payments stay distinct from paid; zero-value invoices are not marked paid", () => {
  assert.equal(estimateInvoicePaymentState({ total: 400, balanceDue: 300, amountPaid: 100 }), "partial");
  assert.equal(estimateInvoicePaymentState({ total: 400, balanceDue: 0, amountPaid: 400 }), "paid");
  assert.equal(estimateInvoicePaymentState({ total: 0, balanceDue: 0, amountPaid: 0 }), "no-balance");
});
const sentAt = new Date("2026-11-26T18:45:00.000Z");
const openQuote = { status: "SENT", sentAt, archivedAt: null };
test("reopening a closed quote restarts follow-up while repeat sharing preserves snooze and done", () => {
  const now = new Date("2026-12-03T17:00:00Z");
  for (const status of ["SENT", "VIEWED"]) {
    assert.deepEqual(estimateSendFields({ status, sentAt }, now), { sentAt });
  }
  for (const status of ["DRAFT", "DECLINED", "EXPIRED"]) {
    assert.deepEqual(estimateSendFields({ status, sentAt }, now), {
      sentAt: now, followUpSnoozedUntil: null, followUpCompletedAt: null,
    });
  }
});
test("an estimate reminder can be snoozed or finished without changing the lead or quote status", () => {
  const scheduled = new Date("2026-11-30T17:00:00.000Z");
  const later = new Date("2026-12-04T18:00:00.000Z");
  const quote = { ...openQuote, leadFollowUpAt: scheduled, followUpSnoozedUntil: later };
  assert.equal(getOpenQuoteFollowUpDueAt(quote), later);
  assert.equal(getOpenQuoteFollowUpDueAt({ ...quote, followUpCompletedAt: later }), null);
  assert.equal(getOpenQuoteFollowUpDueAt({ ...quote, leadStatus: "DNC" }), null);
  assert.equal(getOpenQuoteFollowUpDueAt({ ...quote, status: "APPROVED" }), null);
  assert.equal(getOpenQuoteFollowUpDueAt({ ...quote, archivedAt: later }), null);
  assert.equal(getOpenQuoteFollowUpDueAt({ ...openQuote, leadFollowUpAt: scheduled }), scheduled);
});
test("a lead's chosen follow-up takes precedence, otherwise allow 48 hours after sending", () => {
  const scheduled = new Date("2026-12-01T17:00:00.000Z");
  assert.equal(getOpenQuoteFollowUpDueAt({ ...openQuote, leadFollowUpAt: scheduled }), scheduled);
  assert.equal(getOpenQuoteFollowUpDueAt(openQuote)?.toISOString(), "2026-11-28T18:45:00.000Z");
  assert.equal(getOpenQuoteFollowUpDueAt({ ...openQuote, status: "VIEWED" })?.toISOString(), "2026-11-28T18:45:00.000Z");
});
test("closed, archived, blocked, or never-sent unscheduled estimates do not prompt follow-up", () => {
  for (const status of ["DRAFT", "APPROVED", "DECLINED", "EXPIRED", "CONVERTED"]) {
    assert.equal(getOpenQuoteFollowUpDueAt({ ...openQuote, status }), null);
  }
  assert.equal(getOpenQuoteFollowUpDueAt({ ...openQuote, archivedAt: sentAt }), null);
  for (const leadStatus of ["DNC", "NOT_INTERESTED"]) {
    assert.equal(getOpenQuoteFollowUpDueAt({ ...openQuote, leadStatus }), null);
  }
  assert.equal(getOpenQuoteFollowUpDueAt({ ...openQuote, sentAt: null }), null);
});
