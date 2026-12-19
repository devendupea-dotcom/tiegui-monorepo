import type { Prisma } from "@prisma/client";

export const contactMethods = ["phone", "text", "email"] as const;
export type ContactMethod = typeof contactMethods[number];

export function contactMethod(value: unknown): ContactMethod | null {
  return contactMethods.find(method => method === value) ?? null;
}

export function handoffMembers(orgId: string): Prisma.OrganizationMembershipWhereInput {
  return {
    organizationId: orgId, status: "ACTIVE", role: { in: ["OWNER", "ADMIN"] },
    user: { role: "CLIENT" },
  };
}

export function latestStaffContact(orgId: string) {
  return {
    where: { orgId, contactMethod: { not: null } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 1,
    select: {
      id: true, contactMethod: true, body: true, createdAt: true,
      createdBy: { select: { name: true, email: true } },
      nextOwnerName: true, nextInstruction: true,
    },
  } satisfies Prisma.LeadNoteFindManyArgs;
}

// Clearing an active project's workboard step also clears it in the inquiry queue.
export function currentStaffStep(
  project: { internalNextStep: string | null; journeyCompletedAt: Date | null } | null,
  latest: { nextInstruction: string | null } | undefined,
) {
  return project && !project.journeyCompletedAt ? project.internalNextStep : latest?.nextInstruction ?? null;
}

export function contactTime(date: Date, locale: string) {
  return new Intl.DateTimeFormat(locale, {
    month: "short", day: "numeric", year: "numeric",
    hour: "numeric", minute: "2-digit", timeZone: "America/Los_Angeles",
  }).format(date);
}
