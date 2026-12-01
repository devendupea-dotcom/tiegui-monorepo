import "server-only";

import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { AppApiError } from "@/lib/app-api-permissions";
import { getOrgCalendarSettings } from "@/lib/calendar/availability";
import { isEmailDeliveryConfigured, sendEmail } from "@/lib/mailer";
import { prisma } from "@/lib/prisma";

export function getVisitConfirmationVersion(visit: {
  startAt: Date;
  endAt: Date | null;
}) {
  return `${visit.startAt.toISOString()}|${visit.endAt?.toISOString() ?? ""}`;
}

type VisitConfirmationRef = {
  orgId: string;
  jobId: string;
  eventId: string;
  version: string;
};

export async function getJobVisitConfirmation(
  input: VisitConfirmationRef,
  db: Prisma.TransactionClient = prisma,
) {
  const confirmation = await db.jobEvent.findFirst({
    where: {
      orgId: input.orgId,
      jobId: input.jobId,
      eventType: "JOB_UPDATED",
      AND: [
        { metadata: { path: ["kind"], equals: "visit_confirmation" } },
        { metadata: { path: ["eventId"], equals: input.eventId } },
        { metadata: { path: ["version"], equals: input.version } },
      ],
    },
    select: { metadata: true },
    orderBy: { createdAt: "desc" },
  });
  const metadata = confirmation?.metadata;
  return metadata &&
    typeof metadata === "object" &&
    "recipientEmail" in metadata &&
    typeof metadata.recipientEmail === "string"
    ? metadata.recipientEmail
    : null;
}

export async function sendJobVisitConfirmation(
  input: VisitConfirmationRef & { actorId: string; recipientEmail: unknown },
) {
  const to =
    typeof input.recipientEmail === "string" ? input.recipientEmail.trim() : "";
  if (to.length > 320 || !/^[^\s,;<>@]+@[^\s,;<>@]+\.[^\s,;<>@]+$/.test(to)) {
    throw new AppApiError("Enter one valid customer email address.", 400);
  }
  if (!isEmailDeliveryConfigured())
    throw new AppApiError("Confirmation email is unavailable right now.", 503);

  return prisma.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Event" WHERE id = ${input.eventId} AND "orgId" = ${input.orgId} AND "jobId" = ${input.jobId} FOR UPDATE`;
      const visit = await tx.event.findFirst({
        where: {
          id: input.eventId,
          jobId: input.jobId,
          orgId: input.orgId,
          type: "JOB",
        },
        select: {
          startAt: true,
          endAt: true,
          status: true,
          addressLine: true,
          job: { select: { customerName: true, address: true, status: true } },
          org: { select: { name: true, phone: true, email: true } },
        },
      });
      if (!visit?.job)
        throw new AppApiError("Visit not found on this job.", 404);
      if (getVisitConfirmationVersion(visit) !== input.version) {
        throw new AppApiError(
          "The visit time changed. Refresh the job before sending a confirmation.",
          409,
        );
      }
      const sentTo = await getJobVisitConfirmation(input, tx);
      if (sentTo) return { recipientEmail: sentTo };
      if (
        (visit.status !== "SCHEDULED" && visit.status !== "CONFIRMED") ||
        visit.startAt <= new Date() ||
        visit.job.status !== "SCHEDULED"
      ) {
        throw new AppApiError(
          "Only an upcoming scheduled visit can be confirmed by email.",
          409,
        );
      }
      const { calendarTimezone } = await getOrgCalendarSettings(
        input.orgId,
        tx,
      );
      const format = new Intl.DateTimeFormat("en-US", {
        timeZone: calendarTimezone,
        weekday: "long",
        month: "long",
        day: "numeric",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
        timeZoneName: "short",
      });
      const when =
        visit.endAt && visit.endAt > visit.startAt
          ? format.formatRange(visit.startAt, visit.endAt)
          : format.format(visit.startAt);
      const address = visit.addressLine || visit.job.address;
      const subject = `Visit confirmed with ${visit.org.name}`;
      const text = [
        `Hi ${visit.job.customerName || "there"},`,
        "",
        `Your visit with ${visit.org.name} is booked.`,
        "",
        when,
        ...(address ? [`Job site: ${address}`] : []),
        "",
        ...(visit.org.phone || visit.org.email
          ? [
              "If you need to change your visit, contact us at:",
              ...[visit.org.phone, visit.org.email].filter(Boolean),
              "",
            ]
          : []),
        visit.org.name,
      ].join("\n");
      const digest = createHash("sha256")
        .update(
          JSON.stringify([input.eventId, input.version, to, subject, text]),
        )
        .digest("hex");
      await tx.jobEvent.create({
        data: {
          orgId: input.orgId,
          jobId: input.jobId,
          actorUserId: input.actorId,
          eventType: "JOB_UPDATED",
          metadata: {
            kind: "visit_confirmation",
            eventId: input.eventId,
            version: input.version,
            recipientEmail: to,
          },
        },
      });
      try {
        await sendEmail({
          to,
          subject,
          text,
          idempotencyKey: `job-visit-${digest}`,
          timeoutMs: 10_000,
        });
      } catch {
        throw new AppApiError(
          "Email delivery could not be confirmed. The visit is still booked. Try again.",
          502,
        );
      }
      return { recipientEmail: to };
    },
    { maxWait: 3_000, timeout: 15_000 },
  );
}
