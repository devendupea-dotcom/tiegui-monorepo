import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export const leadRecoveryWindowMs = 30 * 24 * 60 * 60 * 1000;

export function recoverableLeadWhere(orgId: string, now: Date) {
  return { orgId, deletedAt: { gt: new Date(now.getTime() - leadRecoveryWindowMs) } };
}

// Serialize new lead follow-up work with deletion, which updates the same row.
export async function lockActiveLead(tx: Prisma.TransactionClient, orgId: string, leadId: string) {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "Lead"
    WHERE "id" = ${leadId} AND "orgId" = ${orgId} AND "deletedAt" IS NULL
    FOR UPDATE
  `;
  return rows.length > 0;
}

export async function deleteLead(orgId: string, leadId: string) {
  return prisma.$transaction(async (tx) => {
    const result = await tx.lead.updateMany({
      where: { id: leadId, orgId, deletedAt: null },
      data: { deletedAt: new Date() },
    });
    if (!result.count) return false;

    await tx.smsDispatchQueue.updateMany({
      where: { orgId, leadId, status: "QUEUED" },
      data: { status: "FAILED", lastError: "Canceled when the lead was deleted." },
    });

    return true;
  });
}

export async function restoreLead(orgId: string, leadId: string, deletedAt: Date) {
  const result = await prisma.lead.updateMany({
    where: {
      id: leadId,
      ...recoverableLeadWhere(orgId, new Date()),
      AND: { deletedAt },
    },
    data: { deletedAt: null },
  });
  return result.count > 0;
}
