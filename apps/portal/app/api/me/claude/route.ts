import type { NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";
import { normalizeEnvValue } from "@/lib/env";
import { AppApiError, requireAppApiActor } from "@/lib/app-api-permissions";
import { handlePersonalClaude } from "@/lib/personal-claude";
import { upstashRedis } from "@/lib/upstash";

export const runtime = "nodejs";
export const maxDuration = 60;

async function handle(request: NextRequest) {
  try {
    const actor = await requireAppApiActor();
    const token = await getToken({
      req: request as unknown as Parameters<typeof getToken>[0]["req"],
      secret: normalizeEnvValue(process.env.NEXTAUTH_SECRET),
    });
    if (!token?.loginId || token.sub !== actor.id || typeof token.accountVersion !== "string" ||
        typeof token.exp !== "number" || token.exp <= Date.now() / 1000) {
      throw new AppApiError("Unauthorized", 401);
    }
    return await handlePersonalClaude(request, {
      id: actor.id,
      accountVersion: token.accountVersion,
    }, upstashRedis);
  } catch (error) {
    const denied = error instanceof AppApiError && [401, 403].includes(error.status);
    return Response.json({ ok: false, error: denied ? "unauthorized" : "unavailable" }, {
      status: denied ? error.status : 503,
      headers: { "Cache-Control": "private, no-store" },
    });
  }
}

export { handle as GET, handle as PUT, handle as POST, handle as DELETE };
