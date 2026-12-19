import "server-only";

import type { Prisma } from "@prisma/client";
import {
  AppApiError,
  assertCanMutateLeadJob,
  requireAppApiActor,
} from "@/lib/app-api-permissions";
import type { JobScopeDraft } from "@/lib/job-scope-draft";
import { readJobScopeDraft } from "@/lib/job-scope-draft";
import { prisma } from "@/lib/prisma";

export async function requireJobScopeAccess(jobId: string) {
  const actor = await requireAppApiActor();
  const job = await prisma.job.findUnique({
    where: { id: jobId },
    select: {
      id: true,
      orgId: true,
      leadId: true,
      serviceType: true,
      projectType: true,
      notes: true,
    },
  });
  if (!job) throw new AppApiError("Job not found.", 404);
  const access = actor.accessibleOrgs.find(({ orgId }) => orgId === job.orgId);
  const scopedActor = {
    ...actor,
    calendarAccessRole: access?.effectiveOrgRole ?? actor.calendarAccessRole,
  };
  if (!job.leadId)
    throw new AppApiError(
      "Link a lead to this job to use its site photos.",
      400,
    );
  await assertCanMutateLeadJob({
    actor: scopedActor,
    orgId: job.orgId,
    leadId: job.leadId,
  });
  return { job: { ...job, leadId: job.leadId }, actorId: actor.id };
}

export async function lockJobScopeRecord(
  tx: Prisma.TransactionClient,
  { orgId, jobId }: { orgId: string; jobId: string },
) {
  const locked = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM "Job" WHERE id = ${jobId} AND "orgId" = ${orgId} FOR UPDATE
  `;
  if (!locked.length) throw new AppApiError("Job not found.", 404);
}

export async function getSavedJobScopeDraft(
  input: { orgId: string; jobId: string },
  db: Prisma.TransactionClient = prisma,
) {
  const event = await db.jobEvent.findFirst({
    where: {
      orgId: input.orgId,
      jobId: input.jobId,
      eventType: "JOB_UPDATED",
      metadata: { path: ["kind"], equals: "reviewed_job_scope" },
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { id: true, metadata: true },
  });
  if (
    !event?.metadata ||
    typeof event.metadata !== "object" ||
    !("draft" in event.metadata)
  )
    return null;
  const draft = readJobScopeDraft(event.metadata.draft);
  return draft ? { ...draft, id: event.id } : null;
}

export async function saveJobScopeDraft(input: {
  orgId: string;
  jobId: string;
  actorId: string;
  baseDraftId: string | null;
  draft: JobScopeDraft;
}) {
  return prisma.$transaction(async (tx) => {
    await lockJobScopeRecord(tx, input);
    const latest = await getSavedJobScopeDraft(input, tx);
    if (latest) {
      const { id, ...saved } = latest;
      if (JSON.stringify(saved) === JSON.stringify(input.draft))
        return { ...saved, id };
    }
    if ((latest?.id ?? null) !== input.baseDraftId) {
      throw new AppApiError(
        "This job has a newer saved draft. Keep a copy of your edits, then reload before saving.",
        409,
      );
    }
    const record = await tx.jobEvent.create({
      data: {
        orgId: input.orgId,
        jobId: input.jobId,
        actorUserId: input.actorId,
        eventType: "JOB_UPDATED",
        metadata: { kind: "reviewed_job_scope", draft: input.draft },
      },
      select: { id: true },
    });
    return { ...input.draft, id: record.id };
  });
}
