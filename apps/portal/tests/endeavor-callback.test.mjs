import assert from "node:assert/strict";
import test from "node:test";
import {
  allowsEndeavorInbound, shouldOfferEndeavorCallback, buildEndeavorCallbackReply,
  ENDEAVOR_CALLBACK_DISCLOSURE, ENDEAVOR_CALLBACK_ORG, ENDEAVOR_CALLBACK_SENDER, isFreshEndeavorCallbackOffer,
} from "../lib/endeavor-callback-policy.ts";
import { buildCallbackTextOfferTwiml } from "../lib/twilio-voice-copy.ts";

const enabled = {
  ENDEAVOR_CALLBACK_SMS_ENABLED: "true", ENDEAVOR_INBOUND_SMS_ENABLED: "true",
  TWILIO_SEND_ENABLED: "true", TWILIO_VALIDATE_SIGNATURE: "true",
};
const call = { orgId: ENDEAVOR_CALLBACK_ORG, to: ENDEAVOR_CALLBACK_SENDER, dialStatus: "no-answer", voicemailOnly: false };

test("only an unanswered Endeavor call can receive the prompt with all flags enabled", () => {
  assert.equal(shouldOfferEndeavorCallback(call, enabled), true);
  assert.equal(shouldOfferEndeavorCallback(call, {}), false);
  assert.equal(shouldOfferEndeavorCallback({ ...call, orgId: "velocity" }, enabled), false);
  assert.equal(shouldOfferEndeavorCallback({ ...call, to: "+12533390657" }, enabled), false);
  for (const dialStatus of ["completed", "busy", "failed", "canceled", ""]) {
    assert.equal(shouldOfferEndeavorCallback({ ...call, dialStatus }, enabled), false);
  }
  assert.equal(shouldOfferEndeavorCallback({ ...call, voicemailOnly: true }, enabled), false);
  const receiveOnly = { ...enabled, ENDEAVOR_CALLBACK_SMS_ENABLED: "false" };
  assert.equal(allowsEndeavorInbound(call.orgId, call.to, receiveOnly), true);
  assert.equal(shouldOfferEndeavorCallback(call, receiveOnly), false);
});

test("the Gather posts a key or silence to the decision webhook and carries registered disclosures", async () => {
  const xml = await buildCallbackTextOfferTwiml({
    actionUrl: "https://portal.example.org/after-call?callbackOffer=1&source=dial",
    disclosure: ENDEAVOR_CALLBACK_DISCLOSURE,
  }).text();
  assert.match(xml, /input="dtmf" numDigits="1"/);
  assert.match(xml, /actionOnEmptyResult="true"/);
  assert.match(xml, /callbackOffer=1&amp;source=dial/);
  assert.match(xml.slice(0, xml.indexOf("<Gather")), /Consent is optional/);
  assert.ok(xml.includes("press 2"));
  for (const words of ["Endeavor Homes Northwest", "one automated text", "Message and data rates may apply",
    "HELP", "STOP", "terms", "privacy", "optional", "voicemail", "press 1"]) assert.ok(xml.includes(words));
});

test("late offers expire and staff can only confirm a time with the fixed template", () => {
  const now = new Date("2026-12-29T18:00:00.000Z");
  assert.match(buildEndeavorCallbackReply("Geoff", "2026-12-30T22:00:00.000Z", now),
    /Geoff can call you .*2:00 PM Pacific time\. Reply STOP/);
  assert.equal(buildEndeavorCallbackReply("Geoff https://example.org", "2026-12-30T22:00:00.000Z", now), null);
  assert.equal(buildEndeavorCallbackReply("Bruce", "2026-12-28T22:00:00.000Z", now), null);
  assert.equal(isFreshEndeavorCallbackOffer(new Date(now.getTime() - 120_001), now), false);
});

test("only a signed handler's 1 decision can claim a fresh offer and redelivery cannot create a second send", async () => {
  const { readFileSync } = await import("node:fs");
  const { runInNewContext } = await import("node:vm");
  const { default: ts } = await import("typescript");
  const policy = await import("../lib/endeavor-callback-policy.ts");
  const source = readFileSync(new URL("../lib/endeavor-callback.ts", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const caller = "+12535550106";
  const callSid = "CA" + "a".repeat(32);
  const offer = {
    callSid, leadId: "lead", orgId: call.orgId, caller, sender: call.to,
    offeredAt: new Date(), introMessageId: null, disclosure: policy.ENDEAVOR_CALLBACK_DISCLOSURE,
  };
  let providerCalls = 0;
  let phoneRequests = 0;
  let message;
  const tx = {
    endeavorCallbackConsent: {
      findUnique: () => offer,
      update: ({ data }) => Object.assign(offer, data),
    },
    call: { findFirst: ({ where }) => {
      assert.equal(where.twilioCallSid, callSid);
      assert.equal(where.orgId, call.orgId);
      assert.equal(where.fromNumberE164, caller);
      assert.equal(where.communicationEvents.some.type, "NO_ANSWER");
      return { id: "call" };
    } },
    lead: { findFirst: () => ({ id: "lead" }), updateMany() {} },
    leadNote: { create({ data }) {
      assert.ok(data.body.includes("Call me back (phone only)"));
      assert.ok(data.body.includes(caller));
      phoneRequests++;
    } },
    message: {
      create: ({ data }) => (message = { ...data, id: "proof-message", createdAt: new Date() }),
      findUnique: () => message,
      update: ({ data }) => Object.assign(message, data),
    },
  };
  let prior = Promise.resolve();
  const deps = {
    ...policy,
    allowsEndeavorCallback: (orgId, to) => policy.allowsEndeavorCallback(orgId, to, enabled),
    allowsEndeavorOfficeVoice: (orgId, to) => policy.allowsEndeavorOfficeVoice(orgId, to,
      { ...enabled, ENDEAVOR_CALLBACK_VOICE_ENABLED: "true" }),
    prisma: { $transaction(fn) {
      const next = prior.then(() => fn(tx));
      prior = next.catch(() => {});
      return next;
    } },
    lockInboundLeadPhone: async (_tx, orgId, number) => {
      assert.equal(orgId, call.orgId);
      assert.equal(number, caller);
    },
    sendOutboundSms: async (request) => {
      providerCalls++;
      assert.equal(request.endeavorCallbackMessageId, "proof-message");
      assert.equal(request.body, policy.ENDEAVOR_CALLBACK_INTRO);
      return { providerMessageSid: "SM" + "e".repeat(32), status: "QUEUED" };
    },
    recordOutboundSmsCommunicationEvent: async () => {},
  };
  const exports = {};
  runInNewContext(outputText, { exports, require: () => deps, Date });
  const event = { callSid, orgId: call.orgId, caller, to: call.to };
  assert.equal(await exports.acceptEndeavorCallback({ ...event, digits: "" }), false);
  assert.equal(await exports.acceptEndeavorCallback({ ...event, digits: "2" }), false);
  assert.equal(providerCalls, 0);
  await Promise.all([
    exports.acceptEndeavorCallback({ ...event, digits: "1" }),
    exports.acceptEndeavorCallback({ ...event, digits: "1" }),
  ]);
  assert.equal(offer.digits, "1");
  assert.equal(providerCalls, 1);
  assert.equal(await exports.acceptEndeavorCallback({ ...event, digits: "1" }), true);
  assert.equal(providerCalls, 1);
  assert.equal(await exports.requestEndeavorPhoneCallback({ ...event, digits: "2" }), false);
  Object.assign(offer, { digits: null, pressedAt: null, introMessageId: null });
  await Promise.all([
    exports.requestEndeavorPhoneCallback({ ...event, digits: "2" }),
    exports.requestEndeavorPhoneCallback({ ...event, digits: "2" }),
  ]);
  assert.equal(offer.digits, "2");
  assert.equal(phoneRequests, 1);
  assert.equal(await exports.acceptEndeavorCallback({ ...event, digits: "1" }), false);
  assert.equal(providerCalls, 1);
});


test("office voicemail cannot count as an accepted bridge, and returned calls cannot ring the office in a loop", async () => {
  const { classifyEndeavorOfficeDial, isEndeavorOfficeForwardCandidate, ENDEAVOR_OFFICE_DESTINATION } =
    await import("../lib/endeavor-callback-policy.ts");
  const { buildForwardDialTwiml, buildOfficeScreenTwiml, finishOfficeScreenTwiml } =
    await import("../lib/twilio-voice-copy.ts");
  const leg = { from: "+12535550106", forwardedFrom: null, destination: ENDEAVOR_OFFICE_DESTINATION };
  assert.equal(isEndeavorOfficeForwardCandidate(leg), true);
  assert.equal(isEndeavorOfficeForwardCandidate({ ...leg, from: ENDEAVOR_CALLBACK_SENDER }), false);
  assert.equal(isEndeavorOfficeForwardCandidate({ ...leg, forwardedFrom: ENDEAVOR_OFFICE_DESTINATION }), false);
  assert.equal(isEndeavorOfficeForwardCandidate({ ...leg, destination: ENDEAVOR_CALLBACK_SENDER }), false);
  assert.equal(classifyEndeavorOfficeDial("completed", "false"), "no-answer");
  assert.equal(classifyEndeavorOfficeDial("completed", "true"), "completed");
  assert.equal(classifyEndeavorOfficeDial("completed", ""), "completed");
  const xml = await buildForwardDialTwiml({
    forwardingNumber: ENDEAVOR_OFFICE_DESTINATION, callerId: ENDEAVOR_CALLBACK_SENDER, timeoutSeconds: 20,
    afterCallUrl: "https://example.org/after", officeScreenUrl: "https://example.org/screen",
  }).text();
  assert.ok(xml.includes('answerOnBridge="true"'));
  assert.ok(xml.includes('<Number url="https://example.org/screen"'));
  assert.match(await buildOfficeScreenTwiml("https://example.org/screen?decision=1").text(), /Press 1 to connect/);
  assert.match(await finishOfficeScreenTwiml(false).text(), /<Hangup/);
  assert.doesNotMatch(await finishOfficeScreenTwiml(true).text(), /<Hangup/);
});
