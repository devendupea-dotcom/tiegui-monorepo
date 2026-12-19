import "server-only";

import type { Prisma } from "@prisma/client";
import { AppApiError } from "@/lib/app-api-permissions";
import { leadPhotoSelect } from "@/lib/lead-photos";
import { prisma } from "@/lib/prisma";

export type VisitPhotoStage = "before" | "after";
type VisitRef = { orgId: string; jobId: string; eventId: string };
type VisitPhotoRef = VisitRef & { stage: VisitPhotoStage };

const eventSelect = {
  status: true,
  leadId: true,
  assignedToUserId: true,
  workerAssignments: { select: { workerUserId: true } },
  job: { select: { status: true, leadId: true } },
} satisfies Prisma.EventSelect;

export async function getVisitPhotoTarget(
  input: VisitRef & { workerId?: string },
  db: Prisma.TransactionClient = prisma,
) {
  const visit = await db.event.findFirst({
    where: {
      id: input.eventId,
      orgId: input.orgId,
      jobId: input.jobId,
      type: "JOB",
    },
    select: eventSelect,
  });
  if (!visit?.job)
    throw new AppApiError("Work visit not found on this job.", 404);
  if (
    input.workerId &&
    visit.assignedToUserId !== input.workerId &&
    !visit.workerAssignments.some(
      ({ workerUserId }) => workerUserId === input.workerId,
    )
  ) {
    throw new AppApiError(
      "Only the assigned crew can add photos to this visit.",
      403,
    );
  }
  const leadId = visit.job.leadId || visit.leadId;
  if (!leadId)
    throw new AppApiError(
      "Link a lead to this job before taking visit photos.",
      409,
    );
  return {
    leadId,
    canAdd:
      (visit.status === "IN_PROGRESS" || visit.status === "ON_SITE") &&
      !["COMPLETED", "CANCELLED", "ON_HOLD"].includes(visit.job.status),
  };
}

function visitPhotoWhere(input: VisitPhotoRef): Prisma.JobEventWhereInput {
  return {
    orgId: input.orgId,
    jobId: input.jobId,
    eventType: "JOB_UPDATED",
    AND: [
      { metadata: { path: ["kind"], equals: "visit_photo" } },
      { metadata: { path: ["eventId"], equals: input.eventId } },
      { metadata: { path: ["stage"], equals: input.stage } },
    ],
  };
}

function readPhotoId(metadata: Prisma.JsonValue | null) {
  return metadata &&
    typeof metadata === "object" &&
    "leadPhotoId" in metadata &&
    typeof metadata.leadPhotoId === "string"
    ? metadata.leadPhotoId
    : null;
}

export async function getVisitPhotoReplay(
  input: VisitPhotoRef & { uploadKey: string },
  db: Prisma.TransactionClient = prisma,
) {
  const result = await db.jobEvent.findFirst({
    where: {
      ...visitPhotoWhere(input),
      metadata: { path: ["uploadKey"], equals: input.uploadKey },
    },
    select: { metadata: true },
  });
  return readPhotoId(result?.metadata ?? null);
}

export async function getVisitStagePhotos(
  input: VisitPhotoRef & { leadId: string },
) {
  const entries = await prisma.jobEvent.findMany({
    where: visitPhotoWhere(input),
    select: { metadata: true },
    orderBy: { createdAt: "desc" },
    take: 8,
  });
  const ids = entries
    .map(({ metadata }) => readPhotoId(metadata))
    .filter((id): id is string => Boolean(id));
  return ids.length
    ? prisma.leadPhoto.findMany({
        where: { id: { in: ids }, orgId: input.orgId, leadId: input.leadId },
        select: leadPhotoSelect,
        orderBy: { createdAt: "desc" },
      })
    : [];
}

export async function saveVisitPhoto(
  input: VisitPhotoRef & {
    actorId: string;
    workerId?: string;
    uploadKey: string;
    photo: Prisma.LeadPhotoUncheckedCreateInput;
  },
) {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Job" WHERE id = ${input.jobId} AND "orgId" = ${input.orgId} FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM "Event" WHERE id = ${input.eventId} AND "orgId" = ${input.orgId} AND "jobId" = ${input.jobId} FOR UPDATE`;
    const target = await getVisitPhotoTarget(input, tx);
    const savedId = await getVisitPhotoReplay(input, tx);
    if (savedId) return savedId;
    if (!target.canAdd || input.photo.leadId !== target.leadId) {
      throw new AppApiError(
        "This visit changed. Refresh the job before adding more photos.",
        409,
      );
    }
    const photo = await tx.leadPhoto.create({
      data: input.photo,
      select: { id: true },
    });
    await tx.jobEvent.create({
      data: {
        orgId: input.orgId,
        jobId: input.jobId,
        actorUserId: input.actorId,
        eventType: "JOB_UPDATED",
        metadata: {
          kind: "visit_photo",
          eventId: input.eventId,
          stage: input.stage,
          leadPhotoId: photo.id,
          uploadKey: input.uploadKey,
        },
      },
    });
    return photo.id;
  });
}
