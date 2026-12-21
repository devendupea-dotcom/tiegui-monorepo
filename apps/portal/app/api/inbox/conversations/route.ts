import { failedSampleNudge } from "@/lib/contractor-practice";
import { encodeInboxPageBoundary, inboxIdentityFilter, inboxPageBoundaryFilter, parseInboxPageBoundary, rankInboxActivity, type InboxActivityChannel, type InboxPageBoundary } from "@/lib/inbox-conversation-page";
import { endeavorInboxDemoWhere, isEndeavorInboxDemo } from "@/lib/endeavor-demo";
import { inboxServerError } from "@/lib/inbox-api-error";
import { needsInboxAttention } from "@/lib/inbox-follow-up";
import { loadInboxFollowUps } from "@/lib/inbox-follow-up-store";
import { NextResponse } from "next/server";
import type {
  Prisma,
  LeadSource,
  LeadSourceType,
  LeadStatus,
  LeadPriority,
  CallStatus,
  MessageStatus,
} from "@prisma/client";
import { deriveLeadBookingProjection } from "@/lib/booking-read-model";
import { sanitizeConversationSnippet } from "@/lib/inbox-message-display";
import { type PotentialSpamSignal } from "@/lib/lead-spam";
import { getLeadSpamReviewByLead } from "@/lib/lead-spam-review";
import { prisma } from "@/lib/prisma";
import {
  AppApiError,
  requireAppApiActor,
  resolveActorOrgId,
} from "@/lib/app-api-permissions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type ConversationRow = {
  id: string; // conversationId (leadId for v1)
  leadId: string;
  isDemo: boolean;
  contactName: string;
  phoneE164: string | null;
  status: LeadStatus;
  priority: LeadPriority;
  sourceType: LeadSourceType;
  leadSource: LeadSource;
  nextFollowUpAt: string | null;
  lastEventAt: string;
  lastSnippet: string;
  lastChannel: "sms" | "call" | "system";
  channels: {
    sms: boolean;
    call: boolean;
    meta: boolean;
  };
  unreadCount: number;
  atRisk: boolean;
  potentialSpam: boolean;
  potentialSpamSignals: PotentialSpamSignal[];
  failedOutboundCount: number;
};

function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, Math.floor(value)));
}

function callSnippet(status: CallStatus): string {
  if (status === "MISSED") return "Missed call";
  if (status === "VOICEMAIL") return "Voicemail";
  if (status === "ANSWERED") return "Answered call";
  return "Call";
}

function messageSnippet(input: {
  body: string;
  status: MessageStatus | null | undefined;
  direction?: "inbound" | "outbound";
}): string {
  return sanitizeConversationSnippet({
    body: input.body,
    status: input.status,
    direction: input.direction,
  });
}

function isAtRisk(input: {
  lastInboundAt: Date | null;
  lastOutboundAt: Date | null;
  now: Date;
}): boolean {
  if (!input.lastInboundAt) return false;
  if (input.lastOutboundAt && input.lastOutboundAt >= input.lastInboundAt)
    return false;
  const minutes =
    (input.now.getTime() - input.lastInboundAt.getTime()) / (60 * 1000);
  return minutes >= 12;
}

const attentionScanBatchSize = 200;

function inboxBookingEvents(orgId: string) {
  return {
    where: { orgId, type: { in: ["JOB", "ESTIMATE"] } },
    orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
    select: { id: true, jobId: true, type: true, status: true, startAt: true, endAt: true, createdAt: true, updatedAt: true },
    take: 12,
  } satisfies Prisma.EventFindManyArgs;
}

async function rankAttentionContacts(input: {
  scope: Prisma.LeadWhereInput;
  orgId: string;
  channel: InboxActivityChannel;
  now: Date;
  take: number;
  cursor: InboxPageBoundary | null;
}): Promise<InboxPageBoundary[]> {
  const { scope, orgId, channel, now, take, cursor } = input;
  let lastId: string | undefined;
  let ranked: InboxPageBoundary[] = [];
  while (true) {
    // Cheap candidate selection first; canonical read-model rules determine
    // eligibility over this workspace, not after the returned page is cut.
    const batch = await prisma.lead.findMany({
      where: {
        AND: [
          scope,
          { status: { not: "DNC" }, OR: [
            { messages: { some: { orgId, direction: "INBOUND" } } },
            { calls: { some: { orgId, direction: "INBOUND" } } },
            { nextFollowUpAt: { lt: now } },
          ] },
          ...(lastId ? [{ id: { gt: lastId } }] : []),
        ],
      },
      orderBy: { id: "asc" },
      take: attentionScanBatchSize,
      select: {
        id: true, status: true, conversationHandledThroughAt: true, nextFollowUpAt: true,
        events: inboxBookingEvents(orgId),
        messages: { where: { orgId }, orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true } },
        calls: { where: { orgId }, orderBy: { startedAt: "desc" }, take: 1, select: { startedAt: true } },
      },
    });
    if (!batch.length) break;
    const followUps = await loadInboxFollowUps(orgId, batch);
    const eligible = batch.flatMap((lead) => {
      const followUp = followUps.get(lead.id);
      if (!followUp) return [];
      const booking = deriveLeadBookingProjection({ leadStatus: lead.status, events: lead.events, now });
      if (!needsInboxAttention({
        followUp, leadStatus: booking.derivedLeadStatus,
        nextFollowUpAt: booking.hasActiveBooking ? null : lead.nextFollowUpAt,
      }, now)) return [];
      const time = channel === "call" ? undefined : lead.messages[0]?.createdAt;
      const callTime = channel === "sms" ? undefined : lead.calls[0]?.startedAt;
      const latestActivity = time && (!callTime || time > callTime) ? time : callTime;
      // A due reminder on a lead with no communication is still actionable.
      // It belongs only in "Calls & texts": the explicit channel filters require activity.
      const at = latestActivity ?? (channel === "all" ? lead.nextFollowUpAt : null);
      if (!at || (cursor && (at > cursor.at || (at.getTime() === cursor.at.getTime() && lead.id <= cursor.leadId)))) return [];
      return [{ leadId: lead.id, at }];
    });
    ranked = rankInboxActivity([...ranked, ...eligible]).slice(0, take);
    const lastLead = batch.at(-1);
    if (batch.length < attentionScanBatchSize || !lastLead) break;
    lastId = lastLead.id;
  }
  return ranked;
}

export async function GET(req: Request) {
  try {
    const actor = await requireAppApiActor();
    const url = new URL(req.url);
    const requestedOrgId = url.searchParams.get("orgId");
    const orgId = await resolveActorOrgId({ actor, requestedOrgId });

    const limit = clampInt(
      Number(url.searchParams.get("limit") || 70),
      10,
      200,
    );
    const rawChannel = url.searchParams.get("channel");
    const channel = rawChannel === "call" || rawChannel === "sms" ? rawChannel : "all";
    const rawCursor = url.searchParams.get("before");
    const cursor = parseInboxPageBoundary(rawCursor);
    if (rawCursor && !cursor) {
      return NextResponse.json({ ok: false, error: "Invalid conversation page." }, { status: 400 });
    }
    const search = inboxIdentityFilter(url.searchParams.get("q"), orgId);
    const now = new Date();
    const lane = url.searchParams.get("lane");
    const attention = lane === "attention";

    const workerScoped =
      !actor.internalUser && actor.calendarAccessRole === "WORKER";

    const leadWhere: Prisma.LeadWhereInput = {
      orgId,
      AND: [
        {
          OR: [
            { messages: { some: { orgId } } }, { calls: { some: { orgId } } },
            ...(attention && channel === "all" ? [{ nextFollowUpAt: { lt: now } }] : []),
          ],
        },
        ...(search ? [search] : []),
        ...(cursor ? [inboxPageBoundaryFilter(orgId, channel, cursor)] : []),
        ...(workerScoped
          ? [
              {
                OR: [
                  { assignedToUserId: actor.id },
                  { createdByUserId: actor.id },
                  { events: { some: { orgId, assignedToUserId: actor.id } } },
                  {
                    events: {
                      some: {
                        orgId,
                        workerAssignments: { some: { workerUserId: actor.id } },
                      },
                    },
                  },
                ],
              },
            ]
          : []),
        endeavorInboxDemoWhere(orgId, lane === "demo"),
      ],
    };

    let active: InboxPageBoundary[];
    if (attention) {
      active = await rankAttentionContacts({ scope: leadWhere, orgId, channel, now, cursor, take: limit + 1 });
    } else {
      // Rank actual communication across the full authorized scope before limiting contacts.
      const [recentTexts, recentCalls] = await Promise.all([
        channel === "call" ? Promise.resolve([]) : prisma.message.groupBy({
          by: ["leadId"], where: { orgId, lead: leadWhere },
          _max: { createdAt: true },
          orderBy: [{ _max: { createdAt: "desc" } }, { leadId: "asc" }], take: limit + 1,
        }),
        channel === "sms" ? Promise.resolve([]) : prisma.call.groupBy({
          by: ["leadId"], where: { orgId, lead: leadWhere, leadId: { not: null } },
          _max: { startedAt: true },
          orderBy: [{ _max: { startedAt: "desc" } }, { leadId: "asc" }], take: limit + 1,
        }),
      ]);
      active = rankInboxActivity([
        ...recentTexts.map(row => ({ leadId: row.leadId, at: row._max.createdAt })),
        ...recentCalls.map(row => ({ leadId: row.leadId, at: row._max.startedAt })),
      ]);
    }
    const selected = active.slice(0, limit);
    const selectedByLeadId = new Map(selected.map((entry, index) => [entry.leadId, { index, at: entry.at }]));
    const last = selected.at(-1);
    const nextCursor = active.length > limit && last ? encodeInboxPageBoundary(last) : null;
    if (selected.length === 0) {
      return NextResponse.json({ ok: true, conversations: [], nextCursor: null });
    }
    const leads = await prisma.lead.findMany({
      where: { ...leadWhere, id: { in: selected.map(row => row.leadId) } },
      select: {
        id: true,
        conversationHandledThroughAt: true,
        contactName: true,
        businessName: true,
        phoneE164: true,
        sourceDetail: true,
        status: true,
        priority: true,
        leadSource: true,
        sourceType: true,
        nextFollowUpAt: true,
        lastInboundAt: true,
        lastOutboundAt: true,
        events: inboxBookingEvents(orgId),
        messages: {
          where: { orgId, NOT: failedSampleNudge },
          select: {
            direction: true,
            body: true,
            status: true,
            createdAt: true,
          },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: 1,
        },
        calls: {
          where: { orgId },
          select: {
            direction: true,
            status: true,
            startedAt: true,
          },
          orderBy: [{ startedAt: "desc" }, { id: "desc" }],
          take: 1,
        },
      },

    });

    const followUps = await loadInboxFollowUps(orgId, leads);
    const leadIds = leads.map((lead) => lead.id);
    const spamReviewByLead =
      leadIds.length > 0
        ? await getLeadSpamReviewByLead({
            orgId,
            leads: leads.map((lead) => ({
              leadId: lead.id,
              phoneE164: lead.phoneE164,
            })),
          })
        : new Map();

    const rows: ConversationRow[] = leads
      .map((lead) => {
        const lastMessage = lead.messages[0] || null;
        const lastCall = lead.calls[0] || null;

        const lastMessageAt = channel !== "call" && lastMessage?.createdAt
          ? new Date(lastMessage.createdAt)
          : null;
        const lastCallAt = channel !== "sms" && lastCall?.startedAt
          ? new Date(lastCall.startedAt)
          : null;
        const lastEventAt = lastMessageAt || lastCallAt
          ? new Date(Math.max(lastMessageAt?.getTime() ?? 0, lastCallAt?.getTime() ?? 0))
          : selectedByLeadId.get(lead.id)?.at ?? new Date(0);

        let lastSnippet = "";
        let lastChannel: ConversationRow["lastChannel"] = "system";
        if (lastMessageAt && (!lastCallAt || lastMessageAt >= lastCallAt)) {
          lastSnippet = messageSnippet({
            body: lastMessage?.body || "",
            status: lastMessage?.status,
            direction:
              lastMessage?.direction === "OUTBOUND" ? "outbound" : "inbound",
          });
          lastChannel = "sms";
        } else if (lastCallAt) {
          lastSnippet = callSnippet(lastCall?.status || "RINGING");
          lastChannel = "call";
        }

        const contactName = (
          lead.contactName ||
          lead.businessName ||
          lead.phoneE164 ||
          ""
        ).trim();
        const unreadCount =
          lead.lastInboundAt &&
          (!lead.lastOutboundAt || lead.lastOutboundAt < lead.lastInboundAt)
            ? 1
            : 0;
        const bookingProjection = deriveLeadBookingProjection({
          leadStatus: lead.status,
          events: lead.events,
          now,
        });
        const spamReview = spamReviewByLead.get(lead.id);
        const failedOutboundCount = spamReview?.failedOutboundCount || 0;
        const potentialSpamSignals = spamReview?.potentialSpamSignals || [];

        return {
          followUp: followUps.get(lead.id) || { status: "no_action", throughAt: null },
          id: lead.id,
          leadId: lead.id,
          isDemo: isEndeavorInboxDemo(orgId, lead),
          contactName: contactName || "Unnamed contact",
          phoneE164: lead.phoneE164,
          status: bookingProjection.derivedLeadStatus,
          priority: lead.priority,
          sourceType: lead.sourceType,
          leadSource: lead.leadSource,
          nextFollowUpAt: bookingProjection.hasActiveBooking
            ? null
            : lead.nextFollowUpAt
              ? lead.nextFollowUpAt.toISOString()
              : null,
          lastEventAt: lastEventAt.toISOString(),
          lastSnippet,
          lastChannel,
          channels: {
            sms: Boolean(lastMessage),
            call: Boolean(lastCall),
            meta: false,
          },
          unreadCount,
          atRisk: bookingProjection.hasActiveBooking
            ? false
            : isAtRisk({
                lastInboundAt: lead.lastInboundAt,
                lastOutboundAt: lead.lastOutboundAt,
                now,
              }),
          potentialSpam: Boolean(spamReview?.potentialSpam),
          potentialSpamSignals,
          failedOutboundCount,
        };
      })
      .sort((a, b) => selectedByLeadId.get(a.leadId)!.index - selectedByLeadId.get(b.leadId)!.index);

    return NextResponse.json({ ok: true, conversations: rows, nextCursor });
  } catch (error) {
    if (error instanceof AppApiError) {
      return NextResponse.json(
        { ok: false, error: error.message },
        { status: error.status },
      );
    }
    return inboxServerError("conversations.load", error, "Could not load conversations. Please try again.");
  }
}
