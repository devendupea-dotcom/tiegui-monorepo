import "server-only";

import { randomUUID } from "node:crypto";
import { prisma } from "./prisma";
import { deliverDevicePush, eligibleDevices } from "./push-delivery";
import { validPushWorkspace, type PushDevice } from "./push-policy";
import { activeDevices, deviceKey, pushConfig, type PushConfig } from "./push-store";
import { hashToken } from "./tokens";

const LIFETIME = 15 * 60_000;
const LEASE = 90_000;
const MAX_ATTEMPTS = 5;
const BATCH = 8;

type Dispatch = {
  notificationId: string;
  deviceId: string;
  binding: string | null;
  attempts: number;
  notification: { orgId: string; kind: string; createdAt: Date };
};
type Claim = { notificationId: string; deviceId: string; leaseToken: string };
type Outcome = "expanded" | "accepted" | "skipped" | "failed" | "retry";

// A routine browser refresh changes revision and may change locale. Never transfer
// a retry to a new login, account, subscription key pair or endpoint.
function binding(device: PushDevice) {
  const { keys } = device.subscription;
  return hashToken(JSON.stringify([device.userId, device.login, device.accountVersion, keys.p256dh, keys.auth]));
}

async function expand(config: PushConfig, claim: Claim, orgId: string): Promise<Outcome> {
  const devices = await activeDevices(config, orgId);
  if (!devices.length) return "skipped";
  const recipients = await prisma.notificationRecipient.findMany({
    where: { notificationId: claim.notificationId, readAt: null, userId: { in: devices.map(d => d.userId) } },
    select: { userId: true },
  });
  const allowed = new Set(recipients.map(r => r.userId));
  const rows = devices.filter(d => allowed.has(d.userId)).map(device => ({
    notificationId: claim.notificationId,
    deviceId: hashToken(device.subscription.endpoint),
    binding: binding(device),
    nextAttemptAt: new Date(),
  }));
  if (!rows.length) return "skipped";

  // Only the current owner can replace the initial row. A crash commits either
  // the complete set of per-device jobs or none of them.
  await prisma.$transaction(async tx => {
    const removed = await tx.notificationDispatch.deleteMany({ where: claim });
    if (removed.count) await tx.notificationDispatch.createMany({ data: rows, skipDuplicates: true });
  });
  return "expanded";
}

async function dispatch(config: PushConfig, row: Dispatch, claim: Claim, expiresAt: number): Promise<Outcome> {
  const { orgId, kind } = row.notification;
  const { notificationId, deviceId } = row;
  if (!validPushWorkspace(orgId) || (kind !== "lead" && kind !== "message" && kind !== "booking")) return "skipped";
  if (!deviceId) return expand(config, claim, orgId);

  // A short receipt also protects a successful delivery if the subsequent SQL
  // acknowledgement fails. The provider topic and browser tag are stable too.
  const receipt = config.prefix + "accepted:" + notificationId + ":" + deviceId;
  const [device, accepted] = await config.redis.mget<[PushDevice | null, number | null]>(
    deviceKey(config, deviceId), receipt,
  );
  if (accepted || !device || hashToken(device.subscription.endpoint) !== deviceId ||
      binding(device) !== row.binding || !device.orgIds.includes(orgId)) return "skipped";
  const [eligible] = await eligibleDevices([device], orgId);
  if (!eligible) return "skipped";

  // The recipient list was frozen at publication, excluding the actor. Recheck
  // unread state and ownership immediately before the final live login check.
  const current = await prisma.notificationDispatch.findFirst({
    where: {
      ...claim, nextAttemptAt: { gt: new Date() },
      notification: { recipients: { some: { userId: device.userId, readAt: null } } },
    },
    select: { deviceId: true },
  });
  if (!current) return "skipped";
  const result = await deliverDevicePush(config, eligible, {
    kind, orgId, notificationId, tag: notificationId, locale: eligible.locale,
  }, expiresAt);
  if (result === "accepted") {
    // The provider has already accepted the send. Never retry just because a
    // secondary receipt could not be written.
    await config.redis.set(receipt, 1, { ex: LIFETIME / 1000 }).catch(() => {});
  }
  return result === "expired" || result === "stale" ? "skipped" : result;
}

async function processRow(row: Dispatch, config: PushConfig | null): Promise<Outcome | null> {
  const { notificationId, deviceId, attempts } = row;
  const claim = { notificationId, deviceId, leaseToken: randomUUID() };
  const claimed = await prisma.notificationDispatch.updateMany({
    where: { notificationId, deviceId, attempts, nextAttemptAt: { lte: new Date() } },
    data: { leaseToken: claim.leaseToken, nextAttemptAt: new Date(Date.now() + LEASE), attempts: { increment: 1 } },
  });
  if (!claimed.count) return null;

  const expiresAt = row.notification.createdAt.getTime() + LIFETIME;
  let result: Outcome = "skipped";
  if (config && expiresAt > Date.now() && attempts < MAX_ATTEMPTS) {
    try {
      result = await dispatch(config, row, claim, expiresAt);
    } catch {
      // Temporary database and subscription-store errors must not lose a job.
      result = "retry";
    }
  }
  if (result === "expanded") return result;
  if (result === "retry") {
    const next = Date.now() + 30_000 * 2 ** attempts;
    if (attempts + 1 < MAX_ATTEMPTS && next < expiresAt) {
      await prisma.notificationDispatch.updateMany({
        where: claim, data: { leaseToken: null, nextAttemptAt: new Date(next) },
      });
      return "retry";
    }
    result = "failed";
  }
  await prisma.notificationDispatch.deleteMany({ where: claim });
  return result;
}

async function pruneHistory() {
  const createdAt = { lt: new Date(Date.now() - 90 * 86_400_000) };
  const old = await prisma.workspaceNotification.findMany({
    where: { createdAt }, orderBy: { createdAt: "asc" }, take: 200, select: { id: true },
  });
  if (!old.length) return 0;
  const deleted = await prisma.workspaceNotification.deleteMany({
    where: { id: { in: old.map(item => item.id) }, createdAt },
  });
  return deleted.count;
}

// Immediate calls are scoped to the new notification. Only the protected cron
// sweeps other events, recovers abandoned leases and runs retention maintenance.
export async function drainNotificationQueue(notificationId?: string) {
  if (notificationId !== undefined && !/^[a-f0-9]{64}$/.test(notificationId)) throw new Error("Invalid notification ID");
  const stats = { expanded: 0, accepted: 0, skipped: 0, failed: 0, retry: 0, pruned: 0 };
  const config = pushConfig();
  const deadline = Date.now() + 30_000;
  for (let batch = 0; batch < 16 && Date.now() < deadline; batch++) {
    const rows = await prisma.notificationDispatch.findMany({
      where: {
        notificationId, nextAttemptAt: { lte: new Date() },
        // Leave unexpired work intact during a configuration outage.
        ...(!config && { notification: { createdAt: { lte: new Date(Date.now() - LIFETIME) } } }),
      },
      select: {
        notificationId: true, deviceId: true, binding: true, attempts: true,
        notification: { select: { orgId: true, kind: true, createdAt: true } },
      },
      orderBy: [{ nextAttemptAt: "asc" }, { notificationId: "asc" }, { deviceId: "asc" }],
      take: BATCH,
    });
    if (!rows.length) break;
    const results = await Promise.allSettled(rows.map(row => processRow(row, config)));
    for (const result of results) {
      if (result.status === "rejected") throw new Error("Notification queue acknowledgement failed");
      if (result.value) stats[result.value]++;
    }
  }
  if (!notificationId) stats.pruned = await pruneHistory();
  return stats;
}
