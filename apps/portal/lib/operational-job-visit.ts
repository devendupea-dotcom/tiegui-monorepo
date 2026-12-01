import "server-only";

import { AppApiError } from "@/lib/app-api-permissions";
import {
  activeBookingEventStatuses,
  selectPrimaryBookingEvent,
} from "@/lib/booking-read-model";
import { enqueueGoogleSyncJob } from "@/lib/integrations/google-sync";
import { syncLeadBookingState } from "@/lib/lead-booking";
import { prisma } from "@/lib/prisma";

export async function updateOperationalJobVisit(input: {
  orgId: string;
  jobId: string;
  actorId: string;
  eventId: string;
  action: "start-visit" | "finish-visit";
  workerId?: string;
}) {
  const finishing = input.action === "finish-visit";
  const result = await prisma.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Job" WHERE id = ${input.jobId} AND "orgId" = ${input.orgId} FOR UPDATE`;
      const job = await tx.job.findFirst({
        where: { id: input.jobId, orgId: input.orgId },
        select: {
          id: true,
          status: true,
          leadId: true,
          calendarEvents: {
            where: {
              orgId: input.orgId,
              type: "JOB",
              OR: [
                { id: input.eventId },
                { status: { in: activeBookingEventStatuses } },
              ],
            },
            select: {
              id: true,
              type: true,
              status: true,
              assignedToUserId: true,
              startAt: true,
              endAt: true,
              leadId: true,
              provider: true,
              workerAssignments: { select: { workerUserId: true } },
            },
          },
        },
      });
      if (!job) throw new AppApiError("Job not found.", 404);

      const requested = job.calendarEvents.find(
        ({ id }) => id === input.eventId,
      );
      if (!requested) throw new AppApiError("Work visit not found.", 404);
      if (
        input.workerId &&
        requested.assignedToUserId !== input.workerId &&
        !requested.workerAssignments.some(
          ({ workerUserId }) => workerUserId === input.workerId,
        )
      ) {
        throw new AppApiError(
          "Only an assigned worker can update this visit.",
          403,
        );
      }
      if (finishing && requested.status === "COMPLETED") return null;
      if (
        job.status === "COMPLETED" ||
        job.status === "CANCELLED" ||
        job.status === "ON_HOLD"
      ) {
        throw new AppApiError(
          "This job's current status does not allow a visit update.",
          409,
        );
      }
      const now = new Date();
      const activeVisits = job.calendarEvents.filter(({ status }) =>
        activeBookingEventStatuses.includes(status),
      );
      const started = activeVisits.find(
        (event) => event.status === "IN_PROGRESS" || event.status === "ON_SITE",
      );
      const event = started || selectPrimaryBookingEvent(activeVisits, now);
      if (!event || event.id !== requested.id) {
        throw new AppApiError(
          "This visit changed. Refresh the job to see the next action.",
          409,
        );
      }
      if (
        !finishing &&
        job.status === "IN_PROGRESS" &&
        event.status === "IN_PROGRESS"
      )
        return null;
      if (finishing && !started && job.status !== "IN_PROGRESS") {
        throw new AppApiError("Start this visit before finishing it.", 409);
      }
      const hasAnotherVisit =
        finishing &&
        activeVisits.some(
          (candidate) =>
            candidate.id !== event.id &&
            (candidate.endAt ?? candidate.startAt) >= now,
        );
      const jobStatus = finishing
        ? hasAnotherVisit
          ? "SCHEDULED"
          : "COMPLETED"
        : "IN_PROGRESS";
      const eventStatus = finishing ? "COMPLETED" : "IN_PROGRESS";
      const updated = await tx.event.updateMany({
        where: {
          id: event.id,
          orgId: input.orgId,
          jobId: job.id,
          status: event.status,
        },
        data: { status: eventStatus },
      });
      if (!updated.count)
        throw new AppApiError(
          "The visit changed. Refresh this job and try again.",
          409,
        );

      await tx.job.update({
        where: { id: job.id },
        data: {
          status: jobStatus,
          dispatchStatus: finishing
            ? hasAnotherVisit
              ? "SCHEDULED"
              : "COMPLETED"
            : "ON_SITE",
        },
      });
      if (event.leadId) {
        await syncLeadBookingState(tx, {
          orgId: input.orgId,
          leadId: event.leadId,
          eventId: event.id,
          type: "JOB",
          status: eventStatus,
          startAt: event.startAt,
          endAt: event.endAt,
          persistJobChanges: false,
        });
      }
      await tx.jobEvent.create({
        data: {
          orgId: input.orgId,
          jobId: job.id,
          actorUserId: input.actorId,
          eventType: "STATUS_CHANGED",
          fromValue: job.status,
          toValue: jobStatus,
          metadata: {
            statusKind: "job",
            visitAction: input.action,
            eventId: event.id,
          },
        },
      });
      return event;
    },
    { timeout: 15_000 },
  );

  if (result?.provider === "LOCAL" && result.assignedToUserId) {
    await enqueueGoogleSyncJob({
      orgId: input.orgId,
      userId: result.assignedToUserId,
      eventId: result.id,
      action: "UPSERT_EVENT",
    }).catch(() => null);
  }
}
