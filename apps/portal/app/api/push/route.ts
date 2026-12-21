import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { after, type NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";
import { AppApiError, requireAppApiActor, type AppApiActor } from "@/lib/app-api-permissions";
import { normalizeEnvValue } from "@/lib/env";
import { prisma } from "@/lib/prisma";
import { deliverDelayedTest, deliverDevicePush } from "@/lib/push-delivery";
import { parsePushSubscription, validPushWorkspace, type PushDevice } from "@/lib/push-policy";
import { deviceKey, isActiveDevice, pushConfig, replaceDevice } from "@/lib/push-store";
import { checkSlidingWindowLimit } from "@/lib/rate-limit";
import { hashToken } from "@/lib/tokens";

export const runtime = "nodejs";
export const maxDuration = 60;
const json = (value: object, status = 200) =>
  Response.json(value, { status, headers: { "Cache-Control": "private, no-store" } });
const fail = (status: number) => json({ error: "Notifications unavailable." }, status);
const off = { enabled: false, hasSubscriptions: false };

function permitted(actor: AppApiActor, orgId: string) {
  return actor.internalUser || actor.accessibleOrgs.some(org =>
    org.orgId === orgId && (org.effectiveOrgRole === "OWNER" || org.effectiveOrgRole === "ADMIN"));
}

export async function GET() {
  try {
    const actor = await requireAppApiActor();
    const config = pushConfig();
    if (!config) return fail(503);
    const ids = actor.accessibleOrgs.map(o => o.orgId).filter(id => permitted(actor, id));
    const workspaces = await prisma.organization.findMany({
      where: actor.internalUser ? {} : { id: { in: ids } },
      select: { id: true, name: true }, orderBy: { name: "asc" },
    });
    return json({ publicKey: config.vapid.publicKey, workspaces, defaultOrgId: actor.defaultOrgId });
  } catch (err) { return fail(err instanceof AppApiError ? err.status : 503); }
}

export async function POST(req: NextRequest) {
  // A push endpoint is a device capability. Keep it in a same-origin JSON body,
  // never in a URL, third-party redirect, analytics event or server log.
  const origin = req.headers.get("origin");
  const configured = normalizeEnvValue(process.env.NEXTAUTH_URL);
  const expected = configured ? new URL(configured).origin : req.nextUrl.origin;
  if (!origin || origin !== expected ||
      (req.headers.has("sec-fetch-site") && req.headers.get("sec-fetch-site") !== "same-origin")) return fail(403);
  if (req.headers.get("content-type")?.split(";")[0]?.trim() !== "application/json") return fail(415);
  if (Number(req.headers.get("content-length")) > 8192) return fail(413);
  try {
    const actor = await requireAppApiActor();
    const config = pushConfig();
    if (!config) return fail(503);
    const token = await getToken({
      req: req as unknown as Parameters<typeof getToken>[0]["req"],
      secret: normalizeEnvValue(process.env.NEXTAUTH_SECRET),
    });
    if (!token?.loginId || token.sub !== actor.id || typeof token.accountVersion !== "string" ||
        typeof token.exp !== "number" || token.exp <= Date.now() / 1000) return fail(401);
    const text = await req.text();
    if (text.length > 8192) return fail(413);
    const body = JSON.parse(text);
    const { action, orgId, locale } = body ?? {};
    const subscription = parsePushSubscription(body?.subscription);
    if (!subscription || !["subscribe", "unsubscribe", "status", "test", "test-delayed", "refresh"].includes(action) ||
        (locale !== "en" && locale !== "es")) return fail(400);
    if (action !== "refresh") {
      if (!validPushWorkspace(orgId)) return fail(400);
      if (!permitted(actor, orgId)) return fail(403);
    }
    const isTest = action === "test" || action === "test-delayed";
    const rate = await checkSlidingWindowLimit({
      identifier: actor.id, prefix: isTest ? "push-test" : "push-registration",
      limit: isTest ? 3 : 60, windowSeconds: 60,
    });
    if (!rate.ok) return fail(429);

    const id = hashToken(subscription.endpoint);
    const login = hashToken(token.loginId);
    const previous = await config.redis.get<PushDevice>(deviceKey(config, id));
    if (previous && (previous.subscription.keys.auth !== subscription.keys.auth ||
        previous.subscription.keys.p256dh !== subscription.keys.p256dh)) return fail(409);
    const current = previous && previous.userId === actor.id && previous.login === login &&
      previous.accountVersion === token.accountVersion && await isActiveDevice(config, id, previous)
      ? previous : null;
    const orgs = new Set(current?.orgIds.filter(org => permitted(actor, org)) ?? []);
    const status = () => ({ enabled: orgs.has(orgId), hasSubscriptions: orgs.size > 0 });
    if (action === "status") return json(status());
    if (isTest) {
      if (!current || !orgs.has(orgId)) return json(status(), 410);
      const payload = { kind: "test", locale, orgId, tag: randomUUID() } as const;
      if (action === "test-delayed") {
        // Continue server-side after the response so the phone can close the app.
        after(async () => {
          try {
            await delay(30_000);
            await deliverDelayedTest(config, current, payload);
          } catch {
            console.warn("Delayed push test could not be completed.");
          }
        });
        return json(status(), 202);
      }
      const result = await deliverDevicePush(config, current, payload);
      if (result === "expired") return json(off, 410);
      if (result !== "accepted") return fail(result === "stale" ? 409 : 502);
      return json(status());
    }
    if (action === "subscribe") {
      if (actor.internalUser && !await prisma.organization.findUnique({ where: { id: orgId }, select: { id: true } })) return fail(404);
      orgs.add(orgId);
    } else if (action === "unsubscribe") {
      if (!current) return fail(409);
      orgs.delete(orgId);
    } else if (!previous) {
      // Returning to the app renews only a pre-existing, explicit opt-in.
      return json(off);
    }
    const updated = await replaceDevice(config, id, previous, orgs.size ? {
      subscription, userId: actor.id, login, accountVersion: token.accountVersion, locale, orgIds: [...orgs],
    } : null, token.exp);
    return updated ? json(status()) : fail(409);
  } catch (err) {
    return fail(err instanceof AppApiError ? err.status : err instanceof SyntaxError ? 400 : 503);
  }
}
