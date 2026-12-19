import assert from "node:assert/strict";
import test from "node:test";
import { selectWorkdayFocus } from "../lib/workday-focus.ts";

const nowMs = Date.parse("2026-11-27T19:00:00Z");
const minutes = (n) => nowMs + n * 60_000;
test("a visit underway or within 45 minutes takes precedence over a lead", () => {
  for (const n of [-20, 0, 45]) {
    assert.equal(selectWorkdayFocus({ nowMs, nextVisitStartMs: minutes(n), hasLead: true, hasOverdueInvoice: true }), "visit");
  }
});
test("a waiting customer precedes a later visit; a later visit precedes billing", () => {
  const input = { nowMs, nextVisitStartMs: minutes(46), hasLead: true, hasOverdueInvoice: true };
  assert.equal(selectWorkdayFocus(input), "lead");
  assert.equal(selectWorkdayFocus({ ...input, hasLead: false }), "visit");
});
test("a quiet schedule optionally surfaces overdue billing, otherwise offers the calendar", () => {
  const input = { nowMs, hasLead: false, hasOverdueInvoice: true };
  assert.equal(selectWorkdayFocus(input), "invoice");
  assert.equal(selectWorkdayFocus({ ...input, hasOverdueInvoice: false }), "plan");
});
