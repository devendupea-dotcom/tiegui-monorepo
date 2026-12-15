import { normalizeEnvValue } from "./env";

export const teamMessageLimit = 2000;
export const teamMessagePageSize = 20;

export function isEndeavorTeamConversationEnabled(orgId: string) {
  return orgId === normalizeEnvValue(process.env.ENDEAVOR_ORG_ID) &&
    normalizeEnvValue(process.env.ENDEAVOR_TEAM_CONVERSATION_ENABLED) === "1";
}

export function unseenTeamMessages(staffId: string) {
  return { authorId: { not: staffId }, receipts: { none: { staffId } } };
}

export function parseTeamMessage(form: FormData) {
  const body = form.get("message");
  const replyToId = form.get("replyToId");
  const requestId = form.get("requestId");
  if (typeof body !== "string" || !body.trim() || body.trim().length > teamMessageLimit ||
      typeof requestId !== "string" || !/^[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i.test(requestId) ||
      (replyToId !== null && (typeof replyToId !== "string" || !replyToId || replyToId.length > 100))) return null;
  return { body: body.trim(), replyToId, requestId };
}
