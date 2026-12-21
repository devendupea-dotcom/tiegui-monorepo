import { prisma } from "@/lib/prisma";
import { loadInboxFollowUps } from "@/lib/inbox-follow-up-store";
import { needsInboxAttention, type FollowUpStatus } from "@/lib/inbox-follow-up";
import { activeBookingEventStatuses, bookingEventTypes } from "@/lib/booking-read-model";
import { workerLeadScope } from "@/lib/job-worker-scope";
import { endeavorInboxDemoWhere } from "@/lib/endeavor-demo";

type AttentionRow = {
  id: string;
  status: FollowUpStatus;
  at: string;
  reminderAt: string | null;
};

function priority(row: AttentionRow) {
  if (row.reminderAt) return 0;
  if (row.status === "needs_callback") return 1;
  if (row.status === "waiting_reply") return 2;
  return 3;
}

/** Count the entire queue, keeping only a small preview in memory. */
export async function loadTodayAttention(orgId: string, now = new Date(), limit = 5, workerId?: string) {
  let cursor: string | undefined;
  let count = 0;
  const counts = { calls: 0, replies: 0, reminders: 0 };
  let preview: AttentionRow[] = [];
  for (;;) {
    const batch = await prisma.lead.findMany({
      where: {
        orgId, deletedAt: null, status: { notIn: ["DNC", "NOT_INTERESTED"] },
        AND: [
          ...(workerId ? [workerLeadScope(orgId, workerId)] : []),
          endeavorInboxDemoWhere(orgId, false),
        ],
        OR: [
          { messages: { some: { orgId, direction: "INBOUND" } } },
          { calls: { some: { orgId, direction: "INBOUND" } } },
          { nextFollowUpAt: { lt: now } },
          { manualFollowUpAt: { lte: now } },
        ],
      },
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      orderBy: { id: "asc" }, take: 200,
      select: {
        id: true, status: true, conversationHandledThroughAt: true, nextFollowUpAt: true, manualFollowUpAt: true,
        events: {
          where: { orgId, status: { in: activeBookingEventStatuses }, type: { in: bookingEventTypes } },
          select: { id: true }, take: 1,
        },
      },
    });
    if (!batch.length) break;
    const states = await loadInboxFollowUps(orgId, batch);
    for (const lead of batch) {
      const followUp = states.get(lead.id);
      const booked = lead.status === "BOOKED" || lead.events.length > 0;
      const manualFollowUpAt = booked ? null : lead.manualFollowUpAt;
      const nextFollowUpAt = booked ? null : lead.nextFollowUpAt;
      if (!followUp || !needsInboxAttention({ followUp, nextFollowUpAt, manualFollowUpAt, leadStatus: lead.status }, now)) continue;
      const reminderAt = manualFollowUpAt && manualFollowUpAt <= now ? manualFollowUpAt.toISOString() : null;
      if (reminderAt) counts.reminders++;
      else if (followUp.status === "needs_callback") counts.calls++;
      else if (followUp.status === "waiting_reply") counts.replies++;
      else counts.reminders++;
      count++;
      preview.push({ id: lead.id, status: followUp.status, reminderAt,
        at: reminderAt || followUp.throughAt || nextFollowUpAt?.toISOString() || "" });
    }
    preview.sort((a, b) => priority(a) - priority(b) ||
      (a.reminderAt ? a.at.localeCompare(b.at) : b.at.localeCompare(a.at)) || a.id.localeCompare(b.id));
    preview = preview.slice(0, limit);
    if (batch.length < 200) break;
    const lastLead = batch[batch.length - 1];
    if (!lastLead) break;
    cursor = lastLead.id;
  }
  return { count, counts, preview };
}
