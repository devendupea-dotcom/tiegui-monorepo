import type { Prisma } from "@prisma/client";
import { activeBookingEventStatuses, bookingEventTypes } from "@/lib/booking-read-model";
import { endOfToday } from "@/lib/hq";

const notBooked: Prisma.LeadWhereInput = {
  events: { none: { type: { in: bookingEventTypes }, status: { in: activeBookingEventStatuses } } },
};

export const newUncontactedLeads: Prisma.LeadWhereInput = {
  ...notBooked,
  status: "NEW",
  firstContactedAt: null,
};

export function followUpsThroughToday(now = new Date()): Prisma.LeadWhereInput {
  return {
    ...notBooked,
    nextFollowUpAt: { lte: endOfToday(now) },
    status: { notIn: ["DNC", "NOT_INTERESTED", "BOOKED"] },
  };
}
