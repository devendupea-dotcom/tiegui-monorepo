import "server-only";
import { prisma } from "./prisma";
import { assertStagingSafety } from "./staging-safety";

import {
  isProductionRateLimitRuntime,
  isRateLimitBackendConfiguredFromEnv,
  shouldRequireRateLimitBackend,
} from "./rate-limit-config";

export {
  isProductionRateLimitRuntime,
  isRateLimitBackendConfiguredFromEnv,
  shouldRequireRateLimitBackend,
};

type SlidingWindowInput = {
  identifier: string;
  prefix: string;
  limit: number;
  windowSeconds: number;
};

export async function checkSlidingWindowLimit(input: SlidingWindowInput): Promise<
  | { ok: true; remaining: number; resetAtMs: number }
  | { ok: false; remaining: number; resetAtMs: number; retryAfterSeconds: number }
> {
  assertStagingSafety();
  // One shared, atomic fixed-window counter on the isolated database; no production Redis.
  const now = Date.now();
  const windowMs = input.windowSeconds * 1000;
  const windowStart = Math.floor(now / windowMs) * windowMs;
  const resetAtMs = windowStart + windowMs;
  try {
    const rows = await prisma.$queryRaw<Array<{ hits: number }>>`
      INSERT INTO "StagingRateLimit" ("prefix", "identifier", "windowStart", "hits")
      VALUES (${input.prefix}, ${input.identifier}, ${BigInt(windowStart)}, 1)
      ON CONFLICT ("prefix", "identifier", "windowStart")
      DO UPDATE SET "hits" = "StagingRateLimit"."hits" + 1
      RETURNING "hits"`;
    const hits = rows[0]?.hits ?? input.limit + 1;
    return hits <= input.limit
      ? { ok: true, remaining: input.limit - hits, resetAtMs }
      : { ok: false, remaining: 0, resetAtMs, retryAfterSeconds: Math.max(1, Math.ceil((resetAtMs-now)/1000)) };
  } catch {
    return { ok: false, remaining: 0, resetAtMs, retryAfterSeconds: 60 };
  }
}
