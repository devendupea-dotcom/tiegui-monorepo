import type { Prisma } from "@prisma/client";

export type Actor = { id: string; orgId: string };
export type Channel = "FACEBOOK" | "INSTAGRAM";
export type Tx = Prisma.TransactionClient;

export async function isManager(tx: Tx, actor: Actor) {
  return (
    !!actor.id &&
    !!actor.orgId &&
    !!(await tx.organizationMembership.findFirst({
      where: {
        organizationId: actor.orgId,
        userId: actor.id,
        status: "ACTIVE",
        role: { in: ["OWNER", "ADMIN"] },
        user: { role: "CLIENT" },
      },
      select: { id: true },
    }))
  );
}

// Serialize provisioning, disconnect and webhook delivery for the same asset.
// The account key is never reassigned, including after a disconnect.
export async function lockAccount(tx: Tx, channel: Channel, accountId: string) {
  const key = "meta-inbox:" + channel + ":" + accountId;
  await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${key})::bigint)`;
  return tx.metaInboxAccount.findUnique({ where: { channel_accountId: { channel, accountId } } });
}
