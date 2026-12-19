import { NextResponse } from "next/server";
import {
  AppApiError,
  assertOrgWriteAccess,
  canManageAnyOrgJobs,
  requireAppApiActor,
} from "@/lib/app-api-permissions";
import {
  createJourneyUpload,
  finalizeJourneyUpload,
  notifyJourneyUpdate,
  parseJourneyInput,
  writeJourneyUpdate,
} from "@/lib/buyer-journey";
import {
  preparePrivateJourneyVideo,
  savePrivateJourneyVideoPart,
  sealPrivateJourneyVideo,
  useDatabaseJourneyVideo,
} from "@/lib/buyer-journey-video";
import { prisma } from "@/lib/prisma";
import { capturePortalError } from "@/lib/telemetry";

export const runtime = "nodejs";
export const maxDuration = 60;

type Context = { params: Promise<{ buyerProjectId: string }> };

async function requireStaff(props: Context) {
  const actor = await requireAppApiActor();
  const { buyerProjectId } = await props.params;
  const project = await prisma.buyerProject.findUnique({
    where: { id: buyerProjectId },
    include: { org: { select: { portalVertical: true, name: true } } },
  });
  if (!project || project.org.portalVertical !== "HOMEBUILDER")
    throw new AppApiError("Project not found.", 404);
  assertOrgWriteAccess(actor, project.orgId);
  if (!canManageAnyOrgJobs(actor))
    throw new AppApiError(
      "Only workspace owners and admins can update the journey.",
      403,
    );
  return { actor, project };
}

export async function PUT(request: Request, props: Context) {
  try {
    const { project } = await requireStaff(props);
    if (!useDatabaseJourneyVideo(project.orgId))
      throw new AppApiError("Private clip upload isn't available here.", 404);
    const query = new URL(request.url).searchParams;
    await savePrivateJourneyVideoPart(
      project.id,
      query.get("upload"),
      query.get("part"),
      Buffer.from(await request.arrayBuffer()),
    );
    return NextResponse.json({ ok: true });
  } catch (error) {
    return responseError(error, "PUT");
  }
}

export async function POST(request: Request, props: Context) {
  try {
    const { actor, project } = await requireStaff(props);
    const databaseVideo = useDatabaseJourneyVideo(project.orgId);
    const input = await request.json().catch(() => null);
    if (!input || typeof input !== "object" || Array.isArray(input))
      throw new AppApiError("Invalid project update.", 400);
    if (input.action === "upload")
      return NextResponse.json({
        ok: true,
        ...(databaseVideo
          ? await preparePrivateJourneyVideo(project, input)
          : await createJourneyUpload(project, input)),
      });
    const update = parseJourneyInput(input);
    const staff = await prisma.user.findUnique({
      where: { id: actor.id },
      select: { name: true, email: true },
    });
    const existing = await prisma.buyerJourneyUpdate.findUnique({
      where: { id: update.id },
      select: { id: true },
    });
    const result = await writeJourneyUpdate({
      projectId: project.id,
      update,
      author: staff?.name?.trim() || staff?.email || "Project team",
      kind: "STAFF",
      advance: input.advance === true,
      reviewId: typeof input.reviewId === "string" ? input.reviewId : undefined,
      video:
        input.video === true && !existing
          ? databaseVideo
            ? await sealPrivateJourneyVideo(project.id, update.id)
            : await finalizeJourneyUpload(project, update.id)
          : undefined,
    });
    const emailState = await notifyJourneyUpdate(
      project,
      result.row,
      actor.id,
    ).catch(() => "FAILED");
    return NextResponse.json({
      ok: true,
      emailState: emailState ?? result.row.emailState,
    });
  } catch (error) {
    return responseError(error, "POST");
  }
}

async function responseError(error: unknown, method: "PUT" | "POST") {
  if (error instanceof AppApiError)
    return NextResponse.json(
      { ok: false, error: error.message },
      { status: error.status },
    );
  await capturePortalError(error, {
    route: `${method} /api/buyer-projects/[buyerProjectId]/journey`,
  });
  return NextResponse.json(
    {
      ok: false,
      error: "Could not save the project update. Please try again.",
    },
    { status: 500 },
  );
}
