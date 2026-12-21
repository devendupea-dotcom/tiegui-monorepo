import { NextResponse } from "next/server";
import type { LeadPriority, LeadSourceType, LeadStatus } from "@prisma/client";
import { editedReminder } from "@/lib/manual-follow-up";
import { activeBookingEventStatuses, bookingEventTypes, deriveLeadBookingProjection } from "@/lib/booking-read-model";
import { sanitizeLeadBusinessTypeLabel } from "@/lib/lead-display";
import { prisma } from "@/lib/prisma";
import { normalizeLeadCity } from "@/lib/lead-location";
import { normalizeManualLeadPhone } from "@/lib/phone";
import { resolveWorkspaceUserIds } from "@/lib/workspace-users";
import {
  AppApiError,
  assertCanMutateLeadJob,
  assertOrgWriteAccess,
  canManageAnyOrgJobs,
  requireAppApiActor,
} from "@/lib/app-api-permissions";

type RouteContext = {
  params: Promise<{ leadId: string }>;
};

type PatchLeadPayload = {
  contactName?: string | null;
  businessName?: string | null;
  phone?: string | null;
  city?: string | null;
  businessType?: string | null;
  notes?: string | null;
  estimatedRevenueCents?: number | null;
  status?: string;
  priority?: string;
  nextFollowUpAt?: string | null;
  expectedFollowUpAt?: string | null;
  assignedToUserId?: string | null;
  customerId?: string | null;
  sourceType?: string;
  sourceDetail?: string | null;
  attributionLocked?: boolean;
  commissionEligible?: boolean;
};

const STATUSES: LeadStatus[] = [
  "NEW",
  "CALLED_NO_ANSWER",
  "VOICEMAIL",
  "INTERESTED",
  "FOLLOW_UP",
  "BOOKED",
  "NOT_INTERESTED",
  "DNC",
];
const PRIORITIES: LeadPriority[] = ["HIGH", "MEDIUM", "LOW"];
const SOURCE_TYPES: LeadSourceType[] = ["PAID", "ORGANIC", "REFERRAL", "WALKIN", "REPEAT", "UNKNOWN"];

function parseStatus(value: unknown): LeadStatus | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toUpperCase();
  return STATUSES.includes(normalized as LeadStatus) ? (normalized as LeadStatus) : null;
}

function parsePriority(value: unknown): LeadPriority | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toUpperCase();
  return PRIORITIES.includes(normalized as LeadPriority) ? (normalized as LeadPriority) : null;
}

function parseSourceType(value: unknown): LeadSourceType | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toUpperCase();
  return SOURCE_TYPES.includes(normalized as LeadSourceType) ? (normalized as LeadSourceType) : null;
}

export async function PATCH(req: Request, props: RouteContext) {
  const params = await props.params;
  try {
    const actor = await requireAppApiActor();
    const payload = (await req.json().catch(() => null)) as PatchLeadPayload | null;

    if (!payload) {
      throw new AppApiError("Invalid JSON payload.", 400);
    }

    const lead = await prisma.lead.findUnique({
      where: { id: params.leadId },
      select: {
        id: true,
        orgId: true,
        phoneE164: true,
        customerId: true,
        nextFollowUpAt: true,
        manualFollowUpAt: true,
        status: true,
      },
    });

    if (!lead) {
      throw new AppApiError("Lead not found.", 404);
    }

    assertOrgWriteAccess(actor, lead.orgId);

    if (!canManageAnyOrgJobs(actor)) {
      await assertCanMutateLeadJob({
        actor,
        orgId: lead.orgId,
        leadId: lead.id,
      });
    }

    const updateData: Record<string, unknown> = {};

    if (payload.contactName !== undefined) {
      updateData.contactName = payload.contactName?.trim() || null;
    }

    if (payload.businessName !== undefined) {
      updateData.businessName = payload.businessName?.trim() || null;
    }

    if (payload.phone !== undefined) {
      const nextPhone = typeof payload.phone === "string" ? normalizeManualLeadPhone(payload.phone) : null;
      if (!nextPhone) {
        throw new AppApiError("Phone must be a valid E.164 number.", 400);
      }
      updateData.phoneE164 = nextPhone;
    }

    if (payload.city !== undefined) {
      updateData.city = normalizeLeadCity(payload.city);
    }

    if (payload.businessType !== undefined) {
      const nextBusinessType = sanitizeLeadBusinessTypeLabel(payload.businessType);
      if (payload.businessType?.trim() && !nextBusinessType) {
        throw new AppApiError("Business type looks invalid or polluted.", 400);
      }
      updateData.businessType = nextBusinessType;
    }

    if (payload.notes !== undefined) {
      if (payload.notes && payload.notes.length > 4000) {
        throw new AppApiError("Notes must be 4000 characters or less.", 400);
      }
      updateData.notes = payload.notes?.trim() || null;
    }

    if (payload.estimatedRevenueCents !== undefined) {
      if (payload.estimatedRevenueCents == null) {
        updateData.estimatedRevenueCents = null;
      } else if (
        typeof payload.estimatedRevenueCents !== "number" ||
        !Number.isFinite(payload.estimatedRevenueCents) ||
        payload.estimatedRevenueCents < 0
      ) {
        throw new AppApiError("estimatedRevenueCents must be a non-negative number.", 400);
      } else {
        updateData.estimatedRevenueCents = Math.round(payload.estimatedRevenueCents);
      }
    }

    if (payload.status !== undefined) {
      const status = parseStatus(payload.status);
      if (!status) {
        throw new AppApiError("Invalid lead status.", 400);
      }
      if (status === "BOOKED") {
        throw new AppApiError("Lead status BOOKED is derived from an active booking and cannot be edited directly.", 409);
      }
      updateData.status = status;
    }

    if (payload.priority !== undefined) {
      const priority = parsePriority(payload.priority);
      if (!priority) {
        throw new AppApiError("Invalid lead priority.", 400);
      }
      updateData.priority = priority;
    }

    let reminder: ReturnType<typeof editedReminder> = null;
    if (payload.nextFollowUpAt !== undefined) {
      const current = lead.manualFollowUpAt ?? lead.nextFollowUpAt;
      if (payload.expectedFollowUpAt !== undefined && payload.expectedFollowUpAt !== (current?.toISOString() ?? null)) {
        throw new AppApiError("This reminder changed. Refresh before editing it.", 409);
      }
      const value = payload.nextFollowUpAt === null ? null : new Date(payload.nextFollowUpAt);
      if (value && (typeof payload.nextFollowUpAt !== "string" || !Number.isFinite(value.getTime()))) {
        throw new AppApiError("nextFollowUpAt must be a valid ISO datetime.", 400);
      }
      reminder = editedReminder(lead, value);
      if (reminder && value && ["DNC", "NOT_INTERESTED", "BOOKED"].includes(String(updateData.status ?? lead.status))) {
        throw new AppApiError("This lead is not available for follow-up.", 409);
      }
    }

    if (payload.assignedToUserId !== undefined) {
      if (!canManageAnyOrgJobs(actor)) {
        throw new AppApiError("Only owners/admins/internal users can reassign leads.", 403);
      }

      const assignedToUserId = payload.assignedToUserId || null;
      if (assignedToUserId) {
        const assignedUserIds = await resolveWorkspaceUserIds({
          organizationId: lead.orgId,
          requestedUserIds: [assignedToUserId],
          includeInternal: true,
        });
        if (assignedUserIds.length !== 1) {
          throw new AppApiError("Assigned user is invalid for this organization.", 400);
        }
      }

      updateData.assignedToUserId = assignedToUserId;
    }

    if (payload.customerId !== undefined) {
      const customerId = payload.customerId || null;
      if (customerId) {
        const customer = await prisma.customer.findFirst({
          where: {
            id: customerId,
            orgId: lead.orgId,
          },
          select: { id: true },
        });
        if (!customer) {
          throw new AppApiError("Customer is invalid for this organization.", 400);
        }
      }
      updateData.customerId = customerId;
    }

    const attributionFieldsTouched =
      payload.sourceType !== undefined ||
      payload.sourceDetail !== undefined ||
      payload.attributionLocked !== undefined ||
      payload.commissionEligible !== undefined;

    if (attributionFieldsTouched && !actor.internalUser) {
      throw new AppApiError("Only internal users can edit attribution and commission fields.", 403);
    }

    if (payload.sourceType !== undefined) {
      const sourceType = parseSourceType(payload.sourceType);
      if (!sourceType) {
        throw new AppApiError("Invalid sourceType value.", 400);
      }
      updateData.sourceType = sourceType;
    }

    if (payload.sourceDetail !== undefined) {
      if (payload.sourceDetail && payload.sourceDetail.length > 2000) {
        throw new AppApiError("sourceDetail must be 2000 characters or less.", 400);
      }
      updateData.sourceDetail = payload.sourceDetail?.trim() || null;
    }

    if (payload.attributionLocked !== undefined) {
      updateData.attributionLocked = Boolean(payload.attributionLocked);
    }

    if (payload.commissionEligible !== undefined) {
      updateData.commissionEligible = Boolean(payload.commissionEligible);
    }

    if (!reminder && Object.keys(updateData).length === 0) {
      throw new AppApiError("No valid fields to update.", 400);
    }

    const addingPhone = typeof updateData.phoneE164 === "string" && lead.phoneE164 === null;
    const requireEmpty = req.headers.get("X-TieGui-Add-Phone") === "1";
    if (requireEmpty && !addingPhone) {
      throw new AppApiError("A phone number was already added. Refresh this lead.", 409);
    }
    const updated = await prisma.$transaction(async tx => {
      if (reminder) {
        const changed = await tx.lead.updateMany({
          where: {
            id: lead.id, orgId: lead.orgId, deletedAt: null, status: lead.status, ...reminder.where,
            events: { none: { orgId: lead.orgId, type: { in: bookingEventTypes }, status: { in: activeBookingEventStatuses } } },
          },
          data: reminder.data,
        });
        if (!changed.count) throw new AppApiError("This reminder changed. Refresh and try again.", 409);
      }
      if (addingPhone) {
        const claimed = await tx.lead.updateMany({
          where: { id: lead.id, orgId: lead.orgId, deletedAt: null, phoneE164: null },
          data: { phoneE164: String(updateData.phoneE164) },
        });
        if (!claimed.count) throw new AppApiError("This lead changed. Refresh and try again.", 409);
      }
      const saved = await tx.lead.update({
        where: { id: lead.id, orgId: lead.orgId },
        data: updateData,
        select: {
          id: true,
          orgId: true,
          customerId: true,
          assignedToUserId: true,
          contactName: true,
          businessName: true,
          phoneE164: true,
          city: true,
          businessType: true,
          status: true,
          priority: true,
          notes: true,
          estimatedRevenueCents: true,
          sourceType: true,
          sourceDetail: true,
          attributionLocked: true,
          commissionEligible: true,
          nextFollowUpAt: true,
          manualFollowUpAt: true,
          updatedAt: true,
          events: {
            where: {
              type: {
                in: ["JOB", "ESTIMATE"],
              },
            },
            select: {
              id: true,
              jobId: true,
              type: true,
              status: true,
              startAt: true,
              endAt: true,
              createdAt: true,
              updatedAt: true,
            },
            take: 12,
          },
        },
      });
      if (addingPhone && saved.phoneE164) {
        // Only fill missing contact details on this lead's own records.
        // Never merge by number, overwrite a different number, or change consent.
        if (saved.customerId && saved.customerId === lead.customerId) {
          await tx.customer.updateMany({
            where: {
              id: saved.customerId, orgId: lead.orgId, phoneE164: null,
              leads: { none: { id: { not: lead.id } } },
            },
            data: { phoneE164: saved.phoneE164 },
          });
        }
        await tx.job.updateMany({
          where: { orgId: lead.orgId, leadId: lead.id, phone: null },
          data: { phone: saved.phoneE164 },
        });
      }
      return saved;
    });

    const { events, ...leadResponse } = updated;
    const bookingProjection = deriveLeadBookingProjection({
      leadStatus: updated.status,
      events,
    });

    return NextResponse.json({
      ok: true,
      lead: {
        ...leadResponse,
        status: bookingProjection.derivedLeadStatus,
        nextFollowUpAt: bookingProjection.hasActiveBooking ? null : updated.manualFollowUpAt ?? updated.nextFollowUpAt,
        manualFollowUpAt: bookingProjection.hasActiveBooking ? null : updated.manualFollowUpAt,
      },
    });
  } catch (error) {
    if (error instanceof AppApiError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    }

    return NextResponse.json({ ok: false, error: "Failed to update lead." }, { status: 500 });
  }
}
