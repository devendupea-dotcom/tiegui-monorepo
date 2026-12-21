import type { NextRequest } from "next/server";
import { AppApiError, requireAppApiActor } from "@/lib/app-api-permissions";
import { normalizeEnvValue } from "@/lib/env";
import { isNotificationId, listNotifications, markNotificationsRead } from "@/lib/notification-center";

const json = (body: object, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
const fail = (status: number) => json({ error: "Notifications unavailable." }, status);

async function viewer(req: NextRequest) {
  const actor = await requireAppApiActor();
  const expected = req.headers.get("x-notification-viewer");
  if (expected !== null && expected !== actor.id) throw new AppApiError("Account changed", 403);
  return actor;
}

export async function GET(req: NextRequest) {
  try {
    const actor = await viewer(req);
    const params = req.nextUrl.searchParams;
    return json(await listNotifications(actor, params.get("cursor"), params.get("countOnly") === "1"));
  } catch (error) {
    return fail(error instanceof AppApiError ? error.status : 503);
  }
}

export async function POST(req: NextRequest) {
  try {
    const configured = normalizeEnvValue(process.env.NEXTAUTH_URL);
    const expected = configured ? new URL(configured).origin : req.nextUrl.origin;
    if (req.headers.get("origin") !== expected ||
        (req.headers.has("sec-fetch-site") && req.headers.get("sec-fetch-site") !== "same-origin")) return fail(403);
    if (req.headers.get("content-type")?.split(";")[0]?.trim() !== "application/json") return fail(415);
    if (Number(req.headers.get("content-length")) > 1024) return fail(413);

    const actor = await viewer(req);
    const text = await req.text();
    if (text.length > 1024) return fail(413);
    const body = JSON.parse(text);
    if (!body || typeof body !== "object" || Array.isArray(body)) return fail(400);
    const all = body.all === true;
    const id = all ? body.through : body.id;
    if (!isNotificationId(id) || Object.keys(body).length !== (all ? 2 : 1)) return fail(400);
    await markNotificationsRead(actor, id, all);
    return json({ ok: true });
  } catch (error) {
    return fail(error instanceof SyntaxError ? 400 : error instanceof AppApiError ? error.status : 503);
  }
}
