import { NextResponse } from "next/server";
import { AppApiError, assertCanMutateLeadJob, canManageAnyOrgJobs, requireAppApiActor, resolveActorOrgId } from "@/lib/app-api-permissions";
import { activeBookingEventStatuses, bookingEventTypes } from "@/lib/booking-read-model";
import { workerLeadScope } from "@/lib/job-worker-scope";
import { prisma } from "@/lib/prisma";

function timestamp(value: unknown) {
  if (typeof value !== "string") return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString() === value ? date : null;
}

export async function POST(req: Request, context: { params: Promise<{ leadId: string }> }) {
  try {
    const actor = await requireAppApiActor();
    const { leadId } = await context.params;
    const input = await req.json().catch(() => null);
    const requestedOrgId = typeof input?.orgId === "string" ? input.orgId.trim() : "";
    const expectedAt = timestamp(input?.expectedAt);
    if (!requestedOrgId || !expectedAt || !["done", "snooze"].includes(input?.action)) {
      throw new AppApiError("Choose a reminder and an action.", 400);
    }
    const until = input.action === "snooze" ? timestamp(input.until) : null;
    if (input.action === "snooze" && (!until || until.getTime() <= Date.now() || until <= expectedAt)) {
      throw new AppApiError("Choose a later time for the reminder.", 400);
    }
    const orgId = await resolveActorOrgId({ actor, requestedOrgId });
    await assertCanMutateLeadJob({ actor, orgId, leadId });

    // Compare and update in one statement. A stale tab must not clear another
    // person's newer reminder, or change a lead that has since been booked.
    const changed = await prisma.lead.updateMany({
      where: {
        ...(canManageAnyOrgJobs(actor) ? { orgId } : workerLeadScope(orgId, actor.id)),
        id: leadId,
        deletedAt: null,
        manualFollowUpAt: expectedAt,
        status: { notIn: ["DNC", "NOT_INTERESTED", "BOOKED"] },
        events: { none: { orgId, type: { in: bookingEventTypes }, status: { in: activeBookingEventStatuses } } },
      },
      data: { manualFollowUpAt: until },
    });
    if (!changed.count) throw new AppApiError("This reminder changed. Refresh and review it first.", 409);
    return NextResponse.json({ ok: true, manualFollowUpAt: until?.toISOString() ?? null });
  } catch (error) {
    if (error instanceof AppApiError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    }
    return NextResponse.json({ ok: false, error: "Could not update the reminder." }, { status: 500 });
  }
}
