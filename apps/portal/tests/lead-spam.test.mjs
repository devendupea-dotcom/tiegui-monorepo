import assert from "node:assert/strict";
import test from "node:test";
import { derivePotentialSpamSignals } from "../lib/lead-spam.ts";
import { shouldRouteLeadToPipelineSpamReview } from "../lib/lead-spam-lane.ts";

test("derivePotentialSpamSignals flags blocked callers immediately", () => {
  assert.deepEqual(
    derivePotentialSpamSignals({
      isBlockedCaller: true,
      failedOutboundCount: 0,
    }),
    ["blocked_caller"],
  );
});

test("derivePotentialSpamSignals flags high-risk inbound voice traffic", () => {
  assert.deepEqual(
    derivePotentialSpamSignals({
      isBlockedCaller: false,
      latestVoiceRiskDisposition: "VOICEMAIL_ONLY",
      latestVoiceRiskScore: 82,
      failedOutboundCount: 0,
    }),
    ["high_risk_inbound_call"],
  );
});

test("derivePotentialSpamSignals flags repeated failed outbound SMS", () => {
  assert.deepEqual(
    derivePotentialSpamSignals({
      isBlockedCaller: false,
      failedOutboundCount: 2,
    }),
    ["repeated_failed_outbound_sms"],
  );
});

test("derivePotentialSpamSignals does not flag a single failed SMS by itself", () => {
  assert.deepEqual(
    derivePotentialSpamSignals({
      isBlockedCaller: false,
      failedOutboundCount: 1,
    }),
    [],
  );
});

test("booked, quoted, invoiced, and noted leads stay in Pipeline", () => {
  for (const protection of [
    { status: "BOOKED", invoiceStatus: "SENT" },
    { status: "BOOKED" },
    { hasBooking: true },
    { invoiceStatus: "SENT" },
    { hasInvoice: true },
    { status: "INTERESTED", hasEstimate: true },
    { status: "FOLLOW_UP", hasEstimate: true },
    { hasNotes: true },
  ]) {
    assert.equal(shouldRouteLeadToPipelineSpamReview({
      ...protection,
      potentialSpamSignals: ["high_risk_inbound_call"],
      latestInboundBody: "Business funding offer up to $500,000",
    }), false);
  }
});

test("one or two failed SMS are diagnostics, not a Spam Review condition", () => {
  for (const failedOutboundCount of [1, 2]) {
    const potentialSpamSignals = derivePotentialSpamSignals({
      isBlockedCaller: false, failedOutboundCount,
    });
    assert.equal(shouldRouteLeadToPipelineSpamReview({ potentialSpamSignals }), false);
  }
});

test("unprotected pitches and wrong numbers go to Spam Review", () => {
  for (const latestInboundBody of [
    "Business funding offer up to $500,000",
    "Use promo code WASH10",
    "Paid for by the campaign committee",
    "HOA restriction notice",
    "Sorry, wrong number.",
  ]) assert.equal(shouldRouteLeadToPipelineSpamReview({ latestInboundBody }), true, latestInboundBody);
  for (const latestInboundBody of [
    "Please quote a retaining wall and share financing options.",
    "Can you help us build a fence that meets the HOA rules?",
  ]) assert.equal(shouldRouteLeadToPipelineSpamReview({ latestInboundBody }), false, latestInboundBody);
});

test("protect website intake notes even when the latest message matches spam", () => {
  assert.equal(shouldRouteLeadToPipelineSpamReview({
    hasNotes: true, latestInboundBody: "Business funding offer up to $500,000",
  }), false);
});
