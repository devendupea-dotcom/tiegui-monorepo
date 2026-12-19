import { NextResponse } from "next/server";
import { AppApiError } from "@/lib/app-api-permissions";
import { sendJobEstimate } from "@/lib/job-estimate-delivery";
import { requireJobScopeAccess } from "@/lib/job-scope-store";
import { capturePortalError } from "@/lib/telemetry";
import { getBaseUrlFromRequest } from "@/lib/urls";

export const runtime = "nodejs";
export const maxDuration = 30;

export async function POST(
  req: Request,
  { params }: { params: Promise<{ jobId: string; estimateId: string }> },
) {
  const { jobId, estimateId } = await params;
  try {
    const { job, actorId } = await requireJobScopeAccess(jobId);
    const body = await req.json().catch(() => null);
    const result = await sendJobEstimate({
      orgId: job.orgId,
      jobId,
      leadId: job.leadId,
      estimateId,
      actorId,
      baseUrl: getBaseUrlFromRequest(req),
      recipientEmail: body?.recipientEmail,
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    if (!(error instanceof AppApiError)) {
      await capturePortalError(error, {
        route: "POST job estimate email",
        jobId,
        estimateId,
      });
    }
    return NextResponse.json(
      {
        ok: false,
        error:
          error instanceof AppApiError
            ? error.message
            : "Couldn't confirm the email. Check this job and try again if the estimate is still a draft.",
      },
      { status: error instanceof AppApiError ? error.status : 500 },
    );
  }
}
