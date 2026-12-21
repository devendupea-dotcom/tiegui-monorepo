export type FollowUpStatus = "needs_callback" | "waiting_reply" | "replied" | "handled" | "no_action";
type Activity = { at: Date; kind: "text" | "missed_call" | "answered_call" };
export function deriveInboxFollowUp(input: {
  inbound: Activity | null;
  lastManualReplyAt: Date | null;
  handledThroughAt: Date | null;
}): { status: FollowUpStatus; throughAt: string | null } {
  const { inbound, lastManualReplyAt, handledThroughAt } = input;
  if (!inbound) return { status: "no_action", throughAt: null };
  const throughAt = inbound.at.toISOString();
  if (handledThroughAt && handledThroughAt >= inbound.at) return { status: "handled", throughAt };
  if (lastManualReplyAt && lastManualReplyAt > inbound.at) return { status: "replied", throughAt };
  return { status: inbound.kind === "missed_call" ? "needs_callback" : inbound.kind === "text" ? "waiting_reply" : "no_action", throughAt };
}

export function needsInboxAttention(input: {
  followUp: { status: FollowUpStatus };
  nextFollowUpAt?: string | Date | null;
  manualFollowUpAt?: string | Date | null;
  leadStatus?: string;
}, now = new Date()): boolean {
  if (["DNC", "NOT_INTERESTED"].includes(input.leadStatus || "")) return false;
  // Only an explicit staff reminder survives a handled or answered thread.
  // A reply does not complete a separate promise to call the customer later.
  const booked = input.leadStatus === "BOOKED";
  if (!booked && input.manualFollowUpAt && new Date(input.manualFollowUpAt) <= now) return true;
  const status = input.followUp.status;
  if (status === "handled" || status === "replied") return false;
  return status === "needs_callback" || status === "waiting_reply" ||
    Boolean(!booked && !input.manualFollowUpAt && input.nextFollowUpAt && new Date(input.nextFollowUpAt) < now);
}
