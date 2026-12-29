import { allowsEndeavorOfficeVoice, ENDEAVOR_CALLBACK_SENDER, ENDEAVOR_OFFICE_DESTINATION } from "@/lib/endeavor-callback-policy";
import { normalizeE164 } from "@/lib/phone";
import { validateTwilioWebhook } from "@/lib/twilio";
import { buildOfficeScreenTwiml, finishOfficeScreenTwiml } from "@/lib/twilio-voice-copy";
import { getTwilioOrgRuntimeConfigByAccountSid } from "@/lib/twilio-org";

export async function POST(req: Request) {
  const form = await req.formData();
  const value = (field: string) => String(form.get(field) ?? "");
  const config = await getTwilioOrgRuntimeConfigByAccountSid(value("AccountSid")).catch(() => null);
  if (!config || !allowsEndeavorOfficeVoice(config.organizationId, config.phoneNumber) ||
      config.phoneNumber !== ENDEAVOR_CALLBACK_SENDER ||
      normalizeE164(value("To")) !== ENDEAVOR_OFFICE_DESTINATION) return finishOfficeScreenTwiml(false);
  const valid = validateTwilioWebhook(req, form, { authToken: config.twilioAuthToken });
  if (!valid.ok) return new Response(valid.error, { status: valid.status });
  const action = new URL(req.url);
  if (action.searchParams.get("decision") === "1") {
    return finishOfficeScreenTwiml(value("Digits") === "1");
  }
  action.searchParams.set("decision", "1");
  return buildOfficeScreenTwiml(action.toString());
}
