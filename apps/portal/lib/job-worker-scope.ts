import type { Prisma } from "@prisma/client";

/** Worker grant must attach to this lead, not another record for its customer. */
export function workerLeadScope(orgId: string, userId: string): Prisma.LeadWhereInput {
  return {
    orgId,
    OR: [
      { assignedToUserId: userId },
      { createdByUserId: userId },
      { events: { some: { orgId, status: { notIn: ["CANCELLED", "NO_SHOW"] }, assignedToUserId: userId } } },
      { events: { some: { orgId, status: { notIn: ["CANCELLED", "NO_SHOW"] }, workerAssignments: { some: { workerUserId: userId } } } } },
    ],
  };
}

/** Only use after resolving actor's membership in the requested workspace. */
export function workerJobScope(orgId: string, userId: string): Prisma.JobWhereInput {
  const lead = workerLeadScope(orgId, userId);
  return {
    orgId,
    OR: [
      { createdByUserId: userId },
      { lead: { is: lead } },
      { sourceEstimate: { is: { orgId, lead: { is: lead } } } },
      { linkedEstimate: { is: { orgId, lead: { is: lead } } } },
      {
        calendarEvents: {
          some: {
            orgId,
            status: { notIn: ["CANCELLED", "NO_SHOW"] },
            OR: [
              { assignedToUserId: userId },
              { workerAssignments: { some: { workerUserId: userId } } },
            ],
          },
        },
      },
    ],
  };
}
