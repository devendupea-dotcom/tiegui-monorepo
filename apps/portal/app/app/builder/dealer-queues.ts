import type { Prisma } from "@prisma/client";

export const unreadBuyerUpdate = {
  kind: "BUYER",
  reviewedAt: null,
} satisfies Prisma.BuyerJourneyUpdateWhereInput;

export function dealerProjectsNeedingAttention(
  orgId: string,
  now: Date,
): Prisma.BuyerProjectWhereInput {
  return {
    orgId,
    journeyCompletedAt: null,
    OR: [
      { internalNextStep: null },
      { internalNextStep: "" },
      { lead: null },
      { lead: { is: { orgId: { not: orgId } } } },
      { lead: { is: {
        orgId,
        status: { notIn: ["DNC", "NOT_INTERESTED"] },
        OR: [
          { assignedToUserId: null },
          { nextFollowUpAt: { lt: now } },
          { assignedTo: { is: { role: "CLIENT", organizationMemberships: {
            none: { organizationId: orgId, status: "ACTIVE" },
          } } } },
        ],
      } } },
    ],
  };
}
