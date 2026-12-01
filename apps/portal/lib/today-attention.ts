import { prisma } from "@/lib/prisma";
import { loadInboxFollowUps } from "@/lib/inbox-follow-up-store";
import { needsInboxAttention, type FollowUpStatus } from "@/lib/inbox-follow-up";

/** Count the entire queue, keeping only a small preview in memory. */
export async function loadTodayAttention(orgId: string, now = new Date(), limit = 5) {
  let cursor: string | undefined;
  let count = 0;
  let preview: { id: string; status: FollowUpStatus; at: string }[] = [];
  for (;;) {
    const batch = await prisma.lead.findMany({
      where: {
        orgId, status: { notIn: ["DNC", "NOT_INTERESTED"] },
        OR: [
          { messages: { some: { direction: "INBOUND" } } },
          { calls: { some: { direction: "INBOUND" } } },
          { nextFollowUpAt: { lt: now } },
        ],
      },
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      orderBy: { id: "asc" }, take: 200,
      select: { id: true, status: true, conversationHandledThroughAt: true, nextFollowUpAt: true },
    });
    if (!batch.length) break;
    const states = await loadInboxFollowUps(orgId, batch);
    for (const lead of batch) {
      const followUp = states.get(lead.id);
      if (!followUp || !needsInboxAttention({ followUp, nextFollowUpAt: lead.nextFollowUpAt, leadStatus: lead.status }, now)) continue;
      count++;
      preview.push({ id: lead.id, status: followUp.status, at: followUp.throughAt || lead.nextFollowUpAt?.toISOString() || "" });
    }
    preview.sort((a, b) => b.at.localeCompare(a.at) || a.id.localeCompare(b.id));
    preview = preview.slice(0, limit);
    if (batch.length < 200) break;
    const lastLead = batch[batch.length - 1];
    if (!lastLead) break;
    cursor = lastLead.id;
  }
  return { count, preview };
}
