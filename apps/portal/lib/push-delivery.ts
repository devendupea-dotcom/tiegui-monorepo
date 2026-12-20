import "server-only";

import { sendNotification } from "web-push";
import { prisma } from "./prisma";
import { hashToken } from "./tokens";
import { activeDevices, isActiveDevice, pushConfig, replaceDevice, type PushConfig } from "./push-store";
import { canReceivePush, parsePushSubscription, type PushDevice } from "./push-policy";
import type { WebPushPayload } from "./web-push-display";
import type { WorkspaceAlert } from "./workspace-push";

export async function deliverDevicePush(
  config: PushConfig,
  device: PushDevice,
  payload: WebPushPayload,
) {
  const subscription = parsePushSubscription(device.subscription);
  if (!subscription || !device.orgIds.includes(payload.orgId)) return "expired";
  const id = hashToken(subscription.endpoint);
  if (!await isActiveDevice(config, id, device)) return "stale";
  try {
    await sendNotification(subscription, JSON.stringify(payload), {
      vapidDetails: config.vapid, TTL: payload.kind === "test" ? 60 : 900,
      urgency: "high", contentEncoding: "aes128gcm", timeout: 5000,
    });
    return "accepted";
  } catch (error) {
    const status = (error as { statusCode?: number })?.statusCode;
    if (status === 404 || status === 410) {
      return await replaceDevice(config, id, device, null) ? "expired" : "stale";
    }
    // Do not log request details, provider response bodies or device keys.
    console.warn("Push provider did not accept a notification.", status ?? "network");
    return "failed";
  }
}

export async function deliverWorkspacePush(input: WorkspaceAlert) {
  const config = pushConfig();
  if (!config) return;
  const { orgId, kind, eventId } = input;
  const devices = await activeDevices(config, orgId);
  if (!devices.length) return;

  // Recheck membership, agency status and password/session version at delivery.
  const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { agencyId: true } });
  if (!org) return;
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
  const eligible = devices.filter(d => canReceivePush(users.find(u => u.id === d.userId), d, orgId, input.actorUserId));
  if (!eligible.length) return;
  const tag = hashToken(JSON.stringify([orgId, kind, eventId]));
  const first = await config.redis.set(config.prefix + "event:" + tag, 1, { nx: true, ex: 21600 });
  if (!first) return;
  for (let i = 0; i < eligible.length; i += 8) {
    await Promise.all(eligible.slice(i, i + 8).map(device =>
      deliverDevicePush(config, device, { kind, orgId, tag, locale: device.locale })));
  }
}
