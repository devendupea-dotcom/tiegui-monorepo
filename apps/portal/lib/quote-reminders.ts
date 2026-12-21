import type { Prisma } from "@prisma/client";
import { ESTIMATE_FOLLOW_UP_DELAY_MS, getOpenQuoteFollowUpDueAt, NO_FOLLOW_UP_LEAD_STATUSES, OPEN_QUOTE_STATUSES } from "./estimate-follow-up";
import { workerLeadScope } from "./job-worker-scope";
import { endeavorInboxDemoWhere } from "./endeavor-demo";
import { prisma } from "./prisma";

export type QuoteScope = { orgId: string; workerId?: string | null };
type Cursor = { at: Date; id: string };

function openQuotes({ orgId, workerId }: QuoteScope): Prisma.EstimateWhereInput {
  return {
    orgId, archivedAt: null, followUpCompletedAt: null,
    status: { in: [...OPEN_QUOTE_STATUSES] },
    OR: [
      { leadId: null, ...(workerId ? { createdByUserId: workerId } : {}) },
      { lead: { is: {
        ...(workerId ? workerLeadScope(orgId, workerId) : { orgId }),
        ...endeavorInboxDemoWhere(orgId, false),
        deletedAt: null, status: { notIn: [...NO_FOLLOW_UP_LEAD_STATUSES] },
      } } },
    ],
  };
}

// Separate, disjoint sources let the database bound each page before merging.
// Snoozing an estimate must not change a customer's other follow-ups.
const sources = [
  {
    delay: 0,
    where: (range: Prisma.DateTimeNullableFilter<"Estimate">) => ({ followUpSnoozedUntil: range }),
    order: { followUpSnoozedUntil: "asc" },
  },
  {
    delay: 0,
    where: (range: Prisma.DateTimeNullableFilter<"Lead">) => ({
      followUpSnoozedUntil: null, lead: { is: { manualFollowUpAt: range } },
    }),
    order: { lead: { manualFollowUpAt: "asc" } },
  },
  {
    delay: 0,
    where: (range: Prisma.DateTimeNullableFilter<"Lead">) => ({
      followUpSnoozedUntil: null, lead: { is: { manualFollowUpAt: null, nextFollowUpAt: range } },
    }),
    order: { lead: { nextFollowUpAt: "asc" } },
  },
  {
    delay: ESTIMATE_FOLLOW_UP_DELAY_MS,
    where: (range: Prisma.DateTimeNullableFilter<"Estimate">) => ({
      followUpSnoozedUntil: null, sentAt: range,
      OR: [{ leadId: null }, { lead: { is: { manualFollowUpAt: null, nextFollowUpAt: null } } }],
    }),
    order: { sentAt: "asc" },
  },
] as const;

export function matchingQuoteReminder(scope: QuoteScope, id: string, expected: Date): Prisma.EstimateWhereInput {
  return { id, AND: [openQuotes(scope), {
    OR: sources.map(source => source.where({ equals: new Date(expected.getTime() - source.delay) })),
  }] };
}

export async function loadDueQuotes(scope: QuoteScope, through: Date, limit: number, after?: Cursor) {
  const scopeWhere = openQuotes(scope);
  const groups = await Promise.all(sources.map(async source => {
    const where: Prisma.EstimateWhereInput = {
      AND: [scopeWhere, source.where({ lte: new Date(through.getTime() - source.delay) })],
    };
    if (after) {
      const at = new Date(after.at.getTime() - source.delay);
      where.OR = [source.where({ gt: at }), { ...source.where({ equals: at }), id: { gt: after.id } }];
    }
    const rows = await prisma.estimate.findMany({
      where, orderBy: [source.order, { id: "asc" }], take: limit + 1,
      select: {
        id: true, estimateNumber: true, title: true, customerName: true, status: true,
        archivedAt: true, sentAt: true, followUpSnoozedUntil: true, followUpCompletedAt: true,
        createdBy: { select: { name: true } },
        lead: { select: { id: true, status: true, manualFollowUpAt: true, nextFollowUpAt: true, assignedTo: { select: { name: true } } } },
      },
    });
    return { rows, count: rows.length > limit ? await prisma.estimate.count({ where }) : rows.length };
  }));
  const rows = groups.flatMap(group => group.rows).flatMap(quote => {
    const dueAt = getOpenQuoteFollowUpDueAt({
      ...quote, leadStatus: quote.lead?.status, leadFollowUpAt: quote.lead?.manualFollowUpAt ?? quote.lead?.nextFollowUpAt,
    });
    return dueAt ? [{ ...quote, dueAt }] : [];
  }).sort((a, b) => a.dueAt.getTime() - b.dueAt.getTime() || (a.id < b.id ? -1 : a.id === b.id ? 0 : 1));
  return { rows: rows.slice(0, limit), count: groups.reduce((sum, group) => sum + group.count, 0) };
}
