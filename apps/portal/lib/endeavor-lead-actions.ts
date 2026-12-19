import type { ContractorWorkflowStage } from "./contractor-workflow";

export function endeavorLeadCallHref(phone: string | null | undefined) {
  return phone && /^\+[1-9]\d{6,14}$/.test(phone) ? `tel:${phone}` : null;
}

export function endeavorLeadNextAction(
  stage: ContractorWorkflowStage,
  links: { messages: string; project: string | null },
) {
  if (stage === "reply_needed" || stage === "follow_up_overdue" || !links.project) {
    return { kind: "messages", href: links.messages } as const;
  }
  return { kind: "project", href: links.project } as const;
}
