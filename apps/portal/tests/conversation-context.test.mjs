import assert from "node:assert/strict";
import test from "node:test";
import { buildRecentConversationContext } from "../lib/conversation-context.ts";

test("conversation context preserves who said what and restores chronological order", () => {
  const result = buildRecentConversationContext([
    { direction: "INBOUND", body: "Actually, next week.\nThanks!" },
    { direction: "OUTBOUND", status: "DELIVERED", body: "When would you like the work done?" },
    { direction: "INBOUND", body: "Fence repair at 123 Main St" },
  ]);
  assert.deepEqual(result, [
    { role: "customer", text: "Fence repair at 123 Main St" },
    { role: "business", text: "When would you like the work done?" },
    { role: "customer", text: "Actually, next week. Thanks!" },
  ]);
});

test("conversation context limits old history and long messages without mutating input", () => {
  const messages = Array.from({ length: 12 }, (_, i) => ({ direction: "INBOUND", body: `${i}: ${"x".repeat(900)}` }));
  const result = buildRecentConversationContext(messages);
  assert.equal(result.length, 8);
  assert.ok(result[0].text.startsWith("7:"));
  assert.ok(result[7].text.startsWith("0:"));
  assert.ok(result.every(message => message.text.length === 800));
  assert.equal(messages.length, 12);
  assert.ok(messages[0].body.length > 800);
  assert.deepEqual(buildRecentConversationContext([{ direction: "INBOUND", body: " \n " }]), []);
});


test("the AI never assumes failed or queued outbound messages reached the customer", () => {
  const result = buildRecentConversationContext([
    { direction: "OUTBOUND", status: "FAILED", body: "Your estimate is booked." },
    { direction: "OUTBOUND", status: "QUEUED", body: "Please send the address." },
    { direction: "OUTBOUND", status: null, body: "Unverified imported reply." },
    { direction: "INBOUND", body: "Can you help with my yard?" },
    { direction: "OUTBOUND", status: "SENT", body: "What work do you need?" },
  ]);
  assert.deepEqual(result, [
    { role: "business", text: "What work do you need?" },
    { role: "customer", text: "Can you help with my yard?" },
  ]);
});
