"use client";

import { createStore, get, update } from "idb-keyval";

const OUTBOX_DB_NAME = "tiegui-offline-v1";
const OUTBOX_STORE_NAME = "mutation-outbox";
// Legacy "queue" records have no owner. Leave them untouched and never
// attribute a previous user's unsent work to the next person to sign in.
function queueKey(userId: string) {
  if (!userId.trim()) throw new Error("Sign in to save offline work.");
  return `queue:${userId}`;
}
const OUTBOX_EVENT = "tiegui:offline-outbox-updated";

const outboxStore = createStore(OUTBOX_DB_NAME, OUTBOX_STORE_NAME);

type OutboxAction = "appendJobNote" | "updateJobStatus";
type OutboxMethod = "POST" | "PATCH";

export type OfflineOutboxItem = {
  id: string;
  action: OutboxAction;
  jobId: string;
  endpoint: string;
  method: OutboxMethod;
  body: Record<string, unknown>;
  idempotencyKey: string;
  createdAt: string;
  attempts: number;
  lastError: string | null;
};

type QueueMutationInput = {
  action: OutboxAction;
  jobId: string;
  endpoint: string;
  method: OutboxMethod;
  body: Record<string, unknown>;
};

function createId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `outbox-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function isQueueItem(value: unknown): value is OfflineOutboxItem {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<OfflineOutboxItem>;
  return (
    typeof item.id === "string" &&
    typeof item.jobId === "string" &&
    /^[A-Za-z0-9_-]+$/.test(item.jobId) &&
    ((item.action === "appendJobNote" && item.method === "POST" && item.endpoint === `/api/jobs/${item.jobId}/notes`) ||
      (item.action === "updateJobStatus" && item.method === "PATCH" && item.endpoint === `/api/dispatch/jobs/${item.jobId}`)) &&
    typeof item.idempotencyKey === "string" &&
    typeof item.createdAt === "string" &&
    typeof item.attempts === "number"
  );
}

async function readQueue(userId: string): Promise<OfflineOutboxItem[]> {
  const raw = await get<unknown>(queueKey(userId), outboxStore);
  if (!Array.isArray(raw)) return [];
  return raw.filter(isQueueItem);
}

async function updateQueue(userId: string, change: (items: OfflineOutboxItem[]) => OfflineOutboxItem[]) {
  let count = 0;
  await update<OfflineOutboxItem[]>(queueKey(userId), (current) => {
    const nextQueue = change(Array.isArray(current) ? current.filter(isQueueItem) : []);
    count = nextQueue.length;
    return nextQueue;
  }, outboxStore);
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent(OUTBOX_EVENT, {
        detail: {
          pendingCount: count,
        },
      }),
    );
  }
  return count;
}

export function subscribeOfflineOutbox(listener: (pendingCount: number) => void): () => void {
  if (typeof window === "undefined") {
    return () => undefined;
  }

  const handler = (event: Event) => {
    const customEvent = event as CustomEvent<{ pendingCount?: unknown }>;
    const pendingCount = Number(customEvent.detail?.pendingCount || 0);
    listener(Number.isFinite(pendingCount) ? pendingCount : 0);
  };

  window.addEventListener(OUTBOX_EVENT, handler);
  return () => window.removeEventListener(OUTBOX_EVENT, handler);
}

export async function getOfflineOutboxCount(userId: string, jobId?: string): Promise<number> {
  const queue = await readQueue(userId);
  if (!jobId) {
    return queue.length;
  }
  return queue.filter((item) => item.jobId === jobId).length;
}

export async function enqueueOfflineMutation(userId: string, input: QueueMutationInput): Promise<OfflineOutboxItem> {
  const nextItem: OfflineOutboxItem = {
    id: createId(),
    action: input.action,
    jobId: input.jobId,
    endpoint: input.endpoint,
    method: input.method,
    body: input.body,
    idempotencyKey: createId(),
    createdAt: new Date().toISOString(),
    attempts: 0,
    lastError: null,
  };

  if (!isQueueItem(nextItem)) throw new Error("Unsupported offline action.");
  await updateQueue(userId, (queue) => [
    ...queue.filter((item) => input.action !== "updateJobStatus" || item.action !== input.action || item.jobId !== input.jobId),
    nextItem,
  ]);
  return nextItem;
}

function isOfflineLikeError(error: unknown): boolean {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return true;
  }
  if (!(error instanceof Error)) {
    return false;
  }
  const message = error.message.toLowerCase();
  return message.includes("failed to fetch") || message.includes("networkerror");
}

export async function replayOfflineOutbox(userId: string, signal?: AbortSignal): Promise<{
  processed: number;
  failed: number;
  remaining: number;
}> {
  const queue = await readQueue(userId);
  if (queue.length === 0) {
    return { processed: 0, failed: 0, remaining: 0 };
  }

  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return { processed: 0, failed: 0, remaining: queue.length };
  }

  const results = new Map<string, OfflineOutboxItem | null>();
  let processed = 0;
  let failed = 0;

  for (let index = 0; index < queue.length; index += 1) {
    const item = queue[index];
    if (signal?.aborted) break;
    if (!item) continue;

    try {
      const response = await fetch(item.endpoint, {
        method: item.method,
        signal,
        redirect: "error",
        headers: {
          "content-type": "application/json",
          "x-idempotency-key": item.idempotencyKey,
          "x-offline-user-id": userId,
        },
        body: JSON.stringify(item.body),
      });

      const payload = (await response.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (response.status === 401 || response.status === 403) break;
      if (!response.ok || !payload?.ok) {
        const message = payload?.error || `Request failed with status ${response.status}.`;
        throw new Error(message);
      }

      results.set(item.id, null);
      processed += 1;
    } catch (error) {
      if (signal?.aborted) break;
      failed += 1;
      const message = error instanceof Error ? error.message : "Failed to replay offline mutation.";
      const failedItem: OfflineOutboxItem = {
        ...item,
        attempts: item.attempts + 1,
        lastError: message.slice(0, 2000),
      };
      results.set(item.id, failedItem);

      // If we lost network again, keep the rest of the queue untouched for a later retry.
      if (isOfflineLikeError(error)) {
        break;
      }
    }
  }

  // Merge by id so a new note or replacement status added during a slow
  // request is never overwritten with the old queue snapshot.
  const remaining = !results.size ? queue.length : await updateQueue(userId, (current) =>
    current.flatMap((item) => {
      const result = results.get(item.id);
      return result === null ? [] : [result ?? item];
    }),
  );
  return { processed, failed, remaining };
}
