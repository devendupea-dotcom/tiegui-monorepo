import assert from "node:assert/strict";
import test from "node:test";
import { resolveManualSmsOutcome } from "../lib/manual-sms-outcome.ts";

const confirmedSid = "SM" + "0".repeat(32);

const cases = [
  ["sent to carrier", { status: "SENT", providerMessageSid: confirmedSid }, "SENT", true],
  ["carrier confirmed delivery", { status: "DELIVERED", providerMessageSid: confirmedSid }, "DELIVERED", true],
  ["provider accepted into queue", { status: "QUEUED", providerMessageSid: confirmedSid }, "QUEUED", true],
  ["recorded in CRM without provider acceptance", { status: "QUEUED", providerMessageSid: null }, "SAVED_NOT_SENT", false],
  ["provider acceptance is unknown", { status: "QUEUED", providerMessageSid: null, providerAcceptedUnknown: true }, "UNCONFIRMED", false],
  ["delivery without a provider ID is not confirmed", { status: "DELIVERED", providerMessageSid: null }, "UNCONFIRMED", false],
  ["acceptance uncertainty wins over a provider ID", { status: "QUEUED", providerMessageSid: confirmedSid, providerAcceptedUnknown: true }, "UNCONFIRMED", false],
  ["confirmed rejection", { status: "FAILED", providerMessageSid: null }, "FAILED", false],
  ["provider failed even though it assigned an ID", { status: "FAILED", providerMessageSid: confirmedSid }, "FAILED", false],
];

for (const [description, input, deliveryState, hasProviderAcceptance] of cases) {
  test(`manual SMS distinguishes ${description}`, () => {
    const outcome = resolveManualSmsOutcome(input);
    assert.equal(outcome.deliveryState, deliveryState);
    assert.equal(outcome.hasProviderAcceptance, hasProviderAcceptance);
  });
}
