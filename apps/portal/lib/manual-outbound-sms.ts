import {
  Prisma,
  type MessageDirection,
  type MessageStatus,
  type MessageType,
} from "@prisma/client";
import { recordOutboundSmsCommunicationEvent } from "@/lib/communication-events";
import type { AppApiActor } from "@/lib/app-api-permissions";
import { normalizeE164 } from "@/lib/phone";
import { prisma } from "@/lib/prisma";
import { sendOutboundSms } from "@/lib/sms";
import { recoverUnmatchedOutboundSmsStatusCallbacks } from "@/lib/sms-status-reconciliation";
import { maskSid } from "@/lib/twilio-config-crypto";
import { getPackageEntitlements } from "@/lib/package-entitlements";
import {
  canComposeManualSms,
  getTwilioMessagingComposeNotice,
  resolveTwilioMessagingReadiness,
  type TwilioMessagingReadinessCode,
} from "@/lib/twilio-readiness";
import type { SmsFailureClassification } from "@/lib/sms-failure-intelligence";
import { canSendSms } from "@/lib/sms-outbound-compliance";
import { ensureInitialManualSmsCompliance } from "@/lib/sms-compliance";
import { resolveManualSmsOutcome, type ManualSmsRecordedState } from "@/lib/manual-sms-outcome";
import { resolveMessageLocale } from "@/lib/message-language";

type ManualLeadContext = {
  id: string;
  orgId: string;
  phoneE164: string | null;
  customerId: string | null;
  conversationState: {
    id: string;
  } | null;
};

type ManualLeadMessage = {
  id: string;
  direction: MessageDirection;
  type: MessageType;
  fromNumberE164: string;
  toNumberE164: string;
  body: string;
  provider: "TWILIO";
  providerMessageSid: string | null;
  status: MessageStatus | null;
  createdAt: Date;
};

export type ManualSmsDeliveryState = ManualSmsRecordedState | "SUPPRESSED" | "NOT_LIVE";

export type ManualLeadSmsSendResult =
  | {
      ok: false;
      httpStatus: number;
      error: string;
      notice?: string;
      deliveryState: ManualSmsDeliveryState;
      liveSend: boolean;
      readinessCode: TwilioMessagingReadinessCode;
      failure?: SmsFailureClassification | null;
    }
  | {
      ok: true;
      httpStatus: 200;
      message: ManualLeadMessage;
      notice?: string;
      deliveryState: Exclude<ManualSmsDeliveryState, "SUPPRESSED" | "NOT_LIVE">;
      liveSend: boolean;
      readinessCode: TwilioMessagingReadinessCode;
      failure?: SmsFailureClassification | null;
    };

export async function sendManualLeadSms(input: {
  actor: Pick<AppApiActor, "id">;
  lead: ManualLeadContext;
  body: string;
  fromNumberE164?: string | null;
  clientIdempotencyKey?: string | null;
}): Promise<ManualLeadSmsSendResult> {
  const organization = await prisma.organization.findUnique({
    where: { id: input.lead.orgId },
    select: {
      name: true,
      messageLanguage: true,
      package: true,
      smsFromNumberE164: true,
      messagingLaunchMode: true,
      twilioConfig: {
        select: {
          phoneNumber: true,
          status: true,
        },
      },
    },
  });

  const readiness = resolveTwilioMessagingReadiness({
    twilioConfig: organization?.twilioConfig || null,
  });
  const packageEntitlements = getPackageEntitlements(organization?.package);

  if (
    organization?.messagingLaunchMode === "NO_SMS" ||
    !packageEntitlements.canUseLiveSms
  ) {
    return {
      ok: false,
      httpStatus: 409,
      error: !packageEntitlements.canUseLiveSms
        ? "SMS is not included in this business package. Leads, jobs, estimates, invoices, files, and internal notes can still be used without Twilio."
        : "SMS is disabled for this business. Leads, jobs, estimates, invoices, files, and internal notes can still be used without Twilio.",
      notice: !packageEntitlements.canUseLiveSms
        ? "Move this org to a messaging-enabled package before enabling live SMS."
        : "SMS is disabled for this business. Enable Live SMS only when the customer opts into Twilio.",
      deliveryState: "NOT_LIVE",
      liveSend: false,
      readinessCode: readiness.code,
    };
  }

  const resolvedFromNumber =
    normalizeE164(input.fromNumberE164 || null) ||
    normalizeE164(organization?.twilioConfig?.phoneNumber || null) ||
    normalizeE164(organization?.smsFromNumberE164 || null);

  if (!resolvedFromNumber) {
    return {
      ok: false,
      httpStatus: 400,
      error: "No outbound SMS number is configured for this business yet.",
      deliveryState: "NOT_LIVE",
      liveSend: false,
      readinessCode: readiness.code,
    };
  }

  if (!canComposeManualSms(readiness.code)) {
    const notice =
      getTwilioMessagingComposeNotice(readiness.code) ||
      "Messaging is not live for this workspace yet.";
    return {
      ok: false,
      httpStatus: 409,
      error: notice,
      notice,
      deliveryState: "NOT_LIVE",
      liveSend: false,
      readinessCode: readiness.code,
    };
  }

  const recipient = normalizeE164(input.lead.phoneE164);
  if (!recipient) {
    return { ok: false, httpStatus: 400, error: "Add a valid mobile number before sending.", deliveryState: "SUPPRESSED", liveSend: false, readinessCode: readiness.code };
  }

  const priorOutbound = await prisma.message.findFirst({
    where: {
      orgId: input.lead.orgId,
      leadId: input.lead.id,
      direction: "OUTBOUND",
      toNumberE164: recipient,
      providerMessageSid: { not: null },
      status: { in: ["SENT", "DELIVERED"] },
    },
    select: { id: true },
  });
  const bodyForSend = priorOutbound
    ? input.body
    : ensureInitialManualSmsCompliance({
        body: input.body,
        bizName: organization?.name || "Our office",
        locale: resolveMessageLocale({
          organizationLanguage: organization?.messageLanguage,
          leadPreferredLanguage: null,
        }),
      });

  if (bodyForSend.length > 1600) {
    return {
      ok: false,
      httpStatus: 400,
      error:
        "Message is too long after adding the required first-message sender and STOP disclosure. Shorten the note and try again.",
      deliveryState: "SUPPRESSED",
      liveSend: false,
      readinessCode: readiness.code,
    };
  }

  const consent = await canSendSms({
    orgId: input.lead.orgId, toNumberE164: recipient,
    audience: "CUSTOMER", useCase: "CONVERSATIONAL",
    leadId: input.lead.id, allowCustomerInitiatedReply: true,
  });
  if (!consent.allowed) {
    return { ok: false, httpStatus: 403, error: consent.reason, deliveryState: "SUPPRESSED", liveSend: false, readinessCode: readiness.code };
  }

  // Establish the contact and conversation before contacting Twilio. A legacy
  // lead otherwise can send successfully but fail to record its history.
  const refs = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${input.lead.orgId}), hashtext(${recipient}))`;
    const current = await tx.lead.findFirst({
      where: { id: input.lead.id, orgId: input.lead.orgId },
      select: { customerId: true, phoneE164: true, contactName: true, businessName: true },
    });
    if (!current || normalizeE164(current.phoneE164) !== recipient) return null;
    let contactId: string;
    if (current.customerId) {
      const linked = await tx.customer.findFirst({
        where: { id: current.customerId, orgId: input.lead.orgId },
        select: { id: true },
      });
      if (!linked) return null;
      contactId = linked.id;
    } else {
      const possibleMatch = await tx.customer.findFirst({
        where: { orgId: input.lead.orgId, phoneE164: recipient },
        select: { id: true },
      });
      // Never silently merge distinct customers who share a number.
      if (possibleMatch) return null;
      const created = await tx.customer.create({
        data: {
          orgId: input.lead.orgId,
          name: current.contactName?.trim() || current.businessName?.trim() || recipient,
          phoneE164: recipient,
          createdByUserId: input.actor.id || null,
        },
        select: { id: true },
      });
      const change = await tx.lead.updateMany({
        where: { id: input.lead.id, orgId: input.lead.orgId, customerId: null, phoneE164: current.phoneE164 },
        data: { customerId: created.id },
      });
      if (change.count !== 1) {
        await tx.customer.delete({ where: { id: created.id } });
        return null;
      }
      contactId = created.id;
    }
    const conversation = await tx.leadConversationState.upsert({
      where: { leadId: input.lead.id },
      update: {},
      create: { orgId: input.lead.orgId, leadId: input.lead.id },
      select: { id: true, orgId: true },
    });
    return conversation.orgId === input.lead.orgId ? { contactId, conversationId: conversation.id } : null;
  }, { timeout: 15000 });
  if (!refs) {
    return {
      ok: false,
      httpStatus: 409,
      error: "This lead’s phone or customer link needs review. Confirm the correct customer and number before sending.",
      deliveryState: "SUPPRESSED",
      liveSend: false,
      readinessCode: readiness.code,
    };
  }

  const providerResult = await sendOutboundSms({
    orgId: input.lead.orgId,
    fromNumberE164: resolvedFromNumber,
    toNumberE164: recipient,
    body: bodyForSend,
    compliance: {
      audience: "CUSTOMER",
      useCase: "CONVERSATIONAL",
      leadId: input.lead.id,
      allowCustomerInitiatedReply: true,
    },
  });
  const finalFromNumber =
    providerResult.resolvedFromNumberE164 || resolvedFromNumber;

  if (!finalFromNumber) {
    return {
      ok: false,
      httpStatus: 400,
      error:
        providerResult.notice ||
        "No outbound SMS number is configured for this business yet.",
      notice: providerResult.notice,
      deliveryState: "NOT_LIVE",
      liveSend: false,
      readinessCode: readiness.code,
    };
  }

  if (providerResult.suppressed) {
    return {
      ok: false,
      httpStatus: 403,
      error:
        providerResult.notice ||
        "Suppressed outbound SMS because the contact is opted out.",
      notice: providerResult.notice,
      deliveryState: "SUPPRESSED",
      liveSend: false,
      readinessCode: readiness.code,
    };
  }

  const outcome = resolveManualSmsOutcome(providerResult);
  const now = new Date();
  const pausedUntil = new Date(now.getTime() + 24 * 60 * 60 * 1000);

  const created = await prisma.$transaction(async (tx) => {
    const message = await tx.message.create({
      data: {
        orgId: input.lead.orgId,
        leadId: input.lead.id,
        direction: "OUTBOUND",
        type: "MANUAL",
        fromNumberE164: finalFromNumber,
        toNumberE164: recipient,
        body: bodyForSend,
        provider: "TWILIO",
        providerMessageSid: providerResult.providerMessageSid,
        status: providerResult.status,
      },
      select: {
        id: true,
        direction: true,
        type: true,
        fromNumberE164: true,
        toNumberE164: true,
        body: true,
        provider: true,
        providerMessageSid: true,
        status: true,
        createdAt: true,
      },
    });

    await recordOutboundSmsCommunicationEvent(tx, {
      orgId: input.lead.orgId,
      leadId: input.lead.id,
      contactId: refs.contactId,
      conversationId: refs.conversationId,
      messageId: message.id,
      actorUserId: input.actor.id || null,
      body: bodyForSend,
      fromNumberE164: finalFromNumber,
      toNumberE164: recipient,
      providerMessageSid: providerResult.providerMessageSid,
      status: providerResult.status,
      deliveryNotice: providerResult.notice || null,
      providerStatus: providerResult.providerStatus || null,
      providerErrorCode: providerResult.providerErrorCode || null,
      providerErrorMessage: providerResult.providerErrorMessage || null,
      providerRequestTimedOut: providerResult.providerRequestTimedOut || false,
      providerAcceptedUnknown: providerResult.providerAcceptedUnknown || false,
      failure: providerResult.failure || null,
      clientIdempotencyKey: input.clientIdempotencyKey || null,
      occurredAt: message.createdAt,
    });

    // A local copy, rejection, or provider timeout is not a confirmed follow-up.
    if (outcome.hasProviderAcceptance) {
      await tx.lead.updateMany({
        where: { id: input.lead.id, orgId: input.lead.orgId },
        data: {
          lastContactedAt: now,
          lastOutboundAt: now,
        },
      });

      await tx.lead.updateMany({
        where: { id: input.lead.id, orgId: input.lead.orgId, firstContactedAt: null },
        data: { firstContactedAt: now },
      });

      await tx.leadConversationState.updateMany({
        where: {
          leadId: input.lead.id,
          stage: {
            in: [
              "NEW",
              "ASKED_WORK",
              "ASKED_ADDRESS",
              "ASKED_TIMEFRAME",
              "OFFERED_BOOKING",
              "HUMAN_TAKEOVER",
            ],
          },
        },
        data: {
          stage: "HUMAN_TAKEOVER",
          pausedUntil,
          nextFollowUpAt: null,
          followUpStep: 0,
          bookingOptions: Prisma.DbNull,
        },
      });

      await tx.leadConversationAuditEvent.create({
        data: {
          orgId: input.lead.orgId,
          leadId: input.lead.id,
          action: "TAKEOVER_TRIGGERED",
          metadataJson: {
            reason: "Manual outbound message",
            actorUserId: input.actor.id || "unknown",
            pausedUntil: pausedUntil.toISOString(),
          },
        },
      });

      await tx.smsDispatchQueue.updateMany({
        where: {
          orgId: input.lead.orgId,
          leadId: input.lead.id,
          status: "QUEUED",
        },
        data: {
          status: "FAILED",
          lastError: "Canceled after manual outbound message.",
        },
      });
    }

    return message;
  }, { timeout: 15000 });

  try {
    await recoverUnmatchedOutboundSmsStatusCallbacks({
      orgId: input.lead.orgId,
      providerMessageSid: providerResult.providerMessageSid,
    });
  } catch (error) {
    console.warn(
      `[sms:manual] failed to recover unmatched status callback providerMessageSid=${maskSid(
        providerResult.providerMessageSid,
      )}`,
      error,
    );
  }

  return {
    ok: true,
    httpStatus: 200,
    message: created,
    notice: undefined,
    deliveryState: outcome.deliveryState,
    liveSend: readiness.code === "ACTIVE",
    readinessCode: readiness.code,
    failure: providerResult.failure || null,
  };
}
