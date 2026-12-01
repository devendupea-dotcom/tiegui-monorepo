export type LeadQueueSpamInput = {
  status?: string | null;
  invoiceStatus?: string | null;
  hasBooking?: boolean;
  hasInvoice?: boolean;
  hasEstimate?: boolean;
  hasNotes?: boolean;
  potentialSpamSignals?: readonly string[] | null;
  latestInboundBody?: string | null;
};

const contentSignals = [
  /\b(?:business|working capital|pre[- ]?approved|unsecured)\b.{0,80}\b(?:funding|loan|line of credit)\b/i,
  /\b(?:funding|working capital)\b.{0,80}\b(?:offer|eligible|qualify|approval|\$[\d,.]+)\b/i,
  /\b(?:funding|working capital)\b.{0,80}\$[\d,.]+/i,
  /\b(?:promo code|limited.time offer|unsubscribe from our offers|promotional offer)\b/i,
  /\b(?:vote for|political campaign|campaign committee|paid for by|ballot measure)\b/i,
  /\b(?:hoa|homeowners association)\b.{0,80}\b(?:violation|restriction|compliance)\b/i,
  /^(?:sorry[,!. ]+)?(?:you (?:have|got) the )?wrong number[.! ]*$/i,
];

export function shouldRouteLeadToPipelineSpamReview(input: LeadQueueSpamInput): boolean {
  if (
    input.status === "BOOKED" || input.hasBooking || input.hasInvoice ||
    input.invoiceStatus === "SENT" || input.hasEstimate || input.hasNotes
  ) {
    return false;
  }

  if (input.potentialSpamSignals?.some((signal) =>
    signal === "blocked_caller" || signal === "high_risk_inbound_call",
  )) {
    return true;
  }

  const message = input.latestInboundBody?.slice(0, 4000).trim().replace(/\s+/g, " ");
  return Boolean(message && contentSignals.some((pattern) => pattern.test(message)));
}

// The Inbox and messaging-health views still use delivery failures as review signals.
export function shouldRouteLeadToSpamReview(input: {
  potentialSpam?: boolean | null;
  potentialSpamSignals?: readonly unknown[] | null;
  failedOutboundCount?: number | null;
}): boolean {
  return Boolean(input.potentialSpam || input.potentialSpamSignals?.length ||
    (input.failedOutboundCount || 0) > 0);
}
