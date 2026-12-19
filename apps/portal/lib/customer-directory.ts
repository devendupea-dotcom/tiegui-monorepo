import type { Prisma } from "@prisma/client";

export const CUSTOMERS_PER_PAGE = 30;

export type DirectoryScope = { orgId: string; workerId: string | null };

export function customerLeadScope({ orgId, workerId }: DirectoryScope): Prisma.LeadWhereInput {
  return {
    orgId,
    deletedAt: null,
    ...(workerId ? { OR: [
      { assignedToUserId: workerId },
      { createdByUserId: workerId },
      { events: { some: { orgId, status: { notIn: ["CANCELLED", "NO_SHOW"] },
        OR: [{ assignedToUserId: workerId }, { workerAssignments: { some: { workerUserId: workerId } } }],
      } } },
    ] } : {}),
  };
}

export function customerDirectoryWhere(scope: DirectoryScope, rawQuery = ""): Prisma.CustomerWhereInput {
  const query = rawQuery.trim().slice(0, 100);
  const digits = query.replace(/\D/g, "");
  return {
    orgId: scope.orgId,
    AND: [
      ...(scope.workerId ? [{ OR: [
        { createdByUserId: scope.workerId },
        { leads: { some: customerLeadScope(scope) } },
      ] }] : []),
      ...(query ? [{ OR: [
        { name: { contains: query, mode: "insensitive" as const } },
        { email: { contains: query, mode: "insensitive" as const } },
        ...(digits.length >= 3 ? [{ phoneE164: { contains: digits } }] : []),
      ] }] : []),
    ],
  };
}

export function customerDirectoryPage(value: string, total: number) {
  const pageCount = Math.max(1, Math.ceil(total / CUSTOMERS_PER_PAGE));
  const parsed = /^\d{1,7}$/.test(value) ? Number(value) : 1;
  const page = Math.min(pageCount, Math.max(1, parsed));
  return { page, pageCount, skip: (page - 1) * CUSTOMERS_PER_PAGE, take: CUSTOMERS_PER_PAGE };
}

export function customerPath(path: string, scope: { orgId: string; mobile: boolean }, extra?: Record<string,string>): string {
  const params = new URLSearchParams({ orgId: scope.orgId, ...(scope.mobile ? { mobile: "1" } : {}), ...extra });
  return `${path}?${params.toString()}`;
}
