import { assertStagingSafety } from "./staging-safety";
import { PrismaClient } from "@prisma/client";
import { scopeActiveLeadQueries } from "./active-lead-queries";
import { normalizeEnvValue } from "./env";

declare global {
  var prisma: PrismaClient | undefined;
}

const databaseUrl = normalizeEnvValue(process.env.DATABASE_URL);

function createPrismaClient() {
  assertStagingSafety();
  const client = new PrismaClient({
    ...(databaseUrl ? { datasources: { db: { url: databaseUrl } } } : {}),
    log: process.env.NODE_ENV === "development" ? ["query", "error", "warn"] : ["error"],
  });
  client.$use(scopeActiveLeadQueries);
  return client;
}

export const prisma = global.prisma || createPrismaClient();

if (process.env.NODE_ENV !== "production") global.prisma = prisma;
