import { prisma } from "@/lib/prisma";
import { deriveInboxFollowUp } from "@/lib/inbox-follow-up";
export async function loadInboxFollowUps(orgId: string, leads: { id: string; conversationHandledThroughAt: Date | null }[]) {
  const leadId = { in: leads.map(lead => lead.id) };
  const [texts, calls, replies] = await Promise.all([
    prisma.message.findMany({ where: { orgId, leadId, direction: "INBOUND" }, distinct: ["leadId"], orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { leadId: true, createdAt: true } }),
    prisma.call.findMany({ where: { orgId, leadId, direction: "INBOUND" }, distinct: ["leadId"], orderBy: [{ startedAt: "desc" }, { id: "desc" }], select: { leadId: true, startedAt: true, status: true } }),
    prisma.message.findMany({ where: { orgId, leadId, direction: "OUTBOUND", type: "MANUAL", status: { in: ["SENT", "DELIVERED"] } }, distinct: ["leadId"], orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { leadId: true, createdAt: true } }),
  ]);
  const textByLead = new Map(texts.map(row => [row.leadId, row]));
  const callByLead = new Map(calls.map(row => [row.leadId, row]));
  const replyByLead = new Map(replies.map(row => [row.leadId, row]));
  return new Map(leads.map(lead => {
    const text = textByLead.get(lead.id), call = callByLead.get(lead.id);
    const inbound = call && (!text || call.startedAt > text.createdAt)
      ? { at: call.startedAt, kind: ["MISSED", "VOICEMAIL"].includes(call.status) ? "missed_call" as const : "answered_call" as const }
      : text ? { at: text.createdAt, kind: "text" as const } : null;
    return [lead.id, deriveInboxFollowUp({ inbound, lastManualReplyAt: replyByLead.get(lead.id)?.createdAt || null, handledThroughAt: lead.conversationHandledThroughAt })];
  }));
}
