import { visibleFollowUpWhere } from "@/lib/manual-follow-up";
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
  return followUpsInRange({ lte: endOfToday(now) });
}

export function followUpsInRange(range: Prisma.DateTimeNullableFilter<"Lead">): Prisma.LeadWhereInput {
  return {
    ...notBooked,
    ...visibleFollowUpWhere(range),
    status: { notIn: ["DNC", "NOT_INTERESTED", "BOOKED"] },
  };
}
