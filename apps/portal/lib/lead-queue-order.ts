import type { Prisma } from "@prisma/client";

/** Stable across pagination; editing or following up on a lead does not change its arrival order. */
export function leadQueueOrder(dueOnly: boolean): Prisma.LeadOrderByWithRelationInput[] {
  return dueOnly
    ? [{ nextFollowUpAt: "asc" }, { id: "asc" }]
    : [{ createdAt: "desc" }, { id: "desc" }];
}
