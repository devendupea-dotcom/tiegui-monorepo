export const ESTIMATE_FOLLOW_UP_DELAY_MS = 48 * 60 * 60 * 1000;
export const OPEN_QUOTE_STATUSES = ["SENT", "VIEWED"] as const;
export const NO_FOLLOW_UP_LEAD_STATUSES = ["DNC", "NOT_INTERESTED"] as const;

export function getOpenQuoteFollowUpDueAt(input: {
  status: string;
  archivedAt: Date | null;
  leadStatus?: string | null;
  leadFollowUpAt?: Date | null;
  sentAt: Date | null;
}): Date | null {
  if (
    input.archivedAt ||
    !OPEN_QUOTE_STATUSES.some((status) => status === input.status) ||
    NO_FOLLOW_UP_LEAD_STATUSES.some((status) => status === input.leadStatus)
  ) return null;

  return input.leadFollowUpAt || (
    input.sentAt ? new Date(input.sentAt.getTime() + ESTIMATE_FOLLOW_UP_DELAY_MS) : null
  );
}
