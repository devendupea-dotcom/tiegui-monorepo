export const ESTIMATE_FOLLOW_UP_DELAY_MS = 48 * 60 * 60 * 1000;
export const OPEN_QUOTE_STATUSES = ["SENT", "VIEWED"] as const;
export const NO_FOLLOW_UP_LEAD_STATUSES = ["DNC", "NOT_INTERESTED"] as const;

// Only a new send cycle starts another reminder. Resharing an open estimate
// preserves its original date and any decision the user already made.
export function estimateSendFields(previous: { status: string; sentAt: Date | null }, now: Date) {
  if (OPEN_QUOTE_STATUSES.some(status => status === previous.status)) {
    return { sentAt: previous.sentAt ?? now };
  }
  return { sentAt: now, followUpSnoozedUntil: null, followUpCompletedAt: null };
}

export function getOpenQuoteFollowUpDueAt(input: {
  status: string;
  archivedAt: Date | null;
  leadStatus?: string | null;
  leadFollowUpAt?: Date | null;
  followUpSnoozedUntil?: Date | null;
  followUpCompletedAt?: Date | null;
  sentAt: Date | null;
}): Date | null {
  if (
    input.archivedAt || input.followUpCompletedAt ||
    !OPEN_QUOTE_STATUSES.some((status) => status === input.status) ||
    NO_FOLLOW_UP_LEAD_STATUSES.some((status) => status === input.leadStatus)
  ) return null;

  return input.followUpSnoozedUntil || input.leadFollowUpAt || (
    input.sentAt ? new Date(input.sentAt.getTime() + ESTIMATE_FOLLOW_UP_DELAY_MS) : null
  );
}
