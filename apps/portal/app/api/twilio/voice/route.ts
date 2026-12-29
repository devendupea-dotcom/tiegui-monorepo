import {
  allowsEndeavorOfficeVoice, ENDEAVOR_CALLBACK_SENDER, ENDEAVOR_OFFICE_DESTINATION,
  isEndeavorOfficeForwardCandidate,
} from "@/lib/endeavor-callback-policy";
import { prisma } from "@/lib/prisma";
import { normalizeEnvValue } from "@/lib/env";
import { assessInboundCallRisk } from "@/lib/inbound-call-risk";
import { normalizeE164 } from "@/lib/phone";
import { buildForwardDialTwiml, buildVoicemailFallbackTwiml } from "@/lib/twilio-voice-copy";
import { shouldSendVoiceRiskToVoicemailOnly } from "@/lib/twilio-voice-routing";
import { getBaseUrlFromRequest } from "@/lib/urls";
import {
  asTwilioString,
  maskTwilioAccountSid,
  recordVoiceForwarding,
  recordVoiceVoicemailReached,
  resolveForwardTarget,
  trackVoiceCallStart,
  resolveTwilioVoiceWebhookContext,
  validateTwilioVoiceWebhookRequest,
} from "@/lib/twilio-voice-webhook";

const DEFAULT_FORWARD_DIAL_TIMEOUT_SECONDS = 20;

function getForwardDialTimeoutSeconds(): number {
  const raw = Number.parseInt(normalizeEnvValue(process.env.TWILIO_VOICE_FORWARD_TIMEOUT_SECONDS) || "", 10);
  if (!Number.isFinite(raw)) {
    return DEFAULT_FORWARD_DIAL_TIMEOUT_SECONDS;
  }
  return Math.max(12, Math.min(30, raw));
}

function getAfterCallActionUrl(req: Request, params?: Record<string, string>): string {
  const configured = normalizeEnvValue(process.env.TWILIO_VOICE_AFTER_CALL_URL);
  const base =
    configured ||
    (normalizeEnvValue(process.env.VERCEL_ENV) === "production"
      ? "https://app.tieguisolutions.com/api/webhooks/twilio/after-call"
      : `${getBaseUrlFromRequest(req)}/api/webhooks/twilio/after-call`);

  const url = new URL(base);
  for (const [key, value] of Object.entries(params || {})) {
    url.searchParams.set(key, value);
  }
  return url.toString();
}

export async function POST(req: Request) {
  const form = await req.formData();
  const accountSid = asTwilioString(form.get("AccountSid"));
  const forwardDialTimeoutSeconds = getForwardDialTimeoutSeconds();

  let context: Awaited<ReturnType<typeof resolveTwilioVoiceWebhookContext>>;
  try {
    context = await resolveTwilioVoiceWebhookContext(form);
  } catch {
    console.warn(`[twilio:voice] unable to decrypt auth token for account ${maskTwilioAccountSid(accountSid)}.`);
    return buildVoicemailFallbackTwiml({
      afterCallUrl: getAfterCallActionUrl(req),
    });
  }

  if (!context) {
    console.warn(`[twilio:voice] ignored inbound voice for unknown account ${maskTwilioAccountSid(accountSid)}.`);
    return buildVoicemailFallbackTwiml({
      afterCallUrl: getAfterCallActionUrl(req),
    });
  }

  const validation = validateTwilioVoiceWebhookRequest(req, form, context);
  if (!validation.ok) {
    return new Response(validation.error, { status: validation.status });
  }

  const riskAssessment = await assessInboundCallRisk({
    orgId: context.organization.id,
    fromNumber: asTwilioString(form.get("From")),
    stirVerstat: asTwilioString(form.get("StirVerstat")),
    excludeCallSid: asTwilioString(form.get("CallSid")) || null,
  });
  const voicemailOnlyRisk = shouldSendVoiceRiskToVoicemailOnly(riskAssessment.disposition);

  const trackedCall = await trackVoiceCallStart({
    context,
    form,
    riskAssessment,
    allowLeadCreation: true,
  });

  console.info(
    `[twilio:voice] tracked call start callSid=${asTwilioString(form.get("CallSid")) || "unknown"} status=${trackedCall.status} leadId=${trackedCall.leadId || "none"} orgId=${context.organization.id} risk=${riskAssessment.disposition}:${riskAssessment.score}`,
  );

  const afterCallUrl = getAfterCallActionUrl(req);
  const voicemailAfterCallUrl = getAfterCallActionUrl(req, { voicemailFallback: "1" });

  const callbackVoiceRoute = allowsEndeavorOfficeVoice(
    context.organization.id, normalizeE164(asTwilioString(form.get("To"))),
  ) && context.twilioConfig.phoneNumber === ENDEAVOR_CALLBACK_SENDER;
  if (context.twilioConfig.status === "PAUSED" && !callbackVoiceRoute) {
    await recordVoiceVoicemailReached({
      context,
      form,
      leadId: trackedCall.leadId,
      contactId: trackedCall.contactId,
      callId: trackedCall.callId,
      reason: "twilio_paused",
      riskAssessment,
    });
    return buildVoicemailFallbackTwiml({
      afterCallUrl: voicemailAfterCallUrl,
      businessName: context.organization.name,
    });
  }

  if (voicemailOnlyRisk) {
    console.info(
      `[twilio:voice] voicemail-only risk fallback callSid=${asTwilioString(form.get("CallSid")) || "unknown"} orgId=${context.organization.id} risk=${riskAssessment.disposition}:${riskAssessment.score}`,
    );
    await recordVoiceVoicemailReached({
      context,
      form,
      leadId: trackedCall.leadId,
      contactId: trackedCall.contactId,
      callId: trackedCall.callId,
      reason: "spam_high_risk",
      riskAssessment,
    });
    return buildVoicemailFallbackTwiml({
      afterCallUrl: voicemailAfterCallUrl,
      businessName: context.organization.name,
    });
  }

  let forwardingNumber = await resolveForwardTarget(context);
  if (callbackVoiceRoute) {
    const from = normalizeE164(asTwilioString(form.get("From")));
    const forwardedFrom = normalizeE164(asTwilioString(form.get("ForwardedFrom")));
    const candidate = isEndeavorOfficeForwardCandidate({ from, forwardedFrom, destination: forwardingNumber });
    // If a carrier returns the original caller ID instead of the Twilio
    // caller ID, the preceding inbound leg is still visible in the portal.
    const prior = candidate && from ? await prisma.call.findFirst({
      where: { orgId: context.organization.id, direction: "INBOUND", fromNumberE164: from,
        toNumberE164: ENDEAVOR_CALLBACK_SENDER, startedAt: { gte: new Date(Date.now() - 60_000) },
        NOT: { twilioCallSid: asTwilioString(form.get("CallSid")) } },
      select: { id: true },
    }).catch(() => ({ id: "lookup-unavailable" })) : null;
    if (!candidate || prior) forwardingNumber = null;
  }
  if (!forwardingNumber) {
    await recordVoiceVoicemailReached({
      context,
      form,
      leadId: trackedCall.leadId,
      contactId: trackedCall.contactId,
      callId: trackedCall.callId,
      reason: "missing_forward_target",
      riskAssessment,
    });
    return buildVoicemailFallbackTwiml({
      afterCallUrl: voicemailAfterCallUrl,
      businessName: context.organization.name,
    });
  }

  const officeScreenUrl = callbackVoiceRoute
    ? new URL("/api/webhooks/twilio/endeavor-office-screen", afterCallUrl).toString()
    : undefined;

  await recordVoiceForwarding({
    context,
    form,
    leadId: trackedCall.leadId,
    contactId: trackedCall.contactId,
    callId: trackedCall.callId,
    forwardedTo: forwardingNumber,
  });

  const originalCallerId = normalizeE164(asTwilioString(form.get("From")));
  const fallbackCallerId = normalizeE164(context.twilioConfig.phoneNumber) || context.twilioConfig.phoneNumber;

  console.info(
    `[twilio:voice] forwarding inbound call callSid=${asTwilioString(form.get("CallSid")) || "unknown"} orgId=${context.organization.id} target=${forwardingNumber} timeout=${forwardDialTimeoutSeconds}s callerId=${originalCallerId || fallbackCallerId || "default"} risk=${riskAssessment.disposition}:${riskAssessment.score} afterCall=${afterCallUrl}`,
  );

  return buildForwardDialTwiml({
    afterCallUrl: officeScreenUrl ? getAfterCallActionUrl(req, { endeavorScreened: "1" }) : afterCallUrl,
    officeScreenUrl,
    forwardingNumber,
    timeoutSeconds: forwardDialTimeoutSeconds,
    // Let the owner see the real caller whenever Twilio gives it to us. Fall back to the business line only
    // when the inbound caller number is unavailable.
    callerId: officeScreenUrl ? ENDEAVOR_CALLBACK_SENDER : (originalCallerId ? null : fallbackCallerId),
  });
}
