import { normalizeEnvValue } from "@/lib/env";

export const ENDEAVOR_CALLBACK_ORG = "d61dbd9c-8385-488a-8739-4a1ad6885680";
export const ENDEAVOR_CALLBACK_SENDER = "+12532953321";
export const ENDEAVOR_CALLBACK_DISCLOSURE =
  "Thanks for calling Endeavor Homes Northwest. Sorry we missed you. We can send one automated text to the number you're calling from to arrange a callback. Message and data rates may apply. Reply HELP for help or STOP to opt out. Terms and privacy are at endeavorhomesnw.com slash terms and endeavorhomesnw.com slash privacy. Consent is optional and isn't required to buy anything. For a phone callback with no text, press 2. To leave a voicemail, stay on the line. To agree to the text, press 1 now.";
export const ENDEAVOR_PHONE_ONLY_DISCLOSURE =
  "Thanks for calling Endeavor Homes Northwest. Sorry we missed you. To ask our team to call you back without a text, press 2. To leave a voicemail, stay on the line.";
export const ENDEAVOR_PHONE_CALLBACK_CONFIRMATION =
  "Thank you. Your callback request has been sent to the Endeavor Homes Northwest team.";
export const ENDEAVOR_CALLBACK_INTRO =
  "Thanks for calling Endeavor Homes NW! Sorry we missed you. When's a good time for Bruce or Geoff to call you back? Reply STOP to opt out or HELP for help.";
export const ENDEAVOR_CALLBACK_CONFIRMATION =
  "Thank you. Watch for a text from Endeavor Homes Northwest.";

export function allowsEndeavorInbound(orgId: string, to: string | null, env = process.env) {
  return orgId === ENDEAVOR_CALLBACK_ORG && to === ENDEAVOR_CALLBACK_SENDER &&
    normalizeEnvValue(env.ENDEAVOR_INBOUND_SMS_ENABLED) === "true" &&
    normalizeEnvValue(env.TWILIO_VALIDATE_SIGNATURE) === "true";
}

export function allowsEndeavorCallback(orgId: string, to: string | null, env = process.env) {
  return allowsEndeavorInbound(orgId, to, env) &&
    normalizeEnvValue(env.ENDEAVOR_CALLBACK_SMS_ENABLED) === "true" &&
    normalizeEnvValue(env.TWILIO_SEND_ENABLED) === "true";
}

export function shouldOfferEndeavorCallback(input: {
  orgId: string;
  to: string | null;
  dialStatus: string;
  voicemailOnly: boolean;
}, env = process.env) {
  return allowsEndeavorCallback(input.orgId, input.to, env) &&
    input.dialStatus === "no-answer" && !input.voicemailOnly;
}

export function isFreshEndeavorCallbackOffer(offeredAt: Date, now: Date) {
  const ageMs = now.getTime() - offeredAt.getTime();
  return ageMs >= 0 && ageMs <= 2 * 60_000;
}

export function buildEndeavorCallbackReply(staff: unknown, scheduledAt: unknown, now = new Date()) {
  if ((staff !== "Bruce" && staff !== "Geoff") ||
      typeof scheduledAt !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(scheduledAt)) return null;
  const time = new Date(scheduledAt);
  const deltaMs = time.getTime() - now.getTime();
  if (!Number.isFinite(deltaMs) || time.toISOString() !== scheduledAt ||
      deltaMs <= 0 || deltaMs > 30 * 86_400_000) return null;
  const label = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles", weekday: "long", month: "long", day: "numeric",
    hour: "numeric", minute: "2-digit",
  }).format(time);
  return `Endeavor Homes NW here. Thanks for sending a time. ${staff} can call you ${label} Pacific time. Reply STOP to opt out.`;
}

export const ENDEAVOR_OFFICE_DESTINATION = "+12533390657";

export function allowsEndeavorOfficeVoice(orgId: string, sender: string | null, env = process.env) {
  return orgId === ENDEAVOR_CALLBACK_ORG && sender === ENDEAVOR_CALLBACK_SENDER &&
    normalizeEnvValue(env.ENDEAVOR_CALLBACK_VOICE_ENABLED) === "true" &&
    normalizeEnvValue(env.TWILIO_VALIDATE_SIGNATURE) === "true";
}

export function isEndeavorOfficeForwardCandidate(input: {
  from: string | null;
  forwardedFrom: string | null;
  destination: string | null;
}) {
  return Boolean(input.from && input.destination === ENDEAVOR_OFFICE_DESTINATION &&
    input.from !== ENDEAVOR_CALLBACK_SENDER && input.from !== ENDEAVOR_OFFICE_DESTINATION &&
    input.forwardedFrom !== ENDEAVOR_OFFICE_DESTINATION &&
    input.forwardedFrom !== ENDEAVOR_CALLBACK_SENDER);
}

export function classifyEndeavorOfficeDial(dialStatus: string, dialBridged: string) {
  if (dialStatus === "completed" && dialBridged === "false") return "no-answer";
  return dialStatus;
}
