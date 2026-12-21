import "server-only";

import type { Prisma } from "@prisma/client";
import { DEFAULT_CALENDAR_TIMEZONE, zonedDateString } from "./calendar/dates";
import { prisma } from "./prisma";

type DestinationInput = {
  orgId: string;
  kind: "lead" | "message" | "booking";
  eventId: string;
};

const recordId = /^[a-zA-Z0-9_-]{1,128}$/;

// These are server-issued event keys, never client-supplied destination URLs.
// Schedule timestamps distinguish notifications. The live event determines the date.
async function bookingWhere(orgId: string, key: string): Promise<Prisma.EventWhereInput | null> {
  const direct = /^event:([a-zA-Z0-9_-]{1,128})(?::(?:scheduled|moved):-?\d{1,16}:(?:-?\d{1,16})?(?::-?\d{1,16})?)?$/.exec(key);
  if (direct) return { id: direct[1] };

  const hold = /^hold:([a-zA-Z0-9_-]{1,128}):event:([a-zA-Z0-9_-]{1,128})$/.exec(key);
  if (hold) {
    // A hold alone has no appointment FK. Never guess using a shared time slot.
    const confirmed = await prisma.calendarHold.findFirst({
      where: { id: hold[1], orgId, status: "CONFIRMED" },
      select: { id: true },
    });
    return confirmed ? { id: hold[2] } : null;
  }

  const dispatch = /^dispatch:([a-zA-Z0-9_-]{1,128})(?::event:([a-zA-Z0-9_-]{1,128}))?$/.exec(key);
  if (!dispatch) return null;
  return {
    ...(dispatch[2] ? { id: dispatch[2] } : {}),
    job: { is: { orgId, jobEvents: { some: { id: dispatch[1], orgId } } } },
  };
}

/** Resolve only after the caller verifies the recipient and current workspace access. */
export async function notificationDestination({ orgId, kind, eventId }: DestinationInput): Promise<string> {
  if (typeof orgId !== "string" || !recordId.test(orgId)) return "/app";
  const params = new URLSearchParams({ orgId });
  if (kind === "lead" || kind === "message") {
    if (typeof eventId === "string" && recordId.test(eventId)) {
      const leadId = kind === "lead"
        ? (await prisma.lead.findFirst({
            where: { id: eventId, orgId, deletedAt: null },
            select: { id: true },
          }))?.id
        : (await prisma.message.findFirst({
            where: { id: eventId, orgId, direction: "INBOUND", lead: { is: { orgId, deletedAt: null } } },
            select: { leadId: true },
          }))?.leadId;
      if (leadId) params.set("leadId", leadId);
    }
    return "/app/inbox?" + params;
  }

  if (kind !== "booking") return "/app?" + params;
  const target = typeof eventId === "string" ? await bookingWhere(orgId, eventId) : null;
  if (target) {
    // A dispatch record without a projected ID can only identify a single visit.
    const appointments = await prisma.event.findMany({
      where: {
        ...target, orgId, provider: "LOCAL", type: { in: ["JOB", "ESTIMATE"] },
        status: { notIn: ["CANCELLED", "NO_SHOW"] },
        OR: [{ leadId: null }, { lead: { is: { orgId, deletedAt: null } } }],
      },
      select: {
        id: true, startAt: true,
        org: { select: { dashboardConfig: { select: { calendarTimezone: true } } } },
      },
      take: 2,
    });
    const event = appointments.length === 1 ? appointments[0] : null;
    if (event) {
      const zone = event.org.dashboardConfig?.calendarTimezone || DEFAULT_CALENDAR_TIMEZONE;
      params.set("view", "day");
      params.set("date", zonedDateString(event.startAt, zone));
      params.set("eventId", event.id);
    }
  }
  return "/app/calendar?" + params;
}
