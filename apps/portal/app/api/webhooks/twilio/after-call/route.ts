import { findBlockedCallerByPhone } from "@/lib/blocked-callers";
import { normalizeE164 } from "@/lib/phone";
import { acceptEndeavorCallback, offerEndeavorCallback, requestEndeavorPhoneCallback } from "@/lib/endeavor-callback";
import {
  allowsEndeavorOfficeVoice, classifyEndeavorOfficeDial, ENDEAVOR_CALLBACK_CONFIRMATION,
  ENDEAVOR_CALLBACK_ORG, ENDEAVOR_PHONE_CALLBACK_CONFIRMATION, shouldOfferEndeavorCallback,
} from "@/lib/endeavor-callback-policy";
import {
  asTwilioString,
  emptyTwimlResponse,
  maskTwilioAccountSid,
  recordVoiceDialOutcome,
  recordVoiceVoicemailReached,
  resolveTwilioVoiceWebhookContext,
  validateTwilioVoiceWebhookRequest,
} from "@/lib/twilio-voice-webhook";
import { normalizeEnvValue } from "@/lib/env";
import { assessInboundCallRisk } from "@/lib/inbound-call-risk";
import { buildCallbackTextConfirmationTwiml, buildCallbackTextOfferTwiml, buildVoicemailFallbackTwiml } from "@/lib/twilio-voice-copy";
import { shouldSendVoiceRiskToVoicemailOnly } from "@/lib/twilio-voice-routing";
import { getBaseUrlFromRequest } from "@/lib/urls";

function maskPhone(value: string): string {
  const digits = value.replace(/\D/g, "");
  if (digits.length < 4) return value || "unknown";
  return `***${digits.slice(-4)}`;
}

function getAfterCallActionUrl(req: Request, params?: Record<string, string>): string {
  const configured = normalizeEnvValue(process.env.TWILIO_VOICE_AFTER_CALL_URL);
  const base = configured ||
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
  const requestUrl = new URL(req.url);
  const accountSid = asTwilioString(form.get("AccountSid"));
  const callSid = asTwilioString(form.get("CallSid")) || "unknown";
  const from = asTwilioString(form.get("From"));
  const to = asTwilioString(form.get("To")) || asTwilioString(form.get("Called"));
  let dialStatus = asTwilioString(form.get("DialCallStatus")) || asTwilioString(form.get("CallStatus")) || "unknown";
  const voicemailFallbackStage = requestUrl.searchParams.get("voicemailFallback") === "1";
  const hasRecording = Boolean(asTwilioString(form.get("RecordingSid")) || asTwilioString(form.get("RecordingUrl")));

  console.info(
    `[after-call] received callSid=${callSid} dialStatus=${dialStatus} from=${maskPhone(from)} to=${maskPhone(to)} account=${maskTwilioAccountSid(accountSid)} voicemailFallback=${voicemailFallbackStage ? "yes" : "no"} recording=${hasRecording ? "yes" : "no"}`,
  );

  let context: Awaited<ReturnType<typeof resolveTwilioVoiceWebhookContext>>;
  try {
    context = await resolveTwilioVoiceWebhookContext(form);
  } catch {
    console.warn(`[twilio:voice] unable to decrypt auth token for account ${maskTwilioAccountSid(accountSid)}.`);
    return emptyTwimlResponse();
  }

  if (!context) {
    console.warn(`[twilio:voice] ignored after-call webhook for unknown account ${maskTwilioAccountSid(accountSid)}.`);
    return emptyTwimlResponse();
  }

  const validation = validateTwilioVoiceWebhookRequest(req, form, context);
  if (!validation.ok) {
    return new Response(validation.error, { status: validation.status });
  }

  const orgId = context.organization.id;
  const caller = normalizeE164(from);
  const sender = normalizeE164(to);
  if (requestUrl.searchParams.get("callbackOffer") === "1") {
    if (orgId !== ENDEAVOR_CALLBACK_ORG) return emptyTwimlResponse();
    const digits = asTwilioString(form.get("Digits"));
    const accepted = caller && sender && await (async () => {
      if (await findBlockedCallerByPhone({ orgId, phone: caller })) return false;
      const selectCallback = digits === "2" ? requestEndeavorPhoneCallback : acceptEndeavorCallback;
      return selectCallback({ orgId, callSid, caller, to: sender, digits });
    })().catch(() => false);
    if (!accepted) {
      await recordVoiceVoicemailReached({ context, form, reason: "callback_menu_voicemail" }).catch(() => undefined);
    }
    return accepted
      ? buildCallbackTextConfirmationTwiml(digits === "2" ? ENDEAVOR_PHONE_CALLBACK_CONFIRMATION : ENDEAVOR_CALLBACK_CONFIRMATION)
      : buildVoicemailFallbackTwiml({
          afterCallUrl: getAfterCallActionUrl(req, { voicemailFallback: "1" }),
          businessName: context.organization.name,
        });
  }

  if (requestUrl.searchParams.get("endeavorScreened") === "1" && allowsEndeavorOfficeVoice(orgId, sender)) {
    const effective = classifyEndeavorOfficeDial(dialStatus, asTwilioString(form.get("DialBridged")));
    if (effective !== dialStatus) {
      // Reclassify only after validating Twilio's untouched signed payload.
      // A picked-up office voicemail did not accept or bridge the call.
      form.set("DialCallStatus", effective);
      dialStatus = effective;
    }
  }
  const riskAssessment = await assessInboundCallRisk({
    orgId: context.organization.id,
    fromNumber: asTwilioString(form.get("From")),
    stirVerstat: asTwilioString(form.get("StirVerstat")),
    excludeCallSid: callSid === "unknown" ? null : callSid,
  });
  const voicemailOnlyRisk = shouldSendVoiceRiskToVoicemailOnly(riskAssessment.disposition);

  const shouldOfferVoicemailFallback =
    !voicemailFallbackStage &&
    !hasRecording &&
    (dialStatus === "no-answer" || dialStatus === "busy" || dialStatus === "failed" || dialStatus === "canceled");

  if (shouldOfferVoicemailFallback) {
    const fallbackUrl = getAfterCallActionUrl(req, { voicemailFallback: "1" });
    const interimOutcome = await recordVoiceDialOutcome({
      context,
      form,
      voicemailFallbackStage: false,
      riskAssessment,
      allowLeadCreation: true,
      skipMissedCallRecovery: voicemailOnlyRisk || orgId === ENDEAVOR_CALLBACK_ORG,
    });
    if (caller && interimOutcome.leadId && !voicemailOnlyRisk &&
        allowsEndeavorOfficeVoice(orgId, sender) && dialStatus === "no-answer" &&
        requestUrl.searchParams.get("endeavorScreened") === "1") {
      const disclosure = await offerEndeavorCallback({
        callSid, orgId, leadId: interimOutcome.leadId, caller,
        smsOffered: shouldOfferEndeavorCallback({ orgId, to: sender, dialStatus, voicemailOnly: voicemailOnlyRisk }),
      }).catch(() => null);
      if (disclosure) return buildCallbackTextOfferTwiml({
        actionUrl: getAfterCallActionUrl(req, { callbackOffer: "1" }), disclosure,
      });
    }
    await recordVoiceVoicemailReached({
      context,
      form,
      leadId: interimOutcome.leadId,
      contactId: interimOutcome.contactId,
      callId: interimOutcome.callId,
      reason: dialStatus,
      riskAssessment,
    });
    console.info(
      `[after-call] no-answer fallback to voicemail callSid=${callSid} orgId=${context.organization.id} fallbackUrl=${fallbackUrl}`,
    );
    return buildVoicemailFallbackTwiml({
      afterCallUrl: fallbackUrl,
      businessName: context.organization.name,
    });
  }

  const outcome = await recordVoiceDialOutcome({
    context,
    form,
    voicemailFallbackStage,
    riskAssessment,
    allowLeadCreation: true,
    skipMissedCallRecovery: voicemailOnlyRisk || orgId === ENDEAVOR_CALLBACK_ORG,
  });

  console.info(
    `[after-call] processed callSid=${callSid} status=${outcome.status} leadId=${outcome.leadId || "none"} orgId=${context.organization.id} risk=${riskAssessment.disposition}:${riskAssessment.score}`,
  );
  return emptyTwimlResponse();
}
