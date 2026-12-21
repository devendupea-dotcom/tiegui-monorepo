import "server-only";

import type { Prisma } from "@prisma/client";
import { AppApiError, type AppApiActor } from "./app-api-permissions";
import { prisma } from "./prisma";

const pageSize = 20;
export const isNotificationId = (id: unknown): id is string =>
  typeof id === "string" && /^[a-f0-9]{64}$/.test(id);

// Use both the original recipient and the user's current permissions on
// every operation, including cursor lookup, mark-all and notification taps.
type NotificationViewer = Pick<AppApiActor, "id" | "internalUser" | "accessibleOrgs">;

function scope(actor: NotificationViewer): Prisma.WorkspaceNotificationWhereInput {
  const orgIds = actor.accessibleOrgs
    .filter(org => org.effectiveOrgRole === "OWNER" || org.effectiveOrgRole === "ADMIN")
    .map(org => org.orgId);
  if (!actor.internalUser && !orgIds.length) throw new AppApiError("Forbidden", 403);
  return {
    ...(actor.internalUser ? {} : { orgId: { in: orgIds } }),
    createdAt: { gte: new Date(Date.now() - 90 * 86400_000) },
  };
}

// Render the initial badge with the authenticated shell. A missing count
// must not prevent access to the rest of the app during a storage outage.
export async function initialNotificationCount(actor: NotificationViewer) {
  try {
    return await prisma.notificationRecipient.count({
      where: { userId: actor.id, notification: scope(actor), readAt: null },
    });
  } catch {
    return null;
  }
}

export async function findNotification(actor: AppApiActor, id: string) {
  if (!isNotificationId(id)) throw new AppApiError("Invalid notification", 400);
  const row = await prisma.notificationRecipient.findFirst({
    where: { userId: actor.id, notificationId: id, notification: scope(actor) },
    select: { notification: { select: { sequence: true, orgId: true, kind: true, eventId: true } } },
  });
  if (!row) throw new AppApiError("Notification unavailable", 404);
  return row.notification;
}

export async function listNotifications(actor: AppApiActor, cursor: string | null, countOnly = false) {
  const visible = scope(actor);
  const count = prisma.notificationRecipient.count({
    where: { userId: actor.id, notification: visible, readAt: null },
  });
  if (countOnly) return { items: [], unreadCount: await count, nextCursor: null };
  const before = cursor === null ? null : await findNotification(actor, cursor);
  const [rows, unreadCount] = await prisma.$transaction([
    prisma.notificationRecipient.findMany({
      where: {
        userId: actor.id,
        notification: { ...visible, ...(before ? { sequence: { lt: before.sequence } } : {}) },
      },
      orderBy: { notification: { sequence: "desc" } },
      take: pageSize + 1,
      select: {
        readAt: true,
        notification: { select: { id: true, kind: true, createdAt: true, org: { select: { name: true } } } },
      },
    }),
    count,
  ], { isolationLevel: "RepeatableRead" });
  const items = rows.slice(0, pageSize).map(({ notification, readAt }) => ({
    id: notification.id,
    kind: notification.kind,
    orgName: notification.org.name,
    createdAt: notification.createdAt.toISOString(),
    readAt: readAt?.toISOString() ?? null,
    href: `/app/notifications/open/${notification.id}`,
  }));
  return { items, unreadCount, nextCursor: rows.length > pageSize ? items[pageSize - 1]?.id ?? null : null };
}

export async function markNotificationsRead(actor: AppApiActor, id: string, all: boolean) {
  const boundary = await findNotification(actor, id);
  // Do not clear newer arrivals that the person hasn't seen. Repeated taps
  // preserve the original read time on all devices.
  await prisma.notificationRecipient.updateMany({
    where: {
      userId: actor.id,
      readAt: null,
      notification: {
        ...scope(actor),
        ...(all ? { sequence: { lte: boundary.sequence } } : { id }),
      },
    },
    data: { readAt: new Date() },
  });
}
