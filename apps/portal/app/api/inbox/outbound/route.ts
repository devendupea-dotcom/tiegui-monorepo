import { failedSampleNudge } from "@/lib/contractor-practice";
import { encodeInboxPageBoundary, escapeInboxLike, inboxIdentityFilter, normalizeInboxListQuery, parseInboxPageBoundary } from "@/lib/inbox-conversation-page";
import { endeavorInboxDemoWhere } from "@/lib/endeavor-demo";
import { inboxServerError } from "@/lib/inbox-api-error";
import { NextResponse } from "next/server";
import { resolveManualSmsOutcome, type ManualSmsRecordedState } from "@/lib/manual-sms-outcome";
import type { MessageType } from "@prisma/client";
import { sanitizeConversationSnippet } from "@/lib/inbox-message-display";
import { prisma } from "@/lib/prisma";
import {
  AppApiError,
  requireAppApiActor,
  resolveActorOrgId,
} from "@/lib/app-api-permissions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type OutboundMessageRow = {
  id: string;
  leadId: string;
  contactName: string;
  phoneE164: string | null;
  toNumberE164: string;
  body: string;
  bodyPreview: string;
  type: MessageType;
  status: ManualSmsRecordedState | null;
  providerMessageSid: string | null;
  createdAt: string;
};

function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, Math.floor(value)));
}

export async function GET(req: Request) {
  try {
    const actor = await requireAppApiActor();
    const url = new URL(req.url);
    const requestedOrgId = url.searchParams.get("orgId");
    const orgId = await resolveActorOrgId({ actor, requestedOrgId });
    const limit = clampInt(Number(url.searchParams.get("limit") || 120), 20, 300);
    const rawCursor = url.searchParams.get("before");
    const cursor = parseInboxPageBoundary(rawCursor);
    if (rawCursor && !cursor) {
      return NextResponse.json({ ok: false, error: "Invalid sent message page." }, { status: 400 });
    }
    const query = normalizeInboxListQuery(url.searchParams.get("q"));
    const identity = inboxIdentityFilter(query, orgId);
    const workerScoped =
      !actor.internalUser && actor.calendarAccessRole === "WORKER";

    const messages = await prisma.message.findMany({
      where: {
        orgId,
        direction: "OUTBOUND",
        NOT: failedSampleNudge,
        lead: {
          orgId,
          deletedAt: null,
          AND: [endeavorInboxDemoWhere(orgId, false)],
          ...(workerScoped ? {
            OR: [
              { assignedToUserId: actor.id },
              { createdByUserId: actor.id },
              { events: { some: { orgId, assignedToUserId: actor.id } } },
              { events: { some: { orgId, workerAssignments: { some: { workerUserId: actor.id } } } } },
            ],
          } : {}),
        },
        AND: [
          ...(cursor ? [{ OR: [
            { createdAt: { lt: cursor.at } },
            { createdAt: cursor.at, id: { gt: cursor.leadId } },
          ] }] : []),
          ...(identity ? [{ OR: [
            { lead: identity },
            { body: { contains: escapeInboxLike(query), mode: "insensitive" as const } },
          ] }] : []),
        ],
      },
      select: {
        id: true,
        leadId: true,
        toNumberE164: true,
        body: true,
        type: true,
        status: true,
        providerMessageSid: true,
        createdAt: true,
        communicationEvents: {
          where: { orgId, type: "OUTBOUND_SMS_SENT" },
          orderBy: { createdAt: "desc" },
          take: 1,
          select: { metadataJson: true },
        },
        lead: {
          select: {
            contactName: true,
            businessName: true,
            phoneE164: true,
          },
        },
      },
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      take: limit + 1,
    });

    const page = messages.slice(0, limit);
    const last = page.at(-1);
    const nextCursor = messages.length > limit && last
      ? encodeInboxPageBoundary({ at: last.createdAt, leadId: last.id })
      : null;
    const outboundMessages: OutboundMessageRow[] = page.map((message) => {
      const contactName =
        message.lead.contactName ||
        message.lead.businessName ||
        message.lead.phoneE164 ||
        message.toNumberE164;

      const meta = message.communicationEvents[0]?.metadataJson;
      const confirmationMissing =
        (meta && typeof meta === "object" && !Array.isArray(meta) && meta.providerAcceptedUnknown === true) ||
        (!meta && message.status === "QUEUED" && !message.providerMessageSid);
      return {
        id: message.id,
        leadId: message.leadId,
        contactName,
        phoneE164: message.lead.phoneE164,
        toNumberE164: message.toNumberE164,
        body: message.body,
        bodyPreview: sanitizeConversationSnippet({
          body: message.body,
          status: message.status,
          direction: "outbound",
        }),
        type: message.type,
        status: message.status ? resolveManualSmsOutcome({
          status: message.status,
          providerMessageSid: message.providerMessageSid,
          providerAcceptedUnknown: message.status === "QUEUED" && Boolean(confirmationMissing),
        }).deliveryState : null,
        providerMessageSid: message.providerMessageSid,
        createdAt: message.createdAt.toISOString(),
      };
    });

    return NextResponse.json({ ok: true, outboundMessages, nextCursor });
  } catch (error) {
    if (error instanceof AppApiError) {
      return NextResponse.json(
        { ok: false, error: error.message },
        { status: error.status },
      );
    }
    return inboxServerError("outbound.load", error, "Could not load sent messages. Please try again.");
  }
}
