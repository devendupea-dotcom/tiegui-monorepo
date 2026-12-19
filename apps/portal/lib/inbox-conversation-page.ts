import type { Prisma } from "@prisma/client";

export type InboxActivityChannel = "all" | "sms" | "call";
export type InboxPageBoundary = { leadId: string; at: Date };
const MAX_QUERY_LENGTH = 80;

export function normalizeInboxListQuery(value: string | null | undefined): string {
  return (value || "").trim().replace(/\s+/g, " ").slice(0, MAX_QUERY_LENGTH);
}

export function encodeInboxPageBoundary(row: InboxPageBoundary): string {
  return `${row.at.toISOString()}~${row.leadId}`;
}

export function parseInboxPageBoundary(value: string | null): InboxPageBoundary | null {
  if (!value || value.length > 190) return null;
  const [iso, leadId, extra] = value.split("~");
  if (!iso || !leadId || extra !== undefined || !/^[A-Za-z0-9_-]{1,128}$/.test(leadId)) return null;
  const at = new Date(iso);
  if (!Number.isFinite(at.getTime()) || at.toISOString() !== iso) return null;
  return { leadId, at };
}

export function escapeInboxLike(term: string): string {
  return term.replace(/[\\%_]/g, "\\$&");
}

export function inboxIdentityFilter(raw: string | null, orgId: string): Prisma.LeadWhereInput | null {
  const query = normalizeInboxListQuery(raw);
  if (!query) return null;
  const name = { contains: escapeInboxLike(query), mode: "insensitive" as const };
  const digits = /^[+\d(). -]+$/.test(query) ? query.replace(/\D/g, "") : "";
  return {
    OR: [
      { contactName: name },
      { businessName: name },
      { customer: { is: { orgId, OR: [{ name }, { email: name }] } } },
      ...(digits.length >= 3 ? [{ phoneE164: { contains: digits } }] : []),
    ],
  };
}

// Exclude any lead whose newest event (across the enabled channels) is ahead
// of the cursor. Filtering individual event rows first can repeat a lead that
// has both a new and an old event.
export function inboxPageBoundaryFilter(
  orgId: string,
  channel: InboxActivityChannel,
  { leadId, at }: InboxPageBoundary,
): Prisma.LeadWhereInput {
  function activity(compare: "gt" | "gte"): Prisma.LeadWhereInput[] {
    const time = { [compare]: at };
    return [
      ...(channel === "call" ? [] : [{ messages: { none: { orgId, createdAt: time } } }]),
      ...(channel === "sms" ? [] : [{ calls: { none: { orgId, startedAt: time } } }]),
    ];
  }
  return {
    OR: [
      { id: { gt: leadId }, AND: activity("gt") },
      { id: { lte: leadId }, AND: activity("gte") },
    ],
  };
}

export function rankInboxActivity(
  rows: Iterable<{ leadId: string | null; at: Date | null }>,
): InboxPageBoundary[] {
  const byLead = new Map<string, Date>();
  for (const { leadId, at } of rows) {
    if (!leadId || !at) continue;
    const current = byLead.get(leadId);
    if (!current || at > current) byLead.set(leadId, at);
  }
  return Array.from(byLead, ([leadId, at]) => ({ leadId, at }))
    .sort((a, b) => b.at.getTime() - a.at.getTime() || (a.leadId < b.leadId ? -1 : 1));
}
