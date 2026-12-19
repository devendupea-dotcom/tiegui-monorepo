import { NextResponse } from "next/server";
import { AppApiError } from "@/lib/app-api-permissions";
import {
  createJobScopeEstimate,
  jobScopeEstimateHref,
} from "@/lib/job-scope-estimate";
import { requireJobScopeAccess } from "@/lib/job-scope-store";
import { capturePortalError } from "@/lib/telemetry";

export const runtime = "nodejs";

export async function POST(
  req: Request,
  { params }: { params: Promise<{ jobId: string }> },
) {
  const { jobId } = await params;
  try {
    const { job, actorId } = await requireJobScopeAccess(jobId);
    const body = await req.json().catch(() => null);
    const scopeDraftId = body?.scopeDraftId;
    if (
      typeof scopeDraftId !== "string" ||
      !scopeDraftId.trim() ||
      scopeDraftId.length > 128
    ) {
      throw new AppApiError(
        "Save the reviewed scope before creating an estimate.",
        400,
      );
    }
    const estimate = await createJobScopeEstimate({
      orgId: job.orgId,
      jobId: job.id,
      leadId: job.leadId,
      actorId,
      scopeDraftId,
    });
    return NextResponse.json({
      ok: true,
      estimateId: estimate.id,
      redirectTo: jobScopeEstimateHref({
        estimateId: estimate.id,
        orgId: job.orgId,
      }),
    });
  } catch (error) {
    if (!(error instanceof AppApiError)) {
      await capturePortalError(error, {
        route: "POST job scope estimate",
        jobId,
      });
    }
    return NextResponse.json(
      {
        ok: false,
        error:
          error instanceof AppApiError
            ? error.message
            : "Couldn't create an estimate. Your reviewed scope is saved. Try again.",
      },
      { status: error instanceof AppApiError ? error.status : 500 },
    );
  }
}
