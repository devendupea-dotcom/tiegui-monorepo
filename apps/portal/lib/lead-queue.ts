import type { LeadStatus, Prisma } from "@prisma/client";
import {
  activeBookingEventStatuses,
  bookingEventTypes,
} from "@/lib/booking-read-model";
import { websiteIntakeHeader } from "@/lib/public-website-leads";
import { shouldReviewPipelineLead } from "@/lib/lead-spam-lane";
import { getLeadSpamReviewByLead } from "@/lib/lead-spam-review";

export type JobsLane = "pipeline" | "spam" | "all";
export const queuePageSize = 50;

type QueueEntry = {
  id: string;
  status: LeadStatus;
  inSpamReview: boolean;
  failedOutboundCount: number;
};

export function websiteIntakeMessage(input: {
  receipt: boolean;
  notes: string | null;
  noteCount: number;
  firstNote?: { body: string; createdByUserId: string | null };
}): string | null {
  const { notes, firstNote } = input;
  if (
    !input.receipt ||
    input.noteCount !== 1 ||
    !firstNote ||
    firstNote.createdByUserId !== null ||
    !notes?.startsWith(websiteIntakeHeader + "\n") ||
    firstNote.body !== notes
  )
    return null;

  // The writer separates the customer's free text and trailing attribution with blank lines.
  const content = notes.split("\n\nAttribution:", 1)[0] ?? "";
  const start = content.indexOf("\n\n");
  return start < 0 ? "" : content.slice(start + 2);
}

export async function readLeadQueue(
  tx: Prisma.TransactionClient,
  input: {
    orgId: string;
    where: Prisma.LeadWhereInput;
    status?: LeadStatus;
    openOnly: boolean;
    lane: JobsLane;
    page: number;
  },
) {
  const counts = { pipeline: 0, spam: 0, all: 0 };
  const entries: QueueEntry[] = [];
  const batchSize = 300;
  let cursor: string | undefined;
  const voiceRiskSince = new Date(Date.now() - 30 * 86400000);

  while (true) {
    const leads = await tx.lead.findMany({
      where: { AND: [input.where, { orgId: input.orgId }] },
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
      cursor: cursor ? { id: cursor } : undefined,
      skip: cursor ? 1 : 0,
      take: batchSize,
      select: {
        id: true,
        status: true,
        phoneE164: true,
        leadSource: true,
        notes: true,
        invoiceStatus: true,
        estimateCount: true,
        latestEstimateId: true,
        businessType: true,
        intakeWorkTypeText: true,
        blockedCallerEntries: { select: { id: true }, take: 1 },
        leadNotes: { select: { body: true, createdByUserId: true }, take: 1 },
        messages: {
          where: { direction: "INBOUND" },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: 1,
          select: { body: true },
        },
        _count: {
          select: {
            events: {
              where: {
                type: { in: bookingEventTypes },
                status: { in: activeBookingEventStatuses },
              },
            },
            estimates: true,
            invoices: {
              where: { status: { in: ["SENT", "PAID", "PARTIAL", "OVERDUE"] } },
            },
            leadNotes: true,
          },
        },
      },
    });
    if (!leads.length) break;
    const formIds = leads
      .filter((lead) => lead.leadSource === "FORM")
      .map((lead) => lead.id);
    const receipts = formIds.length
      ? await tx.websiteLeadSubmissionReceipt.findMany({
          where: { orgId: input.orgId, createdLeadId: { in: formIds } },
          select: { createdLeadId: true },
        })
      : [];
    const fromWebsite = new Set(receipts.map((row) => row.createdLeadId));
    const signals = await getLeadSpamReviewByLead(
      {
        orgId: input.orgId,
        leads: leads.map((lead) => ({
          leadId: lead.id,
          phoneE164: lead.phoneE164,
        })),
        voiceRiskSince,
      },
      tx,
    );

    for (const lead of leads) {
      const status =
        lead._count.events && lead.status !== "DNC" ? "BOOKED" : lead.status;
      if (input.status && input.status !== status) continue;
      if (input.openOnly && (status === "DNC" || status === "NOT_INTERESTED"))
        continue;
      const intake = websiteIntakeMessage({
        receipt: fromWebsite.has(lead.id),
        notes: lead.notes,
        noteCount: lead._count.leadNotes,
        firstNote: lead.leadNotes[0],
      });
      const risk = signals.get(lead.id);
      const inSpamReview = shouldReviewPipelineLead({
        explicitlyBlocked:
          lead.status === "DNC" && lead.blockedCallerEntries.length > 0,
        status: lead._count.events ? "BOOKED" : status,
        invoiceSent: lead.invoiceStatus === "SENT" || lead._count.invoices > 0,
        hasEstimate: Boolean(
          lead.latestEstimateId || lead.estimateCount || lead._count.estimates,
        ),
        hasNotes:
          intake === null &&
          Boolean(lead.notes?.trim() || lead._count.leadNotes),
        signals: risk?.potentialSpamSignals || [],
        intakeText: [
          intake || "",
          lead.messages[0]?.body || "",
          lead.intakeWorkTypeText || "",
          lead.businessType || "",
        ],
      });
      const lane = inSpamReview ? "spam" : "pipeline";
      counts[lane]++;
      counts.all++;
      if (input.lane === "all" || input.lane === lane) {
        entries.push({
          id: lead.id,
          status,
          inSpamReview,
          failedOutboundCount: risk?.failedOutboundCount || 0,
        });
      }
    }
    if (leads.length < batchSize) break;
    cursor = leads[leads.length - 1]!.id;
  }

  const pages = Math.max(1, Math.ceil(entries.length / queuePageSize));
  const page = Math.min(
    pages,
    Math.max(1, Number.isSafeInteger(input.page) ? input.page : 1),
  );
  return {
    counts,
    page,
    pages,
    rows: entries.slice((page - 1) * queuePageSize, page * queuePageSize),
  };
}
