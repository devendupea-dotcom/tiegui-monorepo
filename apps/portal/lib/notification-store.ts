import "server-only";

import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { pushConfig } from "./push-store";
import { hashToken } from "./tokens";
import type { WorkspaceAlert } from "./workspace-push";

// Capture eligibility once. Joining a workspace later must never grant its
// previous history. A narrower direct role overrides any agency grant.
function recipientFilter({ orgId, actorUserId }: WorkspaceAlert): Prisma.UserWhereInput {
  const direct = { organizationId: orgId, status: "ACTIVE" } as const;
  return {
    ...(actorUserId ? { id: { not: actorUserId } } : {}),
    mustChangePassword: false,
    OR: [
      { role: "INTERNAL" },
      { organizationMemberships: { some: { ...direct, role: { in: ["OWNER", "ADMIN"] } } } },
      {
        organizationMemberships: { none: direct },
        agencyMemberships: { some: {
          status: "ACTIVE", role: { in: ["OWNER", "ADMIN"] },
          agency: { status: "ACTIVE", organizations: { some: { id: orgId } } },
        } },
      },
    ],
  };
}

export async function recordWorkspaceNotification(input: WorkspaceAlert): Promise<string | null> {
  const { orgId, kind, eventId } = input;
  const id = hashToken(JSON.stringify([orgId, kind, eventId]));
  const dispatch = Boolean(pushConfig());
  return prisma.$transaction(async tx => {
    // The first writer alone captures recipients and creates the dispatch.
    // A duplicate webhook cannot reset read status or replay accepted pushes.
    const inserted = await tx.workspaceNotification.createMany({
      data: [{ id, orgId, kind, eventId }], skipDuplicates: true,
    });
    if (!inserted.count) return null;
    const users = await tx.user.findMany({ where: recipientFilter(input), select: { id: true } });
    if (!users.length) return null;
    await tx.notificationRecipient.createMany({
      data: users.map(user => ({ notificationId: id, userId: user.id })),
    });
    if (!dispatch) return null;
    await tx.notificationDispatch.create({ data: { notificationId: id } });
    return id;
  });
}
