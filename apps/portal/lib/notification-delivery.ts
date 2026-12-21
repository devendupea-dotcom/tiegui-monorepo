import "server-only";

import { randomUUID } from "node:crypto";
import { after } from "next/server";
import { prisma } from "./prisma";
import { deliverDevicePush, eligibleDevices } from "./push-delivery";
import { validPushWorkspace, type PushDevice } from "./push-policy";
import { activeDevices, deviceKey, pushConfig, type PushConfig } from "./push-store";
import { hashToken } from "./tokens";

const LIFETIME = 15 * 60_000;
const LEASE = 90_000;
// Initial attempt plus two five-minute sweeps, leaving time for a single
// operator-requested retry inside the original provider lifetime.
const MAX_ATTEMPTS = 3;
const BATCH = 8;

type Dispatch = {
  notificationId: string;
  deviceId: string;
  binding: string | null;
  attempts: number;
  retryRequestedAt: Date | null;
  leaseToken: string | null;
  failureCode: string | null;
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

async function dispatch(config: PushConfig, row: Dispatch, claim: Claim, expiresAt: number): Promise<Outcome | "uncertain"> {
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
    where: {
      notificationId, deviceId, attempts, failedAt: null,
      retryRequestedAt: row.retryRequestedAt, nextAttemptAt: { lte: new Date() },
    },
    data: { leaseToken: claim.leaseToken, nextAttemptAt: new Date(Date.now() + LEASE), attempts: { increment: 1 } },
  });
  if (!claimed.count) return null;

  const expiresAt = row.notification.createdAt.getTime() + LIFETIME;
  const limit = MAX_ATTEMPTS + (row.retryRequestedAt ? 1 : 0);
  async function fail(code: "EXPIRED" | "REJECTED" | "INTERRUPTED" | "RETRY_EXHAUSTED", next = Date.now()) {
    // Retain only the reason and timestamps on this hashed dispatch. Existing
    // history retention deletes it with its parent, including on org deletion.
    await prisma.notificationDispatch.updateMany({
      where: claim,
      data: { leaseToken: null, failedAt: new Date(), failureCode: code, nextAttemptAt: new Date(next) },
    });
    return "failed" as const;
  }

  if (!config || expiresAt <= Date.now()) return fail("EXPIRED");
  // A crash during the last attempt leaves its outcome unknown. Never expose
  // this as a known transient error for an operator to replay.
  if (attempts >= limit) return fail("INTERRUPTED");
  let result: Outcome | "uncertain";
  try {
    result = await dispatch(config, row, claim, expiresAt);
  } catch {
    result = "retry";
  }
  if (result === "expanded") return result;
  if (result === "failed") return fail("REJECTED");
  if (result === "retry" || result === "uncertain") {
    const next = Date.now() + 30_000 * 2 ** attempts;
    // Do not forget an earlier lost provider response or abandoned lease,
    // even if a later attempt returned an explicit temporary rejection.
    const uncertain = result === "uncertain" || !!row.leaseToken || row.failureCode === "INTERRUPTED";
    if (attempts + 1 >= limit || next >= expiresAt) {
      return fail(uncertain ? "INTERRUPTED" : "RETRY_EXHAUSTED", next);
    }
    await prisma.notificationDispatch.updateMany({
      where: claim, data: {
        leaseToken: null, nextAttemptAt: new Date(next), failureCode: uncertain ? "INTERRUPTED" : null,
      },
    });
    return "retry";
  }
  await prisma.notificationDispatch.deleteMany({ where: claim });
  return result;
}

export function canRetryNotificationDispatch(row: {
  failureCode: string | null;
  failedAt: Date | null;
  retryRequestedAt: Date | null;
  nextAttemptAt: Date;
  notification: { createdAt: Date };
}, now = Date.now()): boolean {
  return row.failureCode === "RETRY_EXHAUSTED" && !!row.failedAt && !row.retryRequestedAt &&
    row.nextAttemptAt.getTime() <= now && row.notification.createdAt.getTime() + LIFETIME > now;
}

// The caller must authorize the HQ operator. This compare-and-set is the
// authority for timing and retry eligibility even when two tabs race.
export async function retryNotificationDispatch(notificationId: string, deviceId: string): Promise<boolean> {
  if (!/^[a-f0-9]{64}$/.test(notificationId) ||
      (deviceId !== "" && !/^[a-f0-9]{64}$/.test(deviceId)) || !pushConfig()) return false;
  const now = new Date();
  const updated = await prisma.notificationDispatch.updateMany({
    where: {
      notificationId, deviceId, leaseToken: null, failureCode: "RETRY_EXHAUSTED",
      failedAt: { not: null }, retryRequestedAt: null, nextAttemptAt: { lte: now },
      notification: { createdAt: { gt: new Date(now.getTime() - LIFETIME) } },
    },
    data: { failedAt: null, failureCode: null, retryRequestedAt: now },
  });
  if (!updated.count) return false;
  try {
    after(async () => {
      try {
        await drain(notificationId, deviceId || undefined);
      } catch {
        console.warn("Notification retry remains queued.");
      }
    });
  } catch {
    // The retry is durable even if the caller has no response lifecycle.
    console.warn("Notification retry queued for the scheduled sweep.");
  }
  return true;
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
  return drain(notificationId);
}

async function drain(notificationId?: string, deviceId?: string) {
  const stats = { expanded: 0, accepted: 0, skipped: 0, failed: 0, retry: 0, pruned: 0 };
  const config = pushConfig();
  const deadline = Date.now() + 30_000;
  for (let batch = 0; batch < 16 && Date.now() < deadline; batch++) {
    const rows = await prisma.notificationDispatch.findMany({
      where: {
        notificationId, deviceId, failedAt: null, nextAttemptAt: { lte: new Date() },
        // Leave unexpired work intact during a configuration outage.
        ...(!config && { notification: { createdAt: { lte: new Date(Date.now() - LIFETIME) } } }),
      },
      select: {
        notificationId: true, deviceId: true, binding: true, attempts: true,
        retryRequestedAt: true, leaseToken: true, failureCode: true,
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
