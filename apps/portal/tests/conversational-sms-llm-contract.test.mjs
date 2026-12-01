import assert from "node:assert/strict";
import test from "node:test";
import {
  getConversationalSmsLlmReplyBody,
  getTrustedConversationalSmsLlmReplyBody,
  hasConversationalSmsLlmExtractionConfidence,
  hasConversationalSmsLlmHandoffConfidence,
  normalizeConversationalSmsLlmDecision,
} from "../lib/conversational-sms-llm-contract.ts";

test("normalizeConversationalSmsLlmDecision accepts valid structured output", () => {
  const decision = normalizeConversationalSmsLlmDecision({
    confidence: 0.91,
    workSummary: " Fence repair ",
    addressText: "123 Oak St ",
    addressCity: " Pasadena ",
    timeframe: "THIS_WEEK",
    selectedSlotId: "B",
    shouldHandoff: false,
    replyBody: "Sure - what's the property address?",
  });

  assert.deepEqual(decision, {
    businessQuestion: null,
    confidence: 0.91,
    workSummary: "Fence repair",
    addressText: "123 Oak St",
    addressCity: "Pasadena",
    timeframe: "THIS_WEEK",
    selectedSlotId: "B",
    shouldHandoff: false,
    replyBody: "Sure - what's the property address?",
  });
});

test("normalizeConversationalSmsLlmDecision drops invalid enum values and sanitizes reply text", () => {
  const decision = normalizeConversationalSmsLlmDecision({
    confidence: 2,
    timeframe: "LATER",
    selectedSlotId: "D",
    shouldHandoff: true,
    replyBody: "  We can help.   What city is the property in?  ",
  });

  assert.equal(decision.confidence, 1);
  assert.equal(decision.timeframe, null);
  assert.equal(decision.selectedSlotId, null);
  assert.equal(decision.shouldHandoff, true);
  assert.equal(getConversationalSmsLlmReplyBody(decision), "We can help. What city is the property in?");
});

test("confidence helpers distinguish extraction confidence from safer handoff confidence", () => {
  const low = normalizeConversationalSmsLlmDecision({ confidence: 0.72, shouldHandoff: true });
  const high = normalizeConversationalSmsLlmDecision({ confidence: 0.84, shouldHandoff: true });

  assert.equal(hasConversationalSmsLlmHandoffConfidence(low), true);
  assert.equal(hasConversationalSmsLlmExtractionConfidence(low), false);
  assert.equal(hasConversationalSmsLlmExtractionConfidence(high), true);
});

test("trusted reply helper blocks low-confidence, handoff, and automation-revealing copy", () => {
  const good = normalizeConversationalSmsLlmDecision({
    confidence: 0.91,
    shouldHandoff: false,
    replyBody: "Got it. What city is the property in?",
  });
  const low = normalizeConversationalSmsLlmDecision({
    confidence: 0.5,
    shouldHandoff: false,
    replyBody: "What city is the property in?",
  });
  const handoff = normalizeConversationalSmsLlmDecision({
    confidence: 0.91,
    shouldHandoff: true,
    replyBody: "I'll hand this to a human.",
  });
  const revealing = normalizeConversationalSmsLlmDecision({
    confidence: 0.91,
    shouldHandoff: false,
    replyBody: "Our AI agent can help. What city is the property in?",
  });
  const humanReviewPromise = normalizeConversationalSmsLlmDecision({
    confidence: 0.91,
    shouldHandoff: false,
    replyBody: "Thanks - I'll have Cesar review your request and get back to you.",
  });

  assert.equal(getTrustedConversationalSmsLlmReplyBody(good), "Got it. What city is the property in?");
  assert.equal(getTrustedConversationalSmsLlmReplyBody(low), null);
  assert.equal(getTrustedConversationalSmsLlmReplyBody(handoff), null);
  assert.equal(getTrustedConversationalSmsLlmReplyBody(revealing), null);
  assert.equal(getTrustedConversationalSmsLlmReplyBody(humanReviewPromise), null);
});


test("wordy or stacked AI replies fall back without cutting a text mid-sentence", () => {
  const copy = (replyBody) => normalizeConversationalSmsLlmDecision({ confidence: 0.95, replyBody });
  for (const body of [
    "Thanks for reaching out. We are happy to help. What city are you in?",
    "What city are you in? What work do you need?",
    "Could you please tell us the exact location where the work will take place so that our team can get started with looking into the details and help you properly?",
    "Thanks for reaching out. " + "Could you share the location ".repeat(10),
  ]) assert.equal(getTrustedConversationalSmsLlmReplyBody(copy(body)), null);
  assert.equal(getTrustedConversationalSmsLlmReplyBody(copy("Thanks for the details. What city is the property in?")),
    "Thanks for the details. What city is the property in?");
  assert.equal(getTrustedConversationalSmsLlmReplyBody(copy("Gracias. ¿En qué ciudad está la propiedad?")),
    "Gracias. ¿En qué ciudad está la propiedad?");
});
