import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import {
  buildScopedClientMutationIdempotencyKey,
  claimClientMutationReceipt,
  normalizeClientMutationIdempotencyKey,
  storeClientMutationReceiptResponse,
} from "@/lib/client-mutation-receipts";
import { addMinutes } from "date-fns";
import { NextResponse } from "next/server";
import { hasLeadSeedSignal } from "@/lib/lead-seed-review";
import { scheduleBookingPush } from "@/lib/workspace-booking-push";
import { scheduleWorkspacePush } from "@/lib/workspace-push";
import type { CalendarEventStatus, EventType, LeadSourceChannel, LeadSourceType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { normalizeManualLeadPhone } from "@/lib/phone";
import { enqueueGoogleSyncJob } from "@/lib/integrations/google-sync";
import { parseUtcDateTime } from "@/lib/calendar/dates";
import { syncLeadBookingState } from "@/lib/lead-booking";
import { capturePortalError, trackPortalEvent } from "@/lib/telemetry";
import {
  AppApiError,
  assertCanCreateOrganicLead,
  canManageAnyOrgJobs,
  requireAppApiActor,
  resolveActorOrgId,
} from "@/lib/app-api-permissions";

type CreateLeadPayload = {
  orgId?: string;
  name?: string;
  phone?: string | null;
  preferredLanguage?: string;
  email?: string;
  address?: string;
  note?: string;
  sourceType?: string;
  sourceDetail?: string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  scheduleNow?: boolean;
  schedule?: {
    startAt?: string;
    durationMinutes?: number;
    type?: string;
    status?: string;
    workerIds?: string[];
  };
  linkCustomerId?: string;
  ignorePossibleMatch?: boolean;
};

const SOURCE_TYPES: LeadSourceType[] = ["PAID", "ORGANIC", "REFERRAL", "WALKIN", "REPEAT", "UNKNOWN"];
const CLIENT_ALLOWED_SOURCE_TYPES: LeadSourceType[] = ["ORGANIC", "REFERRAL", "WALKIN", "REPEAT", "UNKNOWN"];
const SCHEDULABLE_EVENT_TYPES: EventType[] = ["JOB", "ESTIMATE", "CALL"];
const STATUS_VALUES: CalendarEventStatus[] = [
  "SCHEDULED",
  "CONFIRMED",
  "COMPLETED",
  "CANCELLED",
  "NO_SHOW",
];
const QUICK_SCHEDULE_DURATIONS = [30, 60, 90] as const;

function parseSourceType(input: string | undefined): LeadSourceType {
  const normalized = (input || "ORGANIC").trim().toUpperCase();
  return SOURCE_TYPES.includes(normalized as LeadSourceType) ? (normalized as LeadSourceType) : "ORGANIC";
}

function parsePreferredLanguage(input: string | undefined): "EN" | "ES" | null {
  const normalized = (input || "").trim().toUpperCase();
  if (normalized === "EN" || normalized === "ES") {
    return normalized;
  }
  return null;
}

function parseEventType(input: string | undefined): EventType {
  const normalized = (input || "JOB").trim().toUpperCase();
  return SCHEDULABLE_EVENT_TYPES.includes(normalized as EventType) ? (normalized as EventType) : "JOB";
}

function parseEventStatus(input: string | undefined): CalendarEventStatus {
  const normalized = (input || "SCHEDULED").trim().toUpperCase();
  return STATUS_VALUES.includes(normalized as CalendarEventStatus)
    ? (normalized as CalendarEventStatus)
    : "SCHEDULED";
}

function parseWorkerIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const deduped = new Set<string>();
  for (const item of value) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed) continue;
    deduped.add(trimmed);
  }
  return [...deduped];
}

function mapLeadSource(sourceType: LeadSourceType): "REFERRAL" | "OTHER" {
  if (sourceType === "REFERRAL") {
    return "REFERRAL";
  }
  return "OTHER";
}

function normalizeOptionalText(value: unknown, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLength);
}

function inferSourceChannel(input: {
  sourceType: LeadSourceType;
  utmSource: string | null;
  utmMedium: string | null;
  fbClickId: string | null;
}): LeadSourceChannel {
  const utmSource = (input.utmSource || "").trim().toLowerCase();
  const utmMedium = (input.utmMedium || "").trim().toLowerCase();
  const paidMedium = ["cpc", "ppc", "paid", "paid_social", "paid-social"].includes(utmMedium);

  if (
    utmSource === "facebook" ||
    utmSource === "instagram" ||
    utmSource === "meta" ||
    input.fbClickId
  ) {
    return "META_ADS";
  }

  if (utmSource === "google" || (paidMedium && utmSource !== "facebook" && utmSource !== "instagram" && utmSource !== "meta")) {
    return "GOOGLE_ADS";
  }

  if (input.sourceType === "REFERRAL") {
    return "REFERRAL";
  }

  if (utmMedium === "organic" || utmSource === "organic") {
    return "ORGANIC";
  }

  return "OTHER";
}

function parseSchedule(payload: CreateLeadPayload["schedule"] | undefined): {
  startAt: Date;
  endAt: Date;
  durationMinutes: number;
  type: EventType;
  status: CalendarEventStatus;
  workerIds: string[];
} | null {
  if (!payload?.startAt) {
    return null;
  }

  const startAt = parseUtcDateTime(payload.startAt);
  if (!startAt) {
    throw new AppApiError("schedule.startAt must be a valid ISO datetime with timezone.", 400);
  }

  const durationMinutesRaw = Number(payload.durationMinutes || 30);
  const durationMinutes = QUICK_SCHEDULE_DURATIONS.includes(durationMinutesRaw as (typeof QUICK_SCHEDULE_DURATIONS)[number])
    ? durationMinutesRaw
    : 30;

  const endAt = addMinutes(startAt, durationMinutes);

  return {
    startAt,
    endAt,
    durationMinutes,
    type: parseEventType(payload.type),
    status: parseEventStatus(payload.status),
    workerIds: parseWorkerIds(payload.workerIds),
  };
}

async function resolveWorkerIds(tx: Prisma.TransactionClient, input: {
  orgId: string;
  actor: Awaited<ReturnType<typeof requireAppApiActor>>;
  requestedWorkerIds: string[];
}): Promise<string[]> {
  if (!input.actor.internalUser && !canManageAnyOrgJobs(input.actor)) {
    return [input.actor.id];
  }

  const fallback = input.requestedWorkerIds.length > 0 ? input.requestedWorkerIds : [input.actor.id];

  // The requester already passed the write check for this selected workspace.
  // User.orgId only records their default, which may be a different workspace.
  if (fallback.length === 1 && fallback[0] === input.actor.id &&
      input.actor.orgId === input.orgId && input.actor.accessSource === "organization_membership") {
    return [input.actor.id];
  }

  const users = await tx.user.findMany({
    where: {
      id: { in: fallback },
      OR: input.actor.internalUser ? [{ orgId: input.orgId }, { role: "INTERNAL" }] : [{ orgId: input.orgId }],
    },
    select: { id: true },
  });

  if (users.length !== fallback.length) {
    throw new AppApiError("One or more assigned workers are invalid for this organization.", 400);
  }

  return users.map((row) => row.id);
}

function readCookieValue(req: Request, cookieName: string): string | null {
  const cookieHeader = req.headers.get("cookie") || "";
  if (!cookieHeader) return null;

  const pairs = cookieHeader.split(";");
  for (const pair of pairs) {
    const [rawKey, ...rest] = pair.split("=");
    if (!rawKey) continue;
    if (rawKey.trim() !== cookieName) continue;
    const rawValue = rest.join("=").trim();
    if (!rawValue) return null;
    try {
      return decodeURIComponent(rawValue);
    } catch {
      return rawValue;
    }
  }
  return null;
}

const LEAD_RECEIPT_ROUTE = "quick-lead-create";
type LeadReceipt = { leadId: string; fingerprint: string };

class ReviewCustomerMatch extends Error {
  constructor(readonly matches: { id: string }[]) {
    super("Review the customer match before saving.");
  }
}

function requestKey(req: Request, actorId: string) {
  const expectedActor = req.headers.get("X-TieGui-Actor");
  if (expectedActor !== null && expectedActor !== actorId) {
    throw new AppApiError("Sign in to the original account to check this save.", 403);
  }
  const raw = req.headers.get("Idempotency-Key");
  if (raw === null) return null;
  const key = normalizeClientMutationIdempotencyKey(raw);
  if (!key) throw new AppApiError("Invalid save identifier.", 400);
  return buildScopedClientMutationIdempotencyKey(`quick-lead:${actorId}`, key);
}

// A reloaded tab can check its opaque save token without keeping customer details on disk.
export async function GET(req: Request) {
  const headers = { "Cache-Control": "private, no-store" };
  try {
    const actor = await requireAppApiActor();
    const orgId = await resolveActorOrgId({ actor, requestedOrgId: new URL(req.url).searchParams.get("orgId") });
    await assertCanCreateOrganicLead(actor, orgId);
    const key = requestKey(req, actor.id);
    if (!key) throw new AppApiError("Save identifier is required.", 400);
    const receipt = await prisma.clientMutationReceipt.findUnique({
      where: { orgId_idempotencyKey: { orgId, idempotencyKey: key } },
      select: { route: true, responseJson: true },
    });
    const saved = receipt?.route === LEAD_RECEIPT_ROUTE ? receipt.responseJson as LeadReceipt | null : null;
    return NextResponse.json({ ok: true, lead: saved ? { id: saved.leadId } : null }, { headers });
  } catch (error) {
    return NextResponse.json({ ok: false }, { status: error instanceof AppApiError ? error.status : 500, headers });
  }
}

export async function POST(req: Request) {
  try {
    const actor = await requireAppApiActor();
    const payload = (await req.json().catch(() => null)) as CreateLeadPayload | null;

    if (!payload) {
      throw new AppApiError("Invalid JSON payload.", 400);
    }

    const orgId = await resolveActorOrgId({
      actor,
      requestedOrgId: payload.orgId,
    });

    const fbClickId = readCookieValue(req, "_fbc");
    const fbBrowserId = readCookieValue(req, "_fbp");

    await assertCanCreateOrganicLead(actor, orgId);

    const key = requestKey(req, actor.id);
    const name = typeof payload.name === "string" ? payload.name.trim() : "";
    if (payload.phone != null && typeof payload.phone !== "string") {
      throw new AppApiError("Phone must be a valid number or left blank.", 400);
    }
    const rawPhone = payload.phone?.trim() ?? "";
    const preferredLanguage = parsePreferredLanguage(payload.preferredLanguage);
    const email = (payload.email || "").trim() || null;
    const address = (payload.address || "").trim() || null;
    const note = (payload.note || "").trim() || null;
    const sourceType = parseSourceType(payload.sourceType);
    const sourceDetail = (payload.sourceDetail || "").trim() || null;
    const utmSource = normalizeOptionalText(payload.utmSource, 120);
    const utmMedium = normalizeOptionalText(payload.utmMedium, 120);
    const utmCampaign = normalizeOptionalText(payload.utmCampaign, 160);
    const sourceChannel = inferSourceChannel({
      sourceType,
      utmSource,
      utmMedium,
      fbClickId,
    });

    if (!name) {
      throw new AppApiError("Name is required.", 400);
    }

    const phoneE164 = normalizeManualLeadPhone(rawPhone);
    if (rawPhone && !phoneE164) {
      throw new AppApiError("Phone must be a valid number or left blank.", 400);
    }

    if (email && email.length > 320) {
      throw new AppApiError("Email is too long.", 400);
    }

    if (sourceDetail && sourceDetail.length > 2000) {
      throw new AppApiError("Source detail must be 2000 characters or less.", 400);
    }

    if (!actor.internalUser && !CLIENT_ALLOWED_SOURCE_TYPES.includes(sourceType)) {
      throw new AppApiError("Clients cannot set paid attribution on lead entry.", 403);
    }

    const schedule = payload.scheduleNow ? parseSchedule(payload.schedule) : null;
    if (payload.scheduleNow && !schedule) {
      throw new AppApiError("Schedule start time is required when scheduleNow is enabled.", 400);
    }
    const linkCustomerId = (payload.linkCustomerId || "").trim() || null;
    // A missing phone is not an identity. Neither a shared email nor the first
    // customer with a null phone is a safe implicit link.
    if (linkCustomerId && !phoneE164) {
      throw new AppApiError("A phone number is needed to confirm the selected customer.", 400);
    }
    const fingerprint = key ? createHash("sha256").update(JSON.stringify([
      name, phoneE164, preferredLanguage, email, address, note, sourceType, sourceDetail,
      utmSource, utmMedium, utmCampaign, schedule, linkCustomerId, !!payload.ignorePossibleMatch,
    ])).digest("hex") : "";
    const created = await prisma.$transaction(async (tx) => {
      // Claim before rechecking matches. The first attempt may itself have created the match.
      const receipt = key ? await claimClientMutationReceipt(tx, {
        orgId, route: LEAD_RECEIPT_ROUTE, idempotencyKey: key,
      }) : null;
      if (receipt?.status === "completed") {
        const saved = receipt.responseJson as LeadReceipt;
        if (saved.fingerprint !== fingerprint) {
          throw new AppApiError("This save identifier belongs to a different lead request.", 409);
        }
        return { replayed: true as const, lead: { id: saved.leadId } };
      }
      if (receipt?.status === "in_flight") {
        throw new AppApiError("This lead is already saving. Please retry.", 409);
      }

      const workerIds = schedule
        ? await resolveWorkerIds(tx, {
            orgId,
            actor,
            requestedWorkerIds: schedule.workerIds,
          })
        : [];

      const existingMatches = phoneE164 && !linkCustomerId && !payload.ignorePossibleMatch
        ? await tx.customer.findMany({
            where: { orgId, phoneE164 },
            orderBy: [{ updatedAt: "desc" }],
            take: 5,
            select: { id: true, name: true, phoneE164: true, email: true, addressLine: true },
          })
        : [];
      // The quick-add form can be submitted before its debounced lookup returns.
      // Older callers retain their existing exact-phone matching behavior.
      if (req.headers.get("X-TieGui-Review-Matches") === "1" && existingMatches.length) {
        throw new ReviewCustomerMatch(existingMatches);
      }
      const autoLinkedCustomerId = existingMatches[0]?.id ?? null;

      const targetCustomerId = linkCustomerId || autoLinkedCustomerId;
      const linkedCustomer = targetCustomerId
        ? await tx.customer.findFirst({
            where: {
              id: targetCustomerId,
              orgId,
              phoneE164,
            },
            select: {
              id: true,
              name: true,
            },
          })
        : null;

      if (targetCustomerId && !linkedCustomer) {
        throw new AppApiError("Selected customer was not found in this organization.", 404);
      }

      const customer =
        linkedCustomer ||
        (await tx.customer.create({
          data: {
            orgId,
            createdByUserId: actor.id,
            name,
            phoneE164,
            email,
            addressLine: address,
          },
          select: {
            id: true,
            name: true,
            phoneE164: true,
            email: true,
            addressLine: true,
          },
        }));

      const lead = await tx.lead.create({
        data: {
          orgId,
          customerId: customer.id,
          createdByUserId: actor.id,
          assignedToUserId: actor.id,
          contactName: name,
          phoneE164,
          preferredLanguage,
          notes: note,
          sourceType,
          sourceDetail,
          sourceChannel,
          utmSource,
          utmMedium,
          utmCampaign,
          attributionLocked: true,
          commissionEligible: false,
          leadSource: mapLeadSource(sourceType),
          fbClickId: fbClickId || null,
          fbBrowserId: fbBrowserId || null,
        },
        select: {
          id: true,
          orgId: true,
          customerId: true,
          contactName: true,
          phoneE164: true,
          sourceType: true,
          sourceChannel: true,
          sourceDetail: true,
          attributionLocked: true,
          commissionEligible: true,
          createdAt: true,
        },
      });

      if (note) {
        await tx.leadNote.create({
          data: {
            orgId,
            leadId: lead.id,
            createdByUserId: actor.id,
            body: note,
          },
        });
      }

      const event =
        schedule && workerIds.length > 0
          ? await tx.event.create({
              data: {
                orgId,
                leadId: lead.id,
                customerId: customer.id,
                type: schedule.type,
                status: schedule.status,
                title: `${name} ${schedule.type === "ESTIMATE" ? "Estimate" : "Job"}`,
                customerName: customer.name,
                addressLine: address,
                startAt: schedule.startAt,
                endAt: schedule.endAt,
                assignedToUserId: workerIds[0] || actor.id,
                createdByUserId: actor.id,
                description: note,
                workerAssignments: {
                  createMany: {
                    data: workerIds.map((workerUserId) => ({
                      orgId,
                      workerUserId,
                    })),
                  },
                },
              },
              select: {
                id: true,
                jobId: true,
                type: true,
                status: true,
                startAt: true,
                endAt: true,
                assignedToUserId: true,
              },
            })
          : null;

      if (event) {
        const linkedJobId = await syncLeadBookingState(tx, {
          orgId,
          leadId: lead.id,
          eventId: event.id,
          type: event.type,
          status: event.status,
          startAt: event.startAt,
          endAt: event.endAt,
          title: `${name} ${schedule?.type === "ESTIMATE" ? "Estimate" : "Job"}`,
          customerName: customer.name,
          addressLine: address,
          createdByUserId: actor.id,
        });

        event.jobId = linkedJobId ?? event.jobId;
      }

      if (!hasLeadSeedSignal({ contactName: name, sourceDetail, notes: note })) {
        await scheduleWorkspacePush({ orgId, kind: "lead", eventId: lead.id, actorUserId: actor.id }, tx);
        if (event) await scheduleBookingPush({ orgId, event, actorUserId: actor.id }, tx);
      }
      if (receipt?.status === "acquired") {
        await storeClientMutationReceiptResponse(tx, {
          receiptId: receipt.receiptId,
          responseJson: { leadId: lead.id, fingerprint },
        });
      }
      return { replayed: false as const, customer, lead, event, autoLinkedCustomerId };
    });

    if (created.replayed) {
      return NextResponse.json({ ok: true, lead: created.lead, replayed: true });
    }
    if (created.event?.assignedToUserId) {
      void enqueueGoogleSyncJob({
        orgId,
        userId: created.event.assignedToUserId,
        eventId: created.event.id,
        action: "UPSERT_EVENT",
      });
    }

    await trackPortalEvent("Lead Created", {
      orgId,
      actorId: actor.id,
      leadId: created.lead.id,
      scheduled: Boolean(created.event),
    });

    return NextResponse.json({
      ok: true,
      lead: created.lead,
      customer: created.customer,
      event: created.event,
      linkedCustomerId: created.autoLinkedCustomerId,
    });
  } catch (error) {
    if (error instanceof ReviewCustomerMatch) {
      // Throwing out of the transaction also rolls back the uncompleted receipt.
      return NextResponse.json(
        { ok: false, error: error.message, possibleMatches: error.matches },
        { status: 409 },
      );
    }
    await capturePortalError(error, {
      route: "POST /api/leads",
    });
    if (error instanceof AppApiError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    }

    return NextResponse.json({ ok: false, error: "Failed to create lead." }, { status: 500 });
  }
}
