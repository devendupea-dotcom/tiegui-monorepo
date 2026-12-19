import { NextResponse } from "next/server";
import {
  AppApiError,
  assertOrgWriteAccess,
  canManageAnyOrgJobs,
  requireAppApiActor,
} from "@/lib/app-api-permissions";
import { normalizeClientMutationIdempotencyKey } from "@/lib/client-mutation-receipts";
import {
  getVisitPhotoReplay,
  getVisitPhotoTarget,
  saveVisitPhoto,
} from "@/lib/job-visit-photos";
import { prepareLeadPhoto } from "@/lib/lead-photos";
import { prisma } from "@/lib/prisma";
import { capturePortalError } from "@/lib/telemetry";

export const runtime = "nodejs";

export async function POST(
  req: Request,
  {
    params,
  }: { params: Promise<{ jobId: string; eventId: string; stage: string }> },
) {
  const { jobId, eventId, stage } = await params;
  try {
    const actor = await requireAppApiActor();
    const job = await prisma.job.findUnique({
      where: { id: jobId },
      select: { orgId: true },
    });
    if (!job) throw new AppApiError("Job not found.", 404);
    assertOrgWriteAccess(actor, job.orgId);
    if (stage !== "before" && stage !== "after")
      throw new AppApiError(
        "Choose Before or After for this visit photo.",
        400,
      );
    const uploadKey = normalizeClientMutationIdempotencyKey(
      req.headers.get("Idempotency-Key"),
    );
    if (!uploadKey)
      throw new AppApiError("Select the photo again before uploading.", 400);
    const access = actor.accessibleOrgs.find(
      ({ orgId }) => orgId === job.orgId,
    );
    const canManage = canManageAnyOrgJobs({
      ...actor,
      calendarAccessRole: access?.effectiveOrgRole ?? actor.calendarAccessRole,
    });
    const input = {
      jobId,
      eventId,
      orgId: job.orgId,
      workerId: canManage ? undefined : actor.id,
      stage,
      uploadKey,
    } as const;
    const target = await getVisitPhotoTarget(input);
    const savedId = await getVisitPhotoReplay(input);
    if (savedId) return NextResponse.json({ ok: true, photoId: savedId });
    if (!target.canAdd)
      throw new AppApiError(
        "Start this visit before adding Before or After photos.",
        409,
      );
    const photo = await prepareLeadPhoto({
      req,
      orgId: job.orgId,
      leadId: target.leadId,
      actorId: actor.id,
      verifyStoredPhoto: true,
    });
    const photoId = await saveVisitPhoto({
      ...input,
      actorId: actor.id,
      photo,
    });
    return NextResponse.json({ ok: true, photoId });
  } catch (error) {
    if (!(error instanceof AppApiError))
      await capturePortalError(error, {
        route: "POST visit photo",
        jobId,
        eventId,
      });
    return NextResponse.json(
      {
        ok: false,
        error:
          error instanceof AppApiError
            ? error.message
            : "Couldn't save the photo. Try the upload again.",
      },
      { status: error instanceof AppApiError ? error.status : 500 },
    );
  }
}
