import { NextResponse } from "next/server";
import { AppApiError } from "@/lib/app-api-permissions";
import { requireJobScopeAccess } from "@/lib/job-scope-store";
import { sendJobVisitConfirmation } from "@/lib/job-visit-confirmation";
import { capturePortalError } from "@/lib/telemetry";

export const runtime = "nodejs";
export const maxDuration = 30;

export async function POST(
  req: Request,
  { params }: { params: Promise<{ jobId: string; eventId: string }> },
) {
  const { jobId, eventId } = await params;
  try {
    const { job, actorId } = await requireJobScopeAccess(jobId);
    const body = await req.json().catch(() => null);
    if (
      typeof body?.version !== "string" ||
      !body.version ||
      body.version.length > 100
    ) {
      throw new AppApiError(
        "Reload the job before sending the visit confirmation.",
        400,
      );
    }
    const result = await sendJobVisitConfirmation({
      orgId: job.orgId,
      jobId,
      eventId,
      actorId,
      recipientEmail: body.recipientEmail,
      version: body.version,
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    if (!(error instanceof AppApiError)) {
      await capturePortalError(error, {
        route: "POST job visit confirmation",
        jobId,
        eventId,
      });
    }
    return NextResponse.json(
      {
        ok: false,
        error:
          error instanceof AppApiError
            ? error.message
            : "Couldn't confirm the email. Check this job before trying again.",
      },
      { status: error instanceof AppApiError ? error.status : 500 },
    );
  }
}
