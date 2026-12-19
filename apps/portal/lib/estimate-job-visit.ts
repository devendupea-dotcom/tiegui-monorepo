import "server-only";

import type { Prisma } from "@prisma/client";
import { AppApiError } from "@/lib/app-api-permissions";
import { activeBookingEventStatuses } from "@/lib/booking-read-model";
import {
  detectWorkerConflicts,
  getOrgCalendarSettings,
} from "@/lib/calendar/availability";
import {
  addDuration,
  parseIsoDateOnly,
  toUtcFromLocalDateTime,
  zonedDateString,
  zonedTimeString,
} from "@/lib/calendar/dates";
import { parseDispatchDateKey } from "@/lib/dispatch";
import { syncLeadBookingState } from "@/lib/lead-booking";

export type EstimateJobVisit = {
  date: string;
  time: string;
  durationMinutes: number;
  workerId: string;
};

export function parseEstimateJobVisit(value: unknown): EstimateJobVisit {
  if (!value || typeof value !== "object") {
    throw new AppApiError("Choose a date and time for the first visit.", 400);
  }
  const { date, time, durationMinutes, workerId } = value as Record<
    string,
    unknown
  >;
  if (
    typeof date !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    !parseIsoDateOnly(date) ||
    typeof time !== "string" ||
    !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time) ||
    typeof durationMinutes !== "number" ||
    !Number.isInteger(durationMinutes) ||
    durationMinutes < 15 ||
    durationMinutes > 720 ||
    typeof workerId !== "string" ||
    !workerId.trim() ||
    workerId.length > 128
  ) {
    throw new AppApiError(
      "Choose a valid date, time, duration, and assignee.",
      400,
    );
  }
  return { date, time, durationMinutes, workerId: workerId.trim() };
}

export async function bookEstimateJobVisit(
  tx: Prisma.TransactionClient,
  input: {
    orgId: string;
    jobId: string;
    leadId: string;
    customerId: string;
    actorId: string;
    title: string;
    description: string | null;
    customerName: string;
    address: string;
    visit: EstimateJobVisit;
  },
) {
  const { orgId, jobId, visit } = input;
  // Serialize visits for this job and competing estimate handoffs for this worker.
  await tx.$queryRaw`SELECT id FROM "Job" WHERE id = ${jobId} AND "orgId" = ${orgId} FOR UPDATE`;
  await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${`calendar-worker:${orgId}:${visit.workerId}`})::bigint)`;
  const { calendarTimezone: timeZone } = await getOrgCalendarSettings(
    orgId,
    tx,
  );
  const startAt = toUtcFromLocalDateTime({
    date: visit.date,
    time: visit.time,
    timeZone,
  });
  if (
    Number.isNaN(startAt.getTime()) ||
    zonedDateString(startAt, timeZone) !== visit.date ||
    zonedTimeString(startAt, timeZone) !== visit.time
  ) {
    throw new AppApiError(
      "That time does not exist in your calendar time zone.",
      400,
    );
  }
  const endAt = addDuration(startAt, visit.durationMinutes);
  const now = new Date();
  const matching = await tx.event.findFirst({
    where: {
      orgId,
      jobId,
      type: "JOB",
      status: { in: activeBookingEventStatuses },
      OR: [{ endAt: { gte: now } }, { startAt: { gte: now } }],
    },
    orderBy: { startAt: "asc" },
    select: { id: true, startAt: true, endAt: true, assignedToUserId: true },
  });
  if (matching) {
    if (
      matching.startAt.getTime() === startAt.getTime() &&
      matching.endAt?.getTime() === endAt.getTime() &&
      matching.assignedToUserId === visit.workerId
    ) {
      return { eventId: matching.id, date: visit.date, created: false };
    }
    throw new AppApiError(
      "This job already has an upcoming visit. Open the job to change it in the calendar.",
      409,
    );
  }
  if (startAt <= now) {
    throw new AppApiError("Choose a start time in the future.", 400);
  }
  const conflicts = await detectWorkerConflicts({
    orgId,
    workerUserIds: [visit.workerId],
    startAtUtc: startAt,
    endAtUtc: endAt,
    includeEvents: true,
    db: tx,
  });
  if (conflicts.length) {
    throw new AppApiError(
      "That time is blocked on the assignee’s calendar. Choose another time or assignee.",
      409,
    );
  }

  const event = await tx.event.create({
    data: {
      orgId,
      jobId,
      leadId: input.leadId,
      customerId: input.customerId,
      type: "JOB",
      title: input.title,
      description: input.description,
      customerName: input.customerName,
      addressLine: input.address || null,
      startAt,
      endAt,
      assignedToUserId: visit.workerId,
      createdByUserId: input.actorId,
      workerAssignments: { create: { orgId, workerUserId: visit.workerId } },
    },
    select: { id: true },
  });
  await tx.job.update({
    where: { id: jobId },
    data: {
      status: "SCHEDULED",
      dispatchStatus: "SCHEDULED",
      scheduledDate: parseDispatchDateKey(visit.date),
      scheduledStartTime: visit.time,
      scheduledEndTime: zonedTimeString(endAt, timeZone),
    },
  });
  await syncLeadBookingState(tx, {
    orgId,
    leadId: input.leadId,
    eventId: event.id,
    type: "JOB",
    status: "SCHEDULED",
    startAt,
    endAt,
    persistJobChanges: false,
  });
  return { eventId: event.id, date: visit.date, created: true };
}
