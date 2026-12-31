import { normalizeSmsAgentPlaybook } from "./conversational-sms-agent-playbook";
import { messagingPausedForReview } from "./messaging-pause";
import type { replyEligibility } from "./meta-reply-policy";

function approvedSocialAnswer(
  profile: ReturnType<typeof normalizeSmsAgentPlaybook>,
  inbound: string,
) {
  const question = inbound.toLowerCase().trim().replace(/[?¿.]/gu, "");
  const source = /^(?:what are your hours|when are you open|cuál es su horario)$/u.test(question)
    ? profile.publicHoursAnswer
    : /^(?:what areas do you serve|where do you work|qué áreas cubren)$/u.test(question)
      ? profile.publicServiceAreaAnswer
      : /^(?:what services do you offer|what do you do|qué servicios ofrecen)$/u.test(question)
        ? profile.publicServicesAnswer
        : "";
  const answer = source?.replace(/\s+/g, " ").trim();
  return answer && answer.length <= 600 ? answer : "";
}

// Private review guidance only. Reading a social message never enters the SMS
// decision pipeline or passes a sender identifier to a customer lookup.
export function metaConversationGuide(
  org: {
    id: string;
    name: string;
    legalName: string | null;
    package: string;
    messagingSettings: { aiIntakeProfile: unknown } | null;
  },
  latest?: { kind: string; echo: boolean; body: string },
  replyMode?: Awaited<ReturnType<typeof replyEligibility>>["mode"],
) {
  const held = messagingPausedForReview(org);
  // The store supplies only a server-verified channel decision. Clearing the
  // manual reply warning does not lift the hold on generated suggestions.
  const paused = held && (!replyMode || ["paused", "disabled", "practice"].includes(replyMode));
  const profile = normalizeSmsAgentPlaybook(org.messagingSettings?.aiIntakeProfile);
  const inbound = latest?.kind === "TEXT" && !latest.echo;
  const approvedAnswer =
    !held && inbound && (org.package === "MANAGED" || org.package === "MESSAGING_ENABLED")
      ? approvedSocialAnswer(profile, latest.body)
      : "";
  return {
    paused,
    checklist: inbound ? profile.requiredDetails : "",
    approvedAnswer,
  };
}
