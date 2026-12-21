import { addMinutes } from "date-fns";
import type { EventType, Prisma } from "@prisma/client";
import { activeBookingEventStatuses } from "@/lib/booking-read-model";
import { scheduleWorkspacePush } from "@/lib/workspace-push";
import {
  DEFAULT_CALENDAR_TIMEZONE,
  ensureTimeZone,
  toUtcFromLocalDateTime,
} from "@/lib/calendar/dates";
import {
  buildCommunicationIdempotencyKey,
  upsertCommunicationEvent,
} from "@/lib/communication-events";
import {
  dispatchCustomerNotificationJobSelect,
  getDispatchNotificationSchedule,
  type DispatchPersistedJobEvent,
} from "@/lib/dispatch-notification-core";
import { dispatchStatusFromDb } from "@/lib/dispatch";
import {
  buildOwnerBookingNotificationSms,
  buildOwnerNotificationEmail,
  buildOwnerLeadReviewNotificationSms,
  buildOwnerLeadReviewInboxUrl,
  resolveOwnerLeadReviewChannels,
  type OwnerLeadReviewReason,
  resolveOwnerAlertChannels,
  resolveOwnerBookingType,
  selectOrgDispatchNotificationCandidate,
  type OwnerBookingNotificationKind,
  type OwnerAlertChannels,
} from "@/lib/org-owner-notification-core";
import { isEmailDeliveryConfigured, sendEmail } from "@/lib/mailer";
import { prisma } from "@/lib/prisma";
import { sendOutboundSms } from "@/lib/sms";
import { ensureAutomatedSmsCompliance } from "@/lib/sms-compliance";
import { getConfiguredBaseUrl } from "@/lib/urls";
import { resolveTwilioVoiceForwardingNumber } from "@/lib/twilio-org";

const OWNER_NOTIFICATION_GRACE_MINUTES = 5;
const DEFAULT_REMINDER_MINUTES_BEFORE = 120;
const OWNER_BOOKING_EVENT_TYPES: EventType[] = ["JOB", "ESTIMATE"];

type OwnerNotificationContext = {
  orgId: string;
  orgName: string;
  timeZone: string;
  reminderMinutesBefore: number;
  alertChannels: OwnerAlertChannels;
  explicitSmsNumber: string | null;
};

type OwnerBookingNotificationSendInput = {
  orgId: string;
  actorUserId?: string | null;
  orgName: string;
  alertChannels: OwnerAlertChannels;
  summary: string;
  body: string;
  idempotencyKey: string;
  metadata: Record<string, unknown>;
  occurredAt?: Date;
  emailIdempotencyKey?: string;
  requireProviderSmsReceipt?: boolean;
};

type OwnerReminderProcessingResult = {
  organizationsScanned: number;
  eventsProcessed: number;
  sent: number;
  failures: number;
  duplicates: number;
  skippedNoRecipient: number;
};

type OwnerReminderProcessOptions = {
  now?: Date;
  maxOrganizations?: number;
  maxEventsPerOrg?: number;
  graceMinutes?: number;
};

function cleanText(value: string | null | undefined): string | null {
  const trimmed = (value || "").trim();
  return trimmed || null;
}

function labelBookingTypeTitle(value: "job" | "estimate"): string {
  return value === "estimate" ? "Estimate" : "Job";
}

function buildOwnerBookingNotificationSummary(input: {
  bookingType: "job" | "estimate";
  kind: OwnerBookingNotificationKind;
}): string {
  if (input.kind === "reminder") {
    return `Owner alert: ${labelBookingTypeTitle(input.bookingType)} reminder`;
  }

  if (input.kind === "rescheduled") {
    return `Owner alert: ${labelBookingTypeTitle(input.bookingType)} rescheduled`;
  }

  return `Owner alert: ${labelBookingTypeTitle(input.bookingType)} scheduled`;
}

async function resolveOwnerNotificationContext(
  orgId: string,
): Promise<OwnerNotificationContext | null> {
  const organization = await prisma.organization.findUnique({
    where: { id: orgId },
    select: {
      id: true,
      name: true,
      email: true,
      dashboardConfig: {
        select: {
          calendarTimezone: true,
          jobReminderMinutesBefore: true,
        },
      },
      messagingSettings: {
        select: {
          ownerEmailAlertsEnabled: true,
          ownerSmsAlertsEnabled: true,
          ownerAlertEmail: true,
          ownerAlertPhoneE164: true,
        },
      },
      twilioConfig: {
        select: {
          voiceForwardingNumber: true,
        },
      },
    },
  });

  if (!organization) {
    return null;
  }

  const recipientNumberE164 = await resolveTwilioVoiceForwardingNumber({
    organizationId: orgId,
    configuredNumber: organization.twilioConfig?.voiceForwardingNumber || null,
  });
  const alertChannels = resolveOwnerAlertChannels({
    ownerEmailAlertsEnabled:
      organization.messagingSettings?.ownerEmailAlertsEnabled,
    ownerSmsAlertsEnabled: organization.messagingSettings?.ownerSmsAlertsEnabled,
    ownerAlertEmail: organization.messagingSettings?.ownerAlertEmail,
    ownerAlertPhoneE164: organization.messagingSettings?.ownerAlertPhoneE164,
    organizationEmail: organization.email,
    fallbackSmsNumberE164: recipientNumberE164,
  });

  return {
    orgId,
    orgName: organization.name,
    timeZone: ensureTimeZone(
      organization.dashboardConfig?.calendarTimezone ||
        DEFAULT_CALENDAR_TIMEZONE,
    ),
    reminderMinutesBefore:
      organization.dashboardConfig?.jobReminderMinutesBefore ||
      DEFAULT_REMINDER_MINUTES_BEFORE,
    alertChannels,
    explicitSmsNumber: organization.messagingSettings?.ownerAlertPhoneE164 || null,
  };
}

async function sendOwnerNotification(
  input: OwnerBookingNotificationSendInput,
) {
  const occurredAt = input.occurredAt || new Date();
  const existing = await prisma.communicationEvent.findUnique({
    where: {
      orgId_idempotencyKey: {
        orgId: input.orgId,
        idempotencyKey: input.idempotencyKey,
      },
    },
    select: {
      id: true,
    },
  });

  if (existing) {
    return "duplicate" as const;
  }

  const body = ensureAutomatedSmsCompliance({
    body: input.body,
    locale: "EN",
    messageType: "SYSTEM_NUDGE",
  });
  const sentChannels: string[] = [];
  const failedChannels: string[] = [];
  let smsProviderMessageSid: string | null = null;
  let smsProviderStatus: string | null = null;
  let smsFromNumberE164: string | null = null;

  if (input.alertChannels.emailTo) {
    if (isEmailDeliveryConfigured()) {
      try {
        const email = buildOwnerNotificationEmail({
          orgName: input.orgName,
          summary: input.summary,
          body: input.body,
        });
        await sendEmail({
          to: input.alertChannels.emailTo,
          subject: email.subject,
          text: email.text,
          idempotencyKey: input.emailIdempotencyKey,
        });
        sentChannels.push("email");
      } catch (error) {
        failedChannels.push("email");
        console.error("[owner-alert] email send failed", {
          orgId: input.orgId,
          error: error instanceof Error ? error.message : "unknown",
        });
      }
    } else {
      failedChannels.push("email");
    }
  }

  if (input.alertChannels.smsTo) {
    const dispatched = await sendOutboundSms({
      orgId: input.orgId,
      toNumberE164: input.alertChannels.smsTo,
      body,
      compliance: {
        audience: "INTERNAL_ORG",
        useCase: "INTERNAL_ALERT",
      },
    });
    smsProviderMessageSid = dispatched.providerMessageSid;
    smsProviderStatus = dispatched.status;
    smsFromNumberE164 = dispatched.resolvedFromNumberE164;
    if (dispatched.suppressed || dispatched.status === "FAILED" || (input.requireProviderSmsReceipt && !dispatched.providerMessageSid)) {
      failedChannels.push("sms");
    } else {
      sentChannels.push("sms");
    }
  }

  if (sentChannels.length === 0) {
    return "failed" as const;
  }

  await prisma.$transaction(async (tx) => {
    await upsertCommunicationEvent(tx, {
      orgId: input.orgId,
      actorUserId: input.actorUserId || null,
      type: "OUTBOUND_SMS_SENT",
      channel: sentChannels.includes("sms") ? "SMS" : "SYSTEM",
      occurredAt,
      summary: input.summary,
      metadataJson: {
        ...input.metadata,
        ownerNotification: true,
        ownerAlertChannelsSent: sentChannels,
        ownerAlertChannelsFailed: failedChannels,
        emailTo: input.alertChannels.emailTo,
        toNumberE164: input.alertChannels.smsTo,
        fromNumberE164: smsFromNumberE164,
        body,
      },
      provider: sentChannels.includes("sms") ? "TWILIO" : "RESEND",
      providerMessageSid: smsProviderMessageSid,
      providerStatus: smsProviderStatus,
      idempotencyKey: input.idempotencyKey,
    });
  });

  return "sent" as const;
}

type DispatchNotificationSource = {
  orgId: string;
  jobId: string;
  actorUserId: string | null;
  events: DispatchPersistedJobEvent[];
};

// Read the schedule from the writer's snapshot. No customer lookup, provider
// configuration or outbound send belongs in the job transaction.
export async function scheduleOrgDispatchPush(tx: Prisma.TransactionClient, input: DispatchNotificationSource) {
  if (!input.events.length) return;
  const job = await tx.job.findFirst({
    where: { id: input.jobId, orgId: input.orgId },
    select: {
      dispatchStatus: true,
      calendarEvents: dispatchCustomerNotificationJobSelect.calendarEvents,
      org: { select: { dashboardConfig: dispatchCustomerNotificationJobSelect.org.select.dashboardConfig } },
    },
  });
  if (!job) return;
  const candidate = selectOrgDispatchNotificationCandidate({
    events: input.events, status: dispatchStatusFromDb(job.dispatchStatus),
  });
  if (!candidate) return;
  const schedule = getDispatchNotificationSchedule(job);
  if (!schedule.scheduledDate || !schedule.scheduledStartTime) return;
  await scheduleWorkspacePush({
    orgId: input.orgId,
    kind: "booking",
    eventId: schedule.appointmentId
      ? `dispatch:${candidate.sourceEventId}:event:${schedule.appointmentId}`
      : `dispatch:${candidate.sourceEventId}`,
    actorUserId: input.actorUserId,
  }, tx);
}

export async function maybeSendOrgDispatchNotifications(input: DispatchNotificationSource) {
  if (input.events.length === 0) {
    return;
  }

  const [context, job] = await Promise.all([
    resolveOwnerNotificationContext(input.orgId),
    prisma.job.findFirst({
      where: {
        id: input.jobId,
        orgId: input.orgId,
      },
      select: dispatchCustomerNotificationJobSelect,
    }),
  ]);

  if (!job) {
    return;
  }

  const status = dispatchStatusFromDb(job.dispatchStatus);
  const candidate = selectOrgDispatchNotificationCandidate({
    events: input.events,
    status,
  });

  if (!candidate) {
    return;
  }

  const schedule = getDispatchNotificationSchedule(job);
  if (!schedule.scheduledDate || !schedule.scheduledStartTime) {
    return;
  }

  if (!context?.alertChannels.hasAnyChannel) return;

  const startAt = toUtcFromLocalDateTime({
    date: schedule.scheduledDate,
    time: schedule.scheduledStartTime,
    timeZone: context.timeZone,
  });
  const endAt = schedule.scheduledEndTime
    ? toUtcFromLocalDateTime({
        date: schedule.scheduledDate,
        time: schedule.scheduledEndTime,
        timeZone: context.timeZone,
      })
    : null;

  const body = buildOwnerBookingNotificationSms({
    orgName: context.orgName,
    bookingType: "job",
    kind: candidate.kind,
    customerName: job.customerName,
    serviceLabel: job.serviceType,
    addressLine: job.address,
    startAt,
    endAt,
    timeZone: context.timeZone,
  });

  await sendOwnerNotification({
    orgId: input.orgId,
    actorUserId: input.actorUserId,
    orgName: context.orgName,
    alertChannels: context.alertChannels,
    summary: buildOwnerBookingNotificationSummary({
      bookingType: "job",
      kind: candidate.kind,
    }),
    body,
    idempotencyKey: buildCommunicationIdempotencyKey(
      "owner-dispatch-booking-sms",
      input.orgId,
      input.jobId,
      candidate.sourceEventId,
      candidate.kind,
      context.alertChannels.emailTo || "no-email",
      context.alertChannels.smsTo || "no-sms",
    ),
    metadata: {
      ownerNotificationKind: candidate.kind,
      bookingType: "job",
      dispatchJobId: input.jobId,
      dispatchSourceEventId: candidate.sourceEventId,
      customerName: cleanText(job.customerName),
      serviceLabel: cleanText(job.serviceType),
      addressLine: cleanText(job.address),
      scheduledDate: schedule.scheduledDate,
      scheduledStartTime: schedule.scheduledStartTime,
      scheduledEndTime: schedule.scheduledEndTime,
      timeZone: context.timeZone,
      source: "dispatch",
    },
  });
}

export async function maybeSendOwnerLeadReviewNotification(input: {
  orgId: string;
  leadId: string;
  reason: OwnerLeadReviewReason;
  inboundMessageSid?: string | null;
  conversationStateId?: string | null;
  occurredAt?: Date;
}) {
  const [context, lead] = await Promise.all([
    resolveOwnerNotificationContext(input.orgId),
    prisma.lead.findFirst({
      where: { id: input.leadId, orgId: input.orgId },
      select: {
        id: true,
        messages: {
          where: {
            direction: "INBOUND",
            ...(input.inboundMessageSid ? { providerMessageSid: input.inboundMessageSid } : {}),
          },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: 1,
          select: { id: true, createdAt: true },
        },
      },
    }),
  ]);

  if (!context || !lead?.messages[0]) return "skipped" as const;
  const alertChannels = resolveOwnerLeadReviewChannels({
    configured: context.alertChannels,
    explicitSmsNumber: context.explicitSmsNumber,
    reason: input.reason,
  });
  if (!alertChannels.hasAnyChannel) return "skipped" as const;

  const inbound = lead.messages[0];
  const inboxUrl = buildOwnerLeadReviewInboxUrl({
    baseUrl: getConfiguredBaseUrl(),
    orgId: input.orgId,
    leadId: lead.id,
  });
  const body = buildOwnerLeadReviewNotificationSms({
    orgName: context.orgName,
    reason: input.reason,
    inboxUrl,
  });
  // Handoff and waiting-for-reply checks can see the same inbound. Alert only once.
  const idempotencyKey = buildCommunicationIdempotencyKey(
    "owner-lead-review-sms",
    input.orgId,
    lead.id,
    inbound.id,
  );
  return sendOwnerNotification({
    orgId: input.orgId,
    orgName: context.orgName,
    alertChannels,
    summary: "Owner alert: Inbox reply needed",
    body,
    occurredAt: input.occurredAt || inbound.createdAt,
    idempotencyKey,
    emailIdempotencyKey: idempotencyKey,
    requireProviderSmsReceipt: true,
    metadata: {
      ownerNotificationKind: "lead_review",
      reason: input.reason,
      leadId: lead.id,
      conversationStateId: input.conversationStateId || null,
      latestInboundAt: inbound.createdAt.toISOString(),
      source: "sms_automation",
    },
  });
}

export async function processDueOrgOwnerBookingReminders(
  options: OwnerReminderProcessOptions = {},
): Promise<OwnerReminderProcessingResult> {
  const now = options.now || new Date();
  const maxOrganizations = Math.max(1, options.maxOrganizations || 200);
  const maxEventsPerOrg = Math.max(1, options.maxEventsPerOrg || 50);
  const graceMinutes = Math.max(
    1,
    options.graceMinutes || OWNER_NOTIFICATION_GRACE_MINUTES,
  );

  const organizations = await prisma.organization.findMany({
    select: {
      id: true,
    },
    orderBy: {
      createdAt: "asc",
    },
    take: maxOrganizations,
  });

  let eventsProcessed = 0;
  let sent = 0;
  let failures = 0;
  let duplicates = 0;
  let skippedNoRecipient = 0;

  for (const organization of organizations) {
    const context = await resolveOwnerNotificationContext(organization.id);
    if (!context?.alertChannels.hasAnyChannel) {
      skippedNoRecipient += 1;
      continue;
    }

    const windowStart = addMinutes(
      now,
      context.reminderMinutesBefore - graceMinutes,
    );
    const windowEnd = addMinutes(
      now,
      context.reminderMinutesBefore + graceMinutes,
    );
    const events = await prisma.event.findMany({
      where: {
        orgId: organization.id,
        type: {
          in: OWNER_BOOKING_EVENT_TYPES,
        },
        status: {
          in: activeBookingEventStatuses,
        },
        startAt: {
          gte: windowStart,
          lt: windowEnd,
        },
      },
      select: {
        id: true,
        type: true,
        title: true,
        customerName: true,
        addressLine: true,
        startAt: true,
        endAt: true,
      },
      orderBy: [{ startAt: "asc" }, { createdAt: "asc" }],
      take: maxEventsPerOrg,
    });

    for (const event of events) {
      eventsProcessed += 1;
      const bookingType = resolveOwnerBookingType(event.type);
      const body = buildOwnerBookingNotificationSms({
        orgName: context.orgName,
        bookingType,
        kind: "reminder",
        customerName: event.customerName,
        title: event.title,
        addressLine: event.addressLine,
        startAt: event.startAt,
        endAt: event.endAt,
        timeZone: context.timeZone,
        reminderMinutesBefore: context.reminderMinutesBefore,
      });

      const result = await sendOwnerNotification({
        orgId: organization.id,
        orgName: context.orgName,
        alertChannels: context.alertChannels,
        summary: buildOwnerBookingNotificationSummary({
          bookingType,
          kind: "reminder",
        }),
        body,
        occurredAt: now,
        idempotencyKey: buildCommunicationIdempotencyKey(
          "owner-booking-reminder-sms",
          organization.id,
          event.id,
          event.startAt.toISOString(),
          context.reminderMinutesBefore,
          context.alertChannels.emailTo || "no-email",
          context.alertChannels.smsTo || "no-sms",
        ),
        metadata: {
          ownerNotificationKind: "reminder",
          bookingType,
          calendarEventId: event.id,
          calendarEventType: event.type,
          title: cleanText(event.title),
          customerName: cleanText(event.customerName),
          addressLine: cleanText(event.addressLine),
          scheduledStartAt: event.startAt.toISOString(),
          scheduledEndAt: event.endAt?.toISOString() || null,
          reminderMinutesBefore: context.reminderMinutesBefore,
          timeZone: context.timeZone,
          source: "calendar_reminder",
        },
      });

      if (result === "sent") {
        sent += 1;
      } else if (result === "duplicate") {
        duplicates += 1;
      } else {
        failures += 1;
      }
    }
  }

  return {
    organizationsScanned: organizations.length,
    eventsProcessed,
    sent,
    failures,
    duplicates,
    skippedNoRecipient,
  };
}
