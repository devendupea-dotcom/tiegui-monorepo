import type { Prisma } from "@prisma/client";

const scopedActions = new Set<Prisma.PrismaAction>([
  "findUnique", "findUniqueOrThrow", "findFirst", "findFirstOrThrow", "findMany",
  "count", "aggregate", "groupBy", "update", "updateMany", "delete", "deleteMany",
]);

export const scopeActiveLeadQueries: Prisma.Middleware = (params, next) => {
  if (params.model === "Lead" && scopedActions.has(params.action)) {
    const args = params.args ?? {};
    // Recovery queries supply their own deletedAt condition. Relation queries
    // must filter the lead explicitly when the parent record is queried.
    if (args.where?.deletedAt === undefined) {
      params.args = { ...args, where: { ...args.where, deletedAt: null } };
    }
  }

  return next(params);
};
