export const WORKDAY_VISIT_LEAD_MINUTES = 45;

export function selectWorkdayFocus(input: {
  nowMs: number;
  nextVisitStartMs?: number;
  hasLead: boolean;
  hasOverdueInvoice: boolean;
}): "visit" | "lead" | "invoice" | "plan" {
  const start = input.nextVisitStartMs;
  const hasVisit = typeof start === "number" && Number.isFinite(start);
  if (hasVisit && start - input.nowMs <= WORKDAY_VISIT_LEAD_MINUTES * 60_000) return "visit";
  if (input.hasLead) return "lead";
  if (hasVisit) return "visit";
  if (input.hasOverdueInvoice) return "invoice";
  return "plan";
}
