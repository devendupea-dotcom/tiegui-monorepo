import type { CalendarEventStatus, EventType, Prisma } from "@prisma/client";
import { isActiveBookingEvent } from "@/lib/booking-read-model";
import { scheduleWorkspacePush } from "@/lib/workspace-push";

type Booking = {
  id: string;
  type: EventType;
  status: CalendarEventStatus;
  startAt: Date;
  endAt: Date | null;
  provider?: string;
  updatedAt?: Date;
};

// Capture the alert in the booking transaction. Calendar edits also cover
// notes, assignments and progress changes, none of which are reschedules.
export async function scheduleBookingPush(input: {
  orgId: string;
  actorUserId: string;
  event: Booking;
  previous?: Booking;
  holdId?: string;
}, tx: Prisma.TransactionClient) {
  const { event, previous } = input;
  if (event.provider && event.provider !== "LOCAL") return;
  if (!isActiveBookingEvent(event)) return;

  const moved = previous && isActiveBookingEvent(previous);
  if (
    moved &&
    previous.startAt.getTime() === event.startAt.getTime() &&
    previous.endAt?.getTime() === event.endAt?.getTime()
  ) return;

  const eventId = input.holdId
    ? `hold:${input.holdId}:event:${event.id}`
    : ["event", event.id, moved ? "moved" : "scheduled", event.startAt.getTime(), event.endAt?.getTime(),
      ...(moved && event.updatedAt ? [event.updatedAt.getTime()] : [])].join(":");
  await scheduleWorkspacePush({ orgId: input.orgId, kind: "booking", eventId, actorUserId: input.actorUserId }, tx);
}
