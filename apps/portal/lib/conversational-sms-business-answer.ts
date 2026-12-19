import type { ConversationalSmsLlmDecision } from "./conversational-sms-llm-contract";

type BusinessProfile = {
  smsAgentPlaybook: { publicServicesAnswer?: string; publicServiceAreaAnswer?: string; publicHoursAnswer?: string };
};

/** Send only configured business facts, never model-generated factual claims. */
export function resolveBusinessQuestion(
  decision: ConversationalSmsLlmDecision | null,
  organization: BusinessProfile,
): { kind: "intake" } | { kind: "handoff" } | { kind: "answer"; body: string } {
  const topic = decision?.businessQuestion;
  if (!topic) return { kind: "intake" };
  if (decision.shouldHandoff || decision.confidence < 0.85) return { kind: "handoff" };
  const source = topic === "SERVICES"
    ? organization.smsAgentPlaybook.publicServicesAnswer
    : topic === "SERVICE_AREA"
      ? organization.smsAgentPlaybook.publicServiceAreaAnswer
      : topic === "HOURS"
        ? organization.smsAgentPlaybook.publicHoursAnswer
        : null;
  const body = source?.replace(/\s+/g, " ").trim();
  // Never truncate a qualification or turn an internal scheduling rule into availability.
  if (!body || body.length > 600) return { kind: "handoff" };
  return { kind: "answer", body };
}
