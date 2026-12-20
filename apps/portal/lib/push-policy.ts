import { ECDH } from "node:crypto";
import type { PushSubscription } from "web-push";
import { isCurrentSession } from "./auth-session";
import type { WebPushPayload } from "./web-push-display";

export type PushDevice = {
  subscription: PushSubscription;
  userId: string;
  login: string;
  accountVersion: string;
  locale: WebPushPayload["locale"];
  orgIds: string[];
  revision: string;
};

export const validPushWorkspace = (id: unknown): id is string =>
  typeof id === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(id);

// The device provides a network destination. Never send a server request to
// an arbitrary URL, even when it comes from an authenticated browser.
export function parsePushSubscription(value: unknown): PushSubscription | null {
  if (!value || typeof value !== "object") return null;
  const { endpoint, keys } = value as Partial<PushSubscription>;
  if (typeof endpoint !== "string" || endpoint.length > 2048 || !keys ||
      typeof keys.auth !== "string" || typeof keys.p256dh !== "string") return null;
  if (!/^https:\/\/(?:(?:[a-z0-9-]+\.)+push\.apple\.com\/|fcm\.googleapis\.com\/(?:fcm\/send|wp)\/|updates\.push\.services\.mozilla\.com\/wpush\/v[12]\/)[a-zA-Z0-9_:=-]{8,}$/.test(endpoint)) return null;
  if (!/^[a-zA-Z0-9_-]{22}$/.test(keys.auth) || !/^[a-zA-Z0-9_-]{87}$/.test(keys.p256dh)) return null;
  try {
    const point = Buffer.from(keys.p256dh, "base64url");
    if (point[0] !== 4 || point.toString("base64url") !== keys.p256dh ||
        Buffer.from(keys.auth, "base64url").toString("base64url") !== keys.auth) return null;
    ECDH.convertKey(point, "prime256v1");
  } catch { return null; }
  return { endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } };
}

type Recipient = NonNullable<Parameters<typeof isCurrentSession>[0]> & {
  organizationMemberships: { role: string }[];
  agencyMemberships: { role: string }[];
};

export function canReceivePush(
  user: Recipient | undefined, device: PushDevice, orgId: string, actorUserId?: string | null,
) {
  if (!user || user.id !== device.userId || user.id === actorUserId || user.mustChangePassword ||
      !device.orgIds.includes(orgId) || !isCurrentSession(user, device.accountVersion)) return false;
  if (user.role === "INTERNAL") return true;
  // Both lists must be restricted to active memberships for this workspace.
  // Direct access takes precedence over a broader agency role.
  const role = user.organizationMemberships[0]?.role ?? user.agencyMemberships[0]?.role;
  return role === "OWNER" || role === "ADMIN";
}
