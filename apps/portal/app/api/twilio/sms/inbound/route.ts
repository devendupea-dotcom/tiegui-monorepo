import { allowsEndeavorInbound, ENDEAVOR_CALLBACK_ORG } from "@/lib/endeavor-callback-policy";
import { routeDemoInbound } from "@/lib/sms-demo/router";
import { findBlockedCallerByPhone } from "@/lib/blocked-callers";
import { scheduleWorkspacePush } from "@/lib/workspace-push";
import { handleConversationalSmsInbound } from "@/lib/conversational-sms";
import { recordOutboundSmsCommunicationEvent } from "@/lib/communication-events";
import {
  buildCommunicationIdempotencyKey,
  upsertCommunicationEvent,
} from "@/lib/communication-events";
import { ensureLeadAndContactForInboundPhone } from "@/lib/lead-contact-resolution";
import { lockInboundLeadPhone } from "@/lib/website-intake-dedupe";
import { prisma } from "@/lib/prisma";
import { normalizeE164 } from "@/lib/phone";
import { journeyOwnerEmails } from "@/lib/buyer-journey";
import { isEmailDeliveryConfigured, sendEmail } from "@/lib/mailer";
import { getConfiguredBaseUrl } from "@/lib/urls";
import {
  buildSmsComplianceReply,
  parseSmsComplianceKeyword,
} from "@/lib/sms-compliance";
import { resolveSmsConsent } from "@/lib/sms-consent-recovery";
import { validateTwilioWebhook } from "@/lib/twilio";
import { startOfUtcMonth } from "@/lib/usage";
import { normalizeEnvValue } from "@/lib/env";
import { maskSid } from "@/lib/twilio-config-crypto";
import { getTwilioOrgRuntimeConfigByAccountSid } from "@/lib/twilio-org";

function twimlOk() {
  return new Response("<Response></Response>", {
    status: 200,
    headers: {
      "content-type": "text/xml; charset=utf-8",
    },
  });
}

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function twimlMessage(body: string) {
  return new Response(
    `<Response><Message>${escapeXml(body)}</Message></Response>`,
    {
      status: 200,
      headers: {
        "content-type": "text/xml; charset=utf-8",
      },
    },
  );
}

function asString(value: FormDataEntryValue | null): string {
  return typeof value === "string" ? value.trim() : "";
}

function parseTwilioOptOutType(
  value: string,
): "STOP" | "START" | "HELP" | null {
  const normalized = value.trim().toUpperCase();
  if (normalized === "STOP") return "STOP";
  if (normalized === "START") return "START";
  if (normalized === "HELP") return "HELP";
  return null;
}

async function recordComplianceAutoReply(input: {
  orgId: string;
  leadId: string;
  contactId: string | null;
  conversationId: string | null;
  fromNumberE164: string;
  toNumberE164: string;
  body: string;
}) {
  const now = new Date();

  await prisma.$transaction(async (tx) => {
    const message = await tx.message.create({
      data: {
        orgId: input.orgId,
        leadId: input.leadId,
        direction: "OUTBOUND",
        type: "AUTOMATION",
        fromNumberE164: input.fromNumberE164,
        toNumberE164: input.toNumberE164,
        body: input.body,
        provider: "TWILIO",
        status: "SENT",
      },
      select: {
        id: true,
        createdAt: true,
      },
    });

    await recordOutboundSmsCommunicationEvent(tx, {
      orgId: input.orgId,
      leadId: input.leadId,
      contactId: input.contactId,
      conversationId: input.conversationId,
      messageId: message.id,
      body: input.body,
      fromNumberE164: input.fromNumberE164,
      toNumberE164: input.toNumberE164,
      status: "SENT",
      occurredAt: message.createdAt,
    });

    await tx.lead.update({
      where: { id: input.leadId },
      data: {
        lastContactedAt: now,
        lastOutboundAt: now,
        nextFollowUpAt: null,
      },
    });
  });
}

async function handleBusinessInbound(req: Request) {
  const form = await req.formData();
  const accountSid = asString(form.get("AccountSid"));
  if (!accountSid) {
    return twimlOk();
  }

  let twilioConfig: Awaited<
    ReturnType<typeof getTwilioOrgRuntimeConfigByAccountSid>
  >;
  try {
    twilioConfig = await getTwilioOrgRuntimeConfigByAccountSid(accountSid);
  } catch {
    console.warn(
      `[twilio:sms] unable to decrypt auth token for account ${maskSid(accountSid)}.`,
    );
    return new Response("", { status: 503 });
  }

  if (!twilioConfig) {
    console.warn(
      `[twilio:sms] ignored inbound webhook for unknown account ${maskSid(accountSid)}.`,
    );
    return twimlOk();
  }

  const validation = validateTwilioWebhook(req, form, {
    authToken: twilioConfig.twilioAuthToken,
  });
  if (!validation.ok) {
    return new Response(validation.error, { status: validation.status });
  }

  const fromNumber = normalizeE164(asString(form.get("From")));
  const toNumber =
    normalizeE164(asString(form.get("To"))) ||
    normalizeE164(twilioConfig.phoneNumber);
  const body = asString(form.get("Body"));
  const messageSid = asString(form.get("MessageSid")) || null;
  const optOutType = parseTwilioOptOutType(asString(form.get("OptOutType")));

  const endeavorInbound = twilioConfig.organizationId === ENDEAVOR_CALLBACK_ORG;
  if (endeavorInbound && (
    !allowsEndeavorInbound(twilioConfig.organizationId, normalizeE164(asString(form.get("To")))) ||
    twilioConfig.phoneNumber !== toNumber || !messageSid || !/^(SM|MM)[0-9a-f]{32}$/i.test(messageSid))) {
    return twimlOk();
  }
  if (!fromNumber || !toNumber || !body) {
    return twimlOk();
  }
  const now = new Date();
  const periodStart = startOfUtcMonth(now);
  const smsCostEstimateCents = Math.max(
    0,
    Math.round(
      Number(normalizeEnvValue(process.env.TWILIO_SMS_COST_ESTIMATE_CENTS)) ||
        1,
    ),
  );

  const organization = await prisma.organization.findFirst({
    where: { id: twilioConfig.organizationId },
    select: {
      id: true,
      name: true,
      phone: true,
      messageLanguage: true,
      portalVertical: true,
    },
  });

  if (!organization) {
    return twimlOk();
  }

  const complianceKeyword = optOutType || parseSmsComplianceKeyword(body);
  const changesConsent = complianceKeyword === "STOP" || complianceKeyword === "START";
  const blockedCaller = await findBlockedCallerByPhone({
    orgId: organization.id,
    phone: fromNumber,
  });

  if (blockedCaller && complianceKeyword !== "STOP") {
    console.info(
      `[twilio:sms] ignored inbound sms from blocked caller orgId=${organization.id} blockId=${blockedCaller.id}`,
    );
    return twimlOk();
  }

  const lead = await prisma.$transaction(async (tx) => {
    // Twilio retries must not advance lastInboundAt or cancel the original reply.
    // Use the same phone lock as lead resolution and keep it through persistence.
    if (messageSid || changesConsent) await lockInboundLeadPhone(tx, organization.id, fromNumber);
    if (messageSid) {
      const existing = await tx.message.findUnique({
        where: { providerMessageSid: messageSid },
        select: { id: true, leadId: true },
      });
      if (existing) {
        if (!changesConsent) return null;
        // Resume a failed command only. Never recreate a completed command
        // from a late retry, increment usage twice or replay a conversation.
        const pending = await tx.smsConsentCommand.findFirst({
          where: { id: existing.id, orgId: organization.id, phoneE164: fromNumber, keyword: complianceKeyword },
          select: { id: true },
        });
        if (!pending) return null;
        return { id: existing.leadId, customerId: null, conversationState: null, messageId: existing.id };
      }
    }

    const resolved = await ensureLeadAndContactForInboundPhone(tx, {
      orgId: organization.id,
      phoneE164: fromNumber,
      at: now,
      preferredLanguage: organization.messageLanguage === "ES" ? "ES" : null,
      leadSource: "CALL",
    });

    if (!resolved.leadId) {
      if (changesConsent) throw new Error("Cannot persist SMS consent receipt");
      return null;
    }
    const inboundLead = await tx.lead.findUnique({
      where: { id: resolved.leadId },
      select: {
        id: true,
        status: true,
        customerId: true,
        conversationState: { select: { id: true } },
      },
    });
    if (!inboundLead) {
      if (changesConsent) throw new Error("Cannot persist SMS consent receipt");
      return null;
    }

    const message = await tx.message.create({
      data: {
        orgId: organization.id,
        leadId: inboundLead.id,
        direction: "INBOUND",
        type: "MANUAL",
        fromNumberE164: fromNumber,
        toNumberE164: toNumber,
        body,
        provider: "TWILIO",
        providerMessageSid: messageSid,
        status: "DELIVERED",
      },
      select: { id: true },
    });
    await upsertCommunicationEvent(tx, {
      orgId: organization.id,
      leadId: inboundLead.id,
      contactId: inboundLead.customerId,
      conversationId: inboundLead.conversationState?.id || null,
      messageId: message.id,
      type: "INBOUND_SMS_RECEIVED",
      channel: "SMS",
      occurredAt: now,
      summary: "Inbound SMS received",
      metadataJson: { body, fromNumberE164: fromNumber, toNumberE164: toNumber },
      provider: "TWILIO",
      providerMessageSid: messageSid,
      providerStatus: "delivered",
      idempotencyKey: messageSid
        ? buildCommunicationIdempotencyKey("sms-inbound", organization.id, messageSid)
        : buildCommunicationIdempotencyKey("sms-inbound", organization.id, inboundLead.id, body, now.toISOString()),
    });
    await tx.organizationUsage.upsert({
      where: { orgId_periodStart: { orgId: organization.id, periodStart } },
      create: {
        orgId: organization.id,
        periodStart,
        smsReceivedCount: 1,
        smsCostEstimateCents,
      },
      update: {
        smsReceivedCount: { increment: 1 },
        smsCostEstimateCents: { increment: smsCostEstimateCents },
      },
    });
    if (complianceKeyword === "STOP" || complianceKeyword === "START") {
      await tx.smsConsentCommand.create({
        data: { id: message.id, orgId: organization.id, phoneE164: fromNumber, keyword: complianceKeyword },
      });
    } else if (!complianceKeyword && messageSid && twilioConfig.status !== "PAUSED" && inboundLead.status !== "DNC") {
      // An inbound text can also create its lead. Alert once, for the message.
      await scheduleWorkspacePush({ orgId: organization.id, kind: "message", eventId: message.id }, tx);
    }
    return { ...inboundLead, messageId: message.id };
  });

  if (!lead) return twimlOk();
  if (complianceKeyword) {
    if (changesConsent) {
      try {
        const result = await resolveSmsConsent({
          orgId: organization.id, phoneE164: fromNumber, messageId: lead.messageId,
        });
        if (!result.confirmed) return twimlOk();
      } catch {
        // The committed command blocks sends and can be recovered by the
        // scheduler even if the provider never replays its inbound webhook.
        console.warn("[twilio:sms] consent processing deferred");
        return new Response("", { status: 503, headers: { "Cache-Control": "no-store" } });
      }
    }
    // Twilio handles standard long-code STOP/START responses. Keep the portal
    // consent record in sync without sending a second confirmation.
    if (optOutType || blockedCaller || (endeavorInbound && changesConsent)) return twimlOk();
    const complianceReply = buildSmsComplianceReply({
      keyword: complianceKeyword,
      bizName: organization.name,
      bizPhone: organization.phone || twilioConfig.phoneNumber || toNumber,
    });
    try {
      await recordComplianceAutoReply({
        orgId: organization.id,
        leadId: lead.id,
        contactId: lead.customerId,
        conversationId: lead.conversationState?.id || null,
        fromNumberE164: toNumber,
        toNumberE164: fromNumber,
        body: complianceReply,
      });
    } catch {
      console.warn("[twilio:sms] compliance reply history could not be saved");
    }
    return twimlMessage(complianceReply);
  }

  if (
    organization.portalVertical === "HOMEBUILDER" &&
    messageSid &&
    isEmailDeliveryConfigured()
  ) {
    try {
      const base = getConfiguredBaseUrl();
      const recipients = await journeyOwnerEmails(organization.id);
      if (base && recipients.length)
        await sendEmail({
          to: recipients.join(","),
          subject: "A homebuyer replied",
          text: `A new reply is in your TieGui inbox: ${base}/app/inbox?leadId=${encodeURIComponent(lead.id)}`,
          idempotencyKey: `buyer-inbound/${organization.id}/${messageSid}`,
        });
    } catch {
      console.warn(
        "[twilio:sms] builder reply email could not be delivered",
        { orgId: organization.id },
      );
    }
  }
  if (endeavorInbound) return twimlOk();

  try {
    await handleConversationalSmsInbound({
      orgId: organization.id,
      leadId: lead.id,
      inboundBody: body,
      toNumberE164: toNumber,
      inboundMessageSid: messageSid,
    });
  } catch (error) {
    console.error("[twilio:sms] conversational handler failed", {
      orgId: organization.id,
      leadId: lead.id,
      error: error instanceof Error ? error.message : "unknown",
    });
  }

  return twimlOk();
}

// Demo routing is additive: unsolicited texts and calls keep the real business flow.
export async function POST(req: Request) {
  const demo = await routeDemoInbound(req.clone());
  return demo || handleBusinessInbound(req);
}
