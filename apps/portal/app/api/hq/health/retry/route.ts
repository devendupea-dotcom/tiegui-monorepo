import type { NextRequest } from "next/server";
import { healthError, healthOperator, healthResponse } from "@/lib/health-access";
import { normalizeEnvValue } from "@/lib/env";
import { retryHealthIssue } from "@/lib/system-health";

export async function POST(request: NextRequest) {
  try {
    const configured = normalizeEnvValue(process.env.NEXTAUTH_URL);
    const origin = configured ? new URL(configured).origin : request.nextUrl.origin;
    const site = request.headers.get("sec-fetch-site");
    if (request.headers.get("origin") !== origin || (site && site !== "same-origin")) return healthError(403);
    if (request.headers.get("content-type")?.split(";")[0]?.trim() !== "application/json") return healthError(415);
    if (Number(request.headers.get("content-length")) > 512) return healthError(413);
    const actor = await healthOperator();
    if (!actor) return healthError(403);
    const input = await request.text();
    if (input.length > 512) return healthError(413);
    const body = JSON.parse(input);
    if (!body || typeof body.id !== "string" || Object.keys(body).length !== 1) return healthError(400);
    if (!await retryHealthIssue(body.id, actor)) return healthError(409);
    return healthResponse({ ok: true });
  } catch (error) {
    return healthError(error instanceof SyntaxError ? 400 : 503);
  }
}
