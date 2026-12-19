import { NextResponse } from "next/server";
import { AppApiError } from "@/lib/app-api-permissions";
import {
  journeyVideoUrl,
  notifyJourneyUpdate,
  parseJourneyInput,
  writeJourneyUpdate,
} from "@/lib/buyer-journey";
import { resolveBuyerProjectLink } from "@/lib/buyer-projects";
import { privateJourneyVideoResponse } from "@/lib/buyer-journey-video";
import { checkSlidingWindowLimit } from "@/lib/rate-limit";
import { capturePortalError } from "@/lib/telemetry";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Context = { params: Promise<{ token: string }> };
const headers = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
};

function replyError(error: unknown) {
  return NextResponse.json(
    {
      ok: false,
      error:
        error instanceof AppApiError
          ? error.message
          : "This project request could not be completed.",
    },
    { status: error instanceof AppApiError ? error.status : 500, headers },
  );
}

async function respondWithVideo(
  request: Request,
  props: Context,
  head = false,
) {
  try {
    const project = await resolveBuyerProjectLink((await props.params).token);
    const updateId = new URL(request.url).searchParams.get("video");
    if (!updateId) throw new AppApiError("Video not found.", 404);
    const privateVideo = await privateJourneyVideoResponse(
      project.id,
      updateId,
      request.headers.get("range"),
      head,
    );
    if (privateVideo) return privateVideo;
    return NextResponse.redirect(await journeyVideoUrl(project, updateId), {
      headers,
    });
  } catch (error) {
    return replyError(error);
  }
}

export const GET = (request: Request, props: Context) =>
  respondWithVideo(request, props);
export const HEAD = (request: Request, props: Context) =>
  respondWithVideo(request, props, true);

export async function POST(request: Request, props: Context) {
  try {
    const project = await resolveBuyerProjectLink((await props.params).token);
    const limit = await checkSlidingWindowLimit({
      identifier: project.id,
      prefix: "rl:buyer-journey",
      limit: 10,
      windowSeconds: 3600,
    });
    if (!limit.ok)
      throw new AppApiError("Too many updates. Try again later.", 429);
    const input = await request.json().catch(() => null);
    if (!input || typeof input !== "object" || Array.isArray(input))
      throw new AppApiError("Invalid project update.", 400);
    const update = parseJourneyInput(input);
    const result = await writeJourneyUpdate({
      projectId: project.id,
      update,
      author: project.buyerName,
      kind: "BUYER",
    });
    const emailState = await notifyJourneyUpdate(project, result.row).catch(
      () => "FAILED",
    );
    return NextResponse.json(
      { ok: true, emailState: emailState ?? result.row.emailState },
      { headers },
    );
  } catch (error) {
    if (!(error instanceof AppApiError))
      await capturePortalError(error, {
        route: "POST /api/buyer-journey/[token]",
      });
    return replyError(error);
  }
}
