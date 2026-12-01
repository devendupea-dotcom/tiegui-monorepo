import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  AppApiError,
  assertOrgWriteAccess,
  assertOperationalJobAccess,
  canManageAnyOrgJobs,
  requireAppApiActor,
} from "@/lib/app-api-permissions";
import { updateOperationalJobVisit } from "@/lib/operational-job-visit";
import { updateJobRecordStatus } from "@/lib/job-records-store";
import { capturePortalError } from "@/lib/telemetry";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{
    jobId: string;
  }>;
};

type UpdateOperationalStatusPayload = {
  status?: unknown;
  action?: unknown;
  eventId?: unknown;
};

async function getScopedJobOrThrow(jobId: string) {
  const job = await prisma.job.findUnique({
    where: { id: jobId },
    select: {
      id: true,
      orgId: true,
    },
  });

  if (!job) {
    throw new AppApiError("Job not found.", 404);
  }

  return job;
}

export async function PATCH(req: Request, props: RouteContext) {
  const params = await props.params;
  try {
    const actor = await requireAppApiActor();
    const scoped = await getScopedJobOrThrow(params.jobId);

    assertOrgWriteAccess(actor, scoped.orgId);

    const payload = (await req.json().catch(() => null)) as UpdateOperationalStatusPayload | null;
    if (payload?.action !== undefined) {
      if (payload.action !== "start-visit" && payload.action !== "finish-visit") {
        throw new AppApiError("Unknown visit action.", 400);
      }
      if (typeof payload.eventId !== "string" || !payload.eventId || payload.eventId.length > 128) {
        throw new AppApiError("Choose a work visit to update.", 400);
      }
      const orgAccess = actor.accessibleOrgs.find(({ orgId }) => orgId === scoped.orgId);
      const canManage = canManageAnyOrgJobs({
        ...actor,
        calendarAccessRole: orgAccess?.effectiveOrgRole ?? actor.calendarAccessRole,
      });
      await updateOperationalJobVisit({
        orgId: scoped.orgId, jobId: scoped.id, actorId: actor.id,
        action: payload.action, eventId: payload.eventId, workerId: canManage ? undefined : actor.id,
      });
      return NextResponse.json({ ok: true });
    }

    await assertOperationalJobAccess({ actor, orgId: scoped.orgId, jobId: scoped.id, write: true });
    const job = await updateJobRecordStatus({
      orgId: scoped.orgId,
      actorId: actor.id,
      jobId: scoped.id,
      status: payload?.status,
    });

    return NextResponse.json({
      ok: true,
      job,
    });
  } catch (error) {
    await capturePortalError(error, {
      route: "PATCH /api/jobs/[jobId]/operational-status",
      jobId: params.jobId,
    });

    if (error instanceof AppApiError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    }

    const message = error instanceof Error ? error.message : "Failed to update operational job status.";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
