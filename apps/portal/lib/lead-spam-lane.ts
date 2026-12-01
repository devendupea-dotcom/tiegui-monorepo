const unsolicitedOffers = [
  /\b(?:pre[- ]?approved|you qualify|interested in|we (?:offer|provide)|get approved)\b.{0,65}\b(?:business funding|working capital|business loan|line of credit)\b/i,
  /\b(?:limited[- ]time offer|exclusive promo)\b.{0,90}\b(?:shop now|claim|click|promo code)\b/i,
  /\b\d+% off\b.{0,75}\b(?:promo code|shop now|use code)\b/i,
  /\b(?:vote for|vote to elect|donate to (?:our|the) campaign|paid for by the committee)\b/i,
  /^(?:sorry[,! ]+)?(?:you(?:'ve| have) (?:got |reached )?(?:the )?)?wrong number[.!\s]*$/i,
  /\b(?:hoa|homeowners association)\b.{0,60}\b(?:violation notice|annual meeting notice)\b/i,
];

export function shouldReviewPipelineLead(input: {
  explicitlyBlocked: boolean;
  status: string;
  invoiceSent: boolean;
  hasEstimate: boolean;
  hasNotes: boolean;
  signals: readonly string[];
  intakeText: readonly string[];
}): boolean {
  if (input.explicitlyBlocked) return true;
  if (input.status === "BOOKED" || input.invoiceSent || input.hasEstimate || input.hasNotes) return false;
  return input.signals.some(signal => signal === "blocked_caller" || signal === "high_risk_inbound_call") ||
    input.intakeText.some(text => unsolicitedOffers.some(rule => rule.test(text.trim())));
}

// Inbox risk triage and delivery-health reporting also surface failed messages.
export function shouldRouteLeadToSpamReview(input: {
  potentialSpam?: boolean | null;
  potentialSpamSignals?: readonly unknown[] | null;
  failedOutboundCount?: number | null;
}): boolean {
  if (input.potentialSpam) {
    return true;
  }

  if ((input.potentialSpamSignals?.length || 0) > 0) {
    return true;
  }

  return (input.failedOutboundCount || 0) > 0;
}
