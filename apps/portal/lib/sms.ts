import { allowsEndeavorCallback, ENDEAVOR_CALLBACK_ORG, ENDEAVOR_CALLBACK_SENDER } from "@/lib/endeavor-callback-policy";
import { practiceWorkspace } from "@/lib/contractor-practice";
import type { MessageStatus } from "@prisma/client";
import { normalizeEnvValue } from "./env";
import { prisma } from "@/lib/prisma";
import { startOfUtcMonth } from "@/lib/usage";
import { maybeSendSmsQuotaAlerts } from "@/lib/usage-alerts";
import { checkSlidingWindowLimit } from "@/lib/rate-limit";
import { normalizeE164 } from "@/lib/phone";
import { lockInboundLeadPhone } from "@/lib/website-intake-dedupe";
import { getTwilioOrgRuntimeConfigByOrgId, sendTwilioMessageWithConfig } from "@/lib/twilio-org";
import { getConfiguredBaseUrl } from "@/lib/urls";
import {
  mapTwilioInitialSendStatus,
} from "@/lib/sms-lifecycle";
import {
  type SmsFailureClassification,
} from "@/lib/sms-failure-intelligence";
import { getPackageEntitlements } from "@/lib/package-entitlements";
import {
  canSendSms,
  type SmsOutboundAudience,
  type SmsOutboundComplianceDecision,
  type SmsOutboundUseCase,
} from "@/lib/sms-outbound-compliance";

type SendSmsInput = {
  orgId: string;
  fromNumberE164?: string | null;
  toNumberE164: string;
  body: string;
  leadId?: string;
  endeavorCallbackMessageId?: string;
  compliance?: {
    audience?: SmsOutboundAudience;
    useCase?: SmsOutboundUseCase;
    leadId?: string | null;
    legacyLeadStatus?: string | null;
    requiresExplicitOptIn?: boolean;
    allowCustomerInitiatedReply?: boolean;
    replyToMessageSid?: string | null;
  };
};

type SendSmsResult = {
  providerMessageSid: string | null;
  providerStatus?: string | null;
  providerErrorCode?: string | null;
  providerErrorMessage?: string | null;
  providerRequestTimedOut?: boolean;
  providerAcceptedUnknown?: boolean;
  failure?: SmsFailureClassification | null;
  status: MessageStatus;
  resolvedFromNumberE164: string | null;
  notice?: string;
  suppressed?: boolean;
  compliance?: SmsOutboundComplianceDecision;
};

function isTwilioSendEnabled(): boolean {
  return normalizeEnvValue(process.env.TWILIO_SEND_ENABLED) === "true";
}

async function refundReservedSmsUsage(input: {
  orgId: string;
  periodStart: Date;
  smsCostEstimateCents: number;
}) {
  await prisma.$transaction(async (tx) => {
    const usage = await tx.organizationUsage.findUnique({
      where: {
        orgId_periodStart: {
          orgId: input.orgId,
          periodStart: input.periodStart,
        },
      },
      select: {
        smsSentCount: true,
        smsCostEstimateCents: true,
      },
    });

    if (!usage || usage.smsSentCount <= 0) {
      return;
    }

    await tx.organizationUsage.update({
      where: {
        orgId_periodStart: {
          orgId: input.orgId,
          periodStart: input.periodStart,
        },
      },
      data: {
        smsSentCount: Math.max(0, usage.smsSentCount - 1),
        smsCostEstimateCents: Math.max(
          0,
          usage.smsCostEstimateCents - input.smsCostEstimateCents,
        ),
      },
    });
  });
}

export async function sendOutboundSms(input: SendSmsInput): Promise<SendSmsResult> {
  const smsCostEstimateCents = Math.max(
    0,
    Math.round(Number(normalizeEnvValue(process.env.TWILIO_SMS_COST_ESTIMATE_CENTS)) || 1),
  );

  const messagingMode = await prisma.organization.findUnique({
    where: { id: input.orgId },
    select: { package: true, messagingLaunchMode: true, licenseNumber:true, email:true },
  });
  if (messagingMode?.licenseNumber === practiceWorkspace.licenseNumber && messagingMode.email === practiceWorkspace.email) {
    return {
      providerMessageSid:null, status:"FAILED", resolvedFromNumberE164:null,
      suppressed:true, notice:"This sample account does not send real texts.",
    };
  }
  const packageEntitlements = getPackageEntitlements(messagingMode?.package);
  const requestedCallback = input.endeavorCallbackMessageId;
  const callback = requestedCallback && allowsEndeavorCallback(input.orgId, input.fromNumberE164 ?? null)
    ? await prisma.endeavorCallbackConsent.findFirst({
        where: {
          orgId: input.orgId, leadId: input.leadId ?? "",
          caller: normalizeE164(input.toNumberE164) ?? "",
          sender: ENDEAVOR_CALLBACK_SENDER, pressedAt: { not: null }, digits: "1",
          OR: [{ introMessageId: requestedCallback }, { replyMessageId: requestedCallback }],
        },
      })
    : null;
  const callbackMessage = callback && requestedCallback
    ? await prisma.message.findFirst({
        where: { id: requestedCallback, orgId: input.orgId, leadId: callback.leadId,
          status: null, providerMessageSid: null, direction: "OUTBOUND",
          fromNumberE164: callback.sender, toNumberE164: callback.caller, body: input.body },
        select: { id: true },
      })
    : null;
  const callbackAllowed = Boolean(callback && callbackMessage);

  if (
    !callbackAllowed && (input.orgId === ENDEAVOR_CALLBACK_ORG ||
      messagingMode?.messagingLaunchMode === "NO_SMS" || !packageEntitlements.canUseLiveSms)
  ) {
    return {
      providerMessageSid: null,
      status: "FAILED",
      resolvedFromNumberE164: normalizeE164(input.fromNumberE164 || null),
      notice: !packageEntitlements.canUseLiveSms
        ? "SMS is not included in this organization's package. Leads, jobs, estimates, invoices, files, and internal notes remain available without Twilio."
        : "SMS is disabled for this organization. Leads, jobs, estimates, invoices, files, and internal notes remain available without Twilio.",
      suppressed: true,
    };
  }

  let twilioConfig: Awaited<ReturnType<typeof getTwilioOrgRuntimeConfigByOrgId>>;
  try {
    twilioConfig = await getTwilioOrgRuntimeConfigByOrgId(input.orgId);
  } catch {
    return {
      providerMessageSid: null,
      status: "FAILED",
      resolvedFromNumberE164: null,
      notice: "Twilio config could not be read. Check token encryption settings.",
    };
  }

  if (!twilioConfig) {
    return {
      providerMessageSid: null,
      status: "FAILED",
      resolvedFromNumberE164: null,
      notice: "Twilio is not configured for this organization.",
    };
  }

  if (callbackAllowed
      ? twilioConfig.phoneNumber !== ENDEAVOR_CALLBACK_SENDER || twilioConfig.status === "PENDING_A2P"
      : twilioConfig.status !== "ACTIVE") {
    return {
      providerMessageSid: null,
      status: "FAILED",
      resolvedFromNumberE164: normalizeE164(twilioConfig.phoneNumber) || twilioConfig.phoneNumber,
      notice: `Twilio status is ${twilioConfig.status}. Sending is paused until ACTIVE.`,
    };
  }

  const resolvedFromNumberE164 =
    normalizeE164(input.fromNumberE164 || null) ||
    normalizeE164(twilioConfig.phoneNumber) ||
    twilioConfig.phoneNumber;

  const normalizedToNumber = normalizeE164(input.toNumberE164) || input.toNumberE164;
  const complianceInput = {
    orgId: input.orgId,
    toNumberE164: normalizedToNumber,
    audience: input.compliance?.audience,
    useCase: input.compliance?.useCase,
    leadId: input.compliance?.leadId,
    legacyLeadStatus: input.compliance?.legacyLeadStatus,
    requiresExplicitOptIn: callbackAllowed ? false : input.compliance?.requiresExplicitOptIn,
    allowCustomerInitiatedReply: input.compliance?.allowCustomerInitiatedReply,
    automatedReply: input.compliance?.replyToMessageSid
      ? { messageSid: input.compliance.replyToMessageSid, fromNumberE164: resolvedFromNumberE164 }
      : undefined,
  };
  const compliance = await canSendSms(complianceInput);

  if (!compliance.allowed) {
    return {
      providerMessageSid: null,
      status: "FAILED",
      resolvedFromNumberE164,
      notice: compliance.reason,
      suppressed: true,
      compliance,
    };
  }

  // Safe default for development: persist outbound rows without calling Twilio.
  if (!isTwilioSendEnabled()) {
    return {
      providerMessageSid: null,
      status: "QUEUED",
      resolvedFromNumberE164,
      notice: "Twilio sending is disabled. Message saved in CRM and marked QUEUED.",
      compliance,
    };
  }

  const toRate = await checkSlidingWindowLimit({
    identifier: `${input.orgId}:${input.toNumberE164}`,
    prefix: "rl:sms:to",
    limit: 6,
    windowSeconds: 60,
  });

  if (!toRate.ok) {
    return {
      providerMessageSid: null,
      status: "FAILED",
      resolvedFromNumberE164,
      notice: "Too many messages to this number. Try again in a minute.",
      compliance,
    };
  }

  const organization = await prisma.organization.findUnique({
    where: { id: input.orgId },
    select: {
      smsMonthlyLimit: true,
      smsHardStop: true,
    },
  });

  if (!organization) {
    return {
      providerMessageSid: null,
      status: "FAILED",
      resolvedFromNumberE164,
      notice: "Organization not found.",
      compliance,
    };
  }

  const limit = organization.smsMonthlyLimit || 0;
  const hardStop = organization.smsHardStop ?? true;
  const periodStart = startOfUtcMonth(new Date());
  let usageReserved = false;

  await prisma.organizationUsage.upsert({
    where: { orgId_periodStart: { orgId: input.orgId, periodStart } },
    create: { orgId: input.orgId, periodStart },
    update: {},
  });

  if (limit > 0 && hardStop) {
    const updated = await prisma.organizationUsage.updateMany({
      where: {
        orgId: input.orgId,
        periodStart,
        smsSentCount: { lt: limit },
      },
      data: {
        smsSentCount: { increment: 1 },
        smsCostEstimateCents: { increment: smsCostEstimateCents },
      },
    });

    if (updated.count === 0) {
      return {
        providerMessageSid: null,
        status: "FAILED",
        resolvedFromNumberE164,
        notice: `SMS quota exceeded (${limit}/month). Sending blocked to prevent surprise charges.`,
        compliance,
      };
    }
    usageReserved = true;
  } else {
    await prisma.organizationUsage.updateMany({
      where: { orgId: input.orgId, periodStart },
      data: {
        smsSentCount: { increment: 1 },
        smsCostEstimateCents: { increment: smsCostEstimateCents },
      },
    });
    usageReserved = true;
  }

  const usage = await prisma.organizationUsage.findUnique({
    where: { orgId_periodStart: { orgId: input.orgId, periodStart } },
    select: { smsSentCount: true },
  });

  if (usage && limit > 0) {
    try {
      await maybeSendSmsQuotaAlerts({
        orgId: input.orgId,
        periodStart,
        used: usage.smsSentCount,
        limit,
      });
    } catch (error) {
      console.warn("Failed to send SMS quota alert email.", error);
    }
  }

  let providerResponse: Awaited<ReturnType<typeof sendTwilioMessageWithConfig>>;
  try {
    const leadId = input.leadId ?? input.compliance?.leadId;
    if (leadId && !await prisma.lead.findFirst({
      where: { id: leadId, orgId: input.orgId, deletedAt: null, phoneE164: normalizedToNumber },
      select: { id: true },
    })) {
      await refundReservedSmsUsage({ orgId: input.orgId, periodStart, smsCostEstimateCents }).catch(() => undefined);
      return {
        providerMessageSid: null,
        status: "FAILED",
        resolvedFromNumberE164,
        notice: "The lead or its phone number is no longer available.",
        suppressed: true,
        compliance,
      };
    }

    // Consent may have changed during rate limiting or quota reservation.
    // Serialize this final decision with any inbound STOP. Release the DB
    // lock before network I/O so a slow carrier cannot stall opt-outs.
    const finalConsent = await prisma.$transaction(async tx => {
      await lockInboundLeadPhone(tx, input.orgId, normalizedToNumber);
      return canSendSms({ ...complianceInput, client: tx });
    });
    const callbackRevoked = Boolean(callback?.pressedAt && finalConsent.consent?.optedOutAt &&
      finalConsent.consent.optedOutAt >= callback.pressedAt);
    if (!finalConsent.allowed || callbackRevoked) {
      await refundReservedSmsUsage({ orgId: input.orgId, periodStart, smsCostEstimateCents }).catch(() => undefined);
      return {
        providerMessageSid: null, status: "FAILED", resolvedFromNumberE164,
        suppressed: true, compliance: finalConsent,
        notice: callbackRevoked ? "A new callback request is required after opting out." : finalConsent.reason ?? undefined,
      };
    }
    providerResponse = await sendTwilioMessageWithConfig({
      config: {
        twilioSubaccountSid: twilioConfig.twilioSubaccountSid,
        twilioAuthToken: twilioConfig.twilioAuthToken,
        messagingServiceSid: twilioConfig.messagingServiceSid,
      },
      toNumberE164: normalizedToNumber,
      fromNumberE164: callbackAllowed || input.compliance?.replyToMessageSid ? resolvedFromNumberE164 : undefined,
      body: input.body,
      statusCallbackUrl: (() => {
        const baseUrl = getConfiguredBaseUrl();
        return baseUrl ? `${baseUrl}/api/webhooks/twilio/sms/status` : null;
      })(),
    });
  } catch (error) {
    if (usageReserved) {
      await refundReservedSmsUsage({
        orgId: input.orgId,
        periodStart,
        smsCostEstimateCents,
      }).catch(() => undefined);
    }

    return {
      providerMessageSid: null,
      providerStatus: null,
      providerErrorCode: "TIEGUI_EXCEPTION",
      providerErrorMessage:
        error instanceof Error ? error.message : "Twilio send failed before the provider accepted the message.",
      status: "FAILED",
      resolvedFromNumberE164,
      notice:
        error instanceof Error
          ? error.message
          : "Twilio send failed before the provider accepted the message.",
      compliance,
    };
  }

  if (!providerResponse.ok) {
    if (usageReserved && !providerResponse.providerAcceptedUnknown) {
      await refundReservedSmsUsage({
        orgId: input.orgId,
        periodStart,
        smsCostEstimateCents,
      }).catch(() => undefined);
    }

    return {
      providerMessageSid: providerResponse.providerMessageSid,
      providerStatus: providerResponse.providerStatus,
      providerErrorCode: providerResponse.providerErrorCode,
      providerErrorMessage: providerResponse.providerErrorMessage,
      providerRequestTimedOut: providerResponse.requestTimedOut,
      providerAcceptedUnknown: providerResponse.providerAcceptedUnknown,
      failure: providerResponse.failure,
      status: providerResponse.providerAcceptedUnknown ? "QUEUED" : "FAILED",
      resolvedFromNumberE164,
      notice: providerResponse.error,
      compliance,
    };
  }

  return {
    providerMessageSid: providerResponse.providerMessageSid,
    providerStatus: providerResponse.providerStatus,
    providerErrorCode: null,
    providerErrorMessage: null,
    providerRequestTimedOut: false,
    providerAcceptedUnknown: false,
    failure: null,
    status: mapTwilioInitialSendStatus(providerResponse.providerStatus),
    resolvedFromNumberE164,
    compliance,
  };
}
