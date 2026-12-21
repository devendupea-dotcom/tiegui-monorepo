import "server-only";

import { sendNotification } from "web-push";
import { prisma } from "./prisma";
import { hashToken } from "./tokens";
import { deviceKey, isActiveDevice, replaceDevice, type PushConfig } from "./push-store";
import { canReceivePush, parsePushSubscription, type PushDevice } from "./push-policy";
import type { WebPushPayload } from "./web-push-display";

export async function deliverDevicePush(
  config: PushConfig,
  device: PushDevice,
  payload: WebPushPayload,
  expiresAt?: number,
) {
  const subscription = parsePushSubscription(device.subscription);
  if (!subscription || !device.orgIds.includes(payload.orgId)) return "expired";
  const id = hashToken(subscription.endpoint);
  if (!await isActiveDevice(config, id, device)) return "stale";
  const ttl = payload.kind === "test" ? 60 : expiresAt === undefined ? 900 : Math.floor((expiresAt - Date.now()) / 1000);
  if (ttl < 1) return "expired";
  try {
    await sendNotification(subscription, JSON.stringify(payload), {
      vapidDetails: config.vapid, TTL: ttl,
      // The push service can replace a pending retry if its previous response was lost.
      ...(payload.kind !== "test" && payload.notificationId ? { topic: payload.notificationId.slice(0, 32) } : {}),
      urgency: "high", contentEncoding: "aes128gcm", timeout: 5000,
    });
    return "accepted";
  } catch (error) {
    const status = (error as { statusCode?: number })?.statusCode;
    if (status === 404 || status === 410) {
      return await replaceDevice(config, id, device, null) ? "expired" : "stale";
    }
    // Never log provider text, request details or device keys.
    // With no response, provider acceptance is unknown. A bounded automatic
    // retry uses the same tag, but this is not safe for an operator to replay.
    if (!status || status === 408) return "uncertain";
    return status === 429 || (status >= 500 && status < 600) ? "retry" : "failed";
  }
}

export async function eligibleDevices(devices: PushDevice[], orgId: string) {
  // Recheck membership, agency status and password/session version at delivery.
  const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { agencyId: true } });
  if (!org) return [];
  const users = await prisma.user.findMany({
    where: { id: { in: [...new Set(devices.map(d => d.userId))] } },
    select: {
      id: true, email: true, role: true, orgId: true, passwordHash: true, mustChangePassword: true,
      organizationMemberships: {
        where: { organizationId: orgId, status: "ACTIVE" }, select: { role: true },
      },
      agencyMemberships: {
        where: { agencyId: org.agencyId ?? "", agency: { status: "ACTIVE" }, status: "ACTIVE" },
        select: { role: true },
      },
    },
  });
  return devices.filter(d => canReceivePush(users.find(u => u.id === d.userId), d, orgId));
}

// Never look up a workspace's other subscribers for a self-test. A routine
// browser refresh can rotate the revision, but cannot transfer a pending test.
export async function deliverDelayedTest(
  config: PushConfig,
  original: PushDevice,
  payload: WebPushPayload & { kind: "test" },
) {
  const { endpoint, keys } = original.subscription;
  const device = await config.redis.get<PushDevice>(deviceKey(config, hashToken(endpoint)));
  if (!device || device.userId !== original.userId || device.login !== original.login ||
      device.accountVersion !== original.accountVersion || !device.orgIds.includes(payload.orgId) ||
      device.subscription.endpoint !== endpoint || device.subscription.keys.auth !== keys.auth ||
      device.subscription.keys.p256dh !== keys.p256dh) return;
  const [eligible] = await eligibleDevices([device], payload.orgId);
  if (eligible) await deliverDevicePush(config, eligible, payload);
}
