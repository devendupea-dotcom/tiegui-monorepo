import type { EventType } from "@prisma/client";
import type { DispatchStatusValue } from "@/lib/dispatch";
import { formatDateTimeForDisplay } from "@/lib/calendar/dates";
import { normalizeE164 } from "@/lib/phone";
import {
  selectAutomaticDispatchCustomerNotificationCandidate,
  selectLatestDispatchScheduleChangeCandidate,
  type DispatchPersistedJobEvent,
} from "@/lib/dispatch-notification-core";

export type OwnerBookingNotificationKind =
  | "scheduled"
  | "rescheduled"
  | "reminder";

export type OwnerBookingMessageInput = {
  orgName: string;
  bookingType: "job" | "estimate";
  kind: OwnerBookingNotificationKind;
  customerName?: string | null;
  title?: string | null;
  serviceLabel?: string | null;
  addressLine?: string | null;
  startAt: Date;
  endAt?: Date | null;
  timeZone: string;
  reminderMinutesBefore?: number;
};

export type OwnerLeadReviewReason =
  | "Human takeover"
  | "Customer waiting on reply"
  | "Automation promised human review";

export type OwnerLeadReviewMessageInput = {
  orgName: string;
  reason: OwnerLeadReviewReason;
  inboxUrl: string | null;
};

export type OwnerAlertPreferencesInput = {
  ownerEmailAlertsEnabled?: boolean | null;
  ownerSmsAlertsEnabled?: boolean | null;
  ownerAlertEmail?: string | null;
  ownerAlertPhoneE164?: string | null;
  organizationEmail?: string | null;
  fallbackSmsNumberE164?: string | null;
};

export type OwnerAlertChannels = {
  emailTo: string | null;
  smsTo: string | null;
  hasAnyChannel: boolean;
};

export type OwnerNotificationEmailInput = {
  orgName: string;
  summary: string;
  body: string;
};

const DEFAULT_REMINDER_MINUTES_BEFORE = 120;

function cleanText(value: string | null | undefined): string | null {
  const trimmed = (value || "").trim();
  return trimmed || null;
}

function labelBookingType(value: "job" | "estimate"): string {
  return value === "estimate" ? "estimate" : "job";
}

function labelBookingTypeTitle(value: "job" | "estimate"): string {
  return value === "estimate" ? "Estimate" : "Job";
}

function cleanEmail(value: string | null | undefined): string | null {
  const trimmed = cleanText(value)?.toLowerCase() || null;
  if (!trimmed || !trimmed.includes("@") || trimmed.length > 254) {
    return null;
  }
  return trimmed;
}

export function resolveOwnerBookingType(value: EventType): "job" | "estimate" {
  return value === "ESTIMATE" ? "estimate" : "job";
}

export function resolveOwnerAlertChannels(
  input: OwnerAlertPreferencesInput,
): OwnerAlertChannels {
  const emailTo =
    input.ownerEmailAlertsEnabled === false
      ? null
      : cleanEmail(input.ownerAlertEmail) || cleanEmail(input.organizationEmail);
  const smsTo =
    input.ownerSmsAlertsEnabled === true
      ? normalizeE164(input.ownerAlertPhoneE164 || null) ||
        normalizeE164(input.fallbackSmsNumberE164 || null)
      : null;

  return {
    emailTo,
    smsTo,
    hasAnyChannel: Boolean(emailTo || smsTo),
  };
}

export function buildOwnerNotificationEmail(
  input: OwnerNotificationEmailInput,
): { subject: string; text: string } {
  const orgName = cleanText(input.orgName) || "TieGui";
  const summary = cleanText(input.summary) || "TieGui alert";
  const body = cleanText(input.body) || "Open TieGui to review.";

  return {
    subject: `${orgName}: ${summary.replace(/^Owner alert:\s*/i, "")}`,
    text: `${body}\n\nOpen TieGui to review and reply.`,
  };
}

function formatEventDateTimeLabel(input: {
  startAt: Date;
  endAt?: Date | null;
  timeZone: string;
}): string {
  const dateLabel = formatDateTimeForDisplay(
    input.startAt,
    {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    },
    {
      timeZone: input.timeZone,
    },
  );

  if (!input.endAt) {
    return dateLabel;
  }

  const endLabel = formatDateTimeForDisplay(
    input.endAt,
    {
      hour: "numeric",
      minute: "2-digit",
    },
    {
      timeZone: input.timeZone,
    },
  );

  return `${dateLabel} - ${endLabel}`;
}

export function formatOwnerReminderLeadTime(minutes: number): string {
  const normalized = Math.max(1, Math.round(minutes));
  if (normalized < 60) {
    return `${normalized} minute${normalized === 1 ? "" : "s"}`;
  }

  const hours = Math.floor(normalized / 60);
  const remainder = normalized % 60;
  if (remainder === 0) {
    return `about ${hours} hour${hours === 1 ? "" : "s"}`;
  }

  return `about ${hours} hour${hours === 1 ? "" : "s"} ${remainder} minute${remainder === 1 ? "" : "s"}`;
}

function resolvePrimaryLabel(
  input: Pick<
    OwnerBookingMessageInput,
    "customerName" | "title" | "serviceLabel"
  >,
): string {
  return (
    cleanText(input.customerName) ||
    cleanText(input.title) ||
    cleanText(input.serviceLabel) ||
    "the customer"
  );
}

function resolveSecondaryDetail(
  input: Pick<
    OwnerBookingMessageInput,
    "customerName" | "title" | "serviceLabel"
  >,
): string | null {
  const primary = resolvePrimaryLabel(input).toLowerCase();
  const candidates = [cleanText(input.serviceLabel), cleanText(input.title)];
  for (const candidate of candidates) {
    if (!candidate) continue;
    if (candidate.toLowerCase() === primary) continue;
    return candidate;
  }
  return null;
}

export function buildOwnerBookingNotificationSms(
  input: OwnerBookingMessageInput,
): string {
  const orgName = cleanText(input.orgName) || "TieGui";
  const bookingLabel = labelBookingType(input.bookingType);
  const subject = resolvePrimaryLabel(input);
  const detail = resolveSecondaryDetail(input);
  const when = formatEventDateTimeLabel({
    startAt: input.startAt,
    endAt: input.endAt,
    timeZone: input.timeZone,
  });
  const address = cleanText(input.addressLine);

  const detailLine = detail ? ` ${detail}.` : "";
  const addressLine = address ? ` ${address}.` : "";

  if (input.kind === "reminder") {
    const leadTime = formatOwnerReminderLeadTime(
      input.reminderMinutesBefore ?? DEFAULT_REMINDER_MINUTES_BEFORE,
    );
    return `${orgName}: Reminder - ${bookingLabel} for ${subject} starts in ${leadTime} on ${when}.${detailLine}${addressLine}`.trim();
  }

  if (input.kind === "rescheduled") {
    return `${orgName}: ${labelBookingTypeTitle(input.bookingType)} rescheduled for ${subject} to ${when}.${detailLine}${addressLine}`.trim();
  }

  return `${orgName}: New ${bookingLabel} scheduled for ${subject} on ${when}.${detailLine}${addressLine}`.trim();
}

export function buildOwnerLeadReviewInboxUrl(input: {
  baseUrl: string | null;
  orgId: string;
  leadId: string;
}): string | null {
  if (!input.baseUrl) return null;
  try {
    const base = new URL(input.baseUrl);
    if (base.protocol !== "https:" && base.protocol !== "http:") return null;
    if (base.username || base.password) return null;
    const url = new URL("/app/inbox", base);
    url.searchParams.set("orgId", input.orgId);
    url.searchParams.set("leadId", input.leadId);
    return url.toString();
  } catch {
    return null;
  }
}

export function resolveOwnerLeadReviewChannels(input: {
  configured: OwnerAlertChannels;
  explicitSmsNumber?: string | null;
  reason: OwnerLeadReviewReason;
}): OwnerAlertChannels {
  const emailTo = input.configured.emailTo;
  // Lead alerts never assume a call-forwarding number is authorized for texts.
  // When both channels are enabled, only a human handoff merits an extra text.
  const smsTo = input.configured.smsTo
    && input.configured.smsTo === normalizeE164(input.explicitSmsNumber || null)
    && (!emailTo || input.reason === "Human takeover")
    ? input.configured.smsTo
    : null;
  return { emailTo, smsTo, hasAnyChannel: Boolean(emailTo || smsTo) };
}

export function buildOwnerLeadReviewNotificationSms(
  input: OwnerLeadReviewMessageInput,
): string {
  const orgName = cleanText(input.orgName) || "TieGui";
  const note = input.reason === "Human takeover"
    ? "A conversation needs your attention."
    : "A customer is waiting for your reply.";
  return `${orgName}: ${note} ${input.inboxUrl ? `Open conversation: ${input.inboxUrl}` : "Open the TieGui inbox to reply."}`;
}

export function selectOrgDispatchNotificationCandidate(input: {
  events: DispatchPersistedJobEvent[];
  status: DispatchStatusValue;
}): { kind: "scheduled" | "rescheduled"; sourceEventId: string } | null {
  const automatic = selectAutomaticDispatchCustomerNotificationCandidate(input);
  if (
    automatic &&
    (automatic.notificationStatus === "scheduled" ||
      automatic.notificationStatus === "rescheduled")
  ) {
    return {
      kind:
        automatic.notificationStatus === "rescheduled"
          ? "rescheduled"
          : "scheduled",
      sourceEventId: automatic.event.id,
    };
  }

  const scheduleChange = selectLatestDispatchScheduleChangeCandidate({
    status: input.status,
    events: input.events.map((event) => ({
      ...event,
      metadata: event.metadata ?? null,
    })),
  });
  if (scheduleChange) {
    return {
      kind: "rescheduled",
      sourceEventId: scheduleChange.event.id,
    };
  }

  return null;
}
