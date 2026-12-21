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
// The background sync uses a fresh signal for each signed-in session. A
// stale tab must stop posting after an account switch or expired session.
const pausedSessions = new WeakSet<AbortSignal>();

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
  accessDenied?: boolean;
};

type QueueMutationInput = {
  idempotencyKey?: string;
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

async function updateQueue(userId: string, change: (items: OfflineOutboxItem[]) => OfflineOutboxItem[], syncedJobs: string[] = []) {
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
          pendingCount: count, syncedJobs,
        },
      }),
    );
  }
  return count;
}

export function subscribeOfflineOutbox(listener: (pendingCount: number, syncedJobs: string[]) => void): () => void {
  if (typeof window === "undefined") {
    return () => undefined;
  }

  const handler = (event: Event) => {
    const customEvent = event as CustomEvent<{ pendingCount?: unknown; syncedJobs?: string[] }>;
    const pendingCount = Number(customEvent.detail?.pendingCount || 0);
    listener(Number.isFinite(pendingCount) ? pendingCount : 0, customEvent.detail?.syncedJobs ?? []);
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
    idempotencyKey: input.idempotencyKey ?? createId(),
    createdAt: new Date().toISOString(),
    attempts: 0,
    lastError: null,
  };

  if (!isQueueItem(nextItem)) throw new Error("Unsupported offline action.");
  let queued = nextItem;
  await updateQueue(userId, (queue) => {
    if (nextItem.action === "appendJobNote") {
      const existing = queue.find(item => item.action === nextItem.action &&
        item.jobId === nextItem.jobId && item.idempotencyKey === nextItem.idempotencyKey);
      if (existing) {
        if (existing.body.body !== nextItem.body.body) throw new Error("Conflicting note retry.");
        queued = existing;
        return queue;
      }
      return [...queue, nextItem];
    }
    return [
      ...queue.filter(item => item.action !== nextItem.action || item.jobId !== nextItem.jobId),
      nextItem,
    ];
  });
  return queued;
}

export function newJobNote(userId: string, jobId: string, body: string, key = createId()) {
  return { userId, jobId, body: body.trim(), key };
}
export type JobNote = ReturnType<typeof newJobNote>;

export type NoteResult = "saved" | "queued" | "unconfirmed" | "rejected";

export async function submitJobNote(note: JobNote, offline: boolean): Promise<NoteResult> {
  const { userId, jobId, body, key } = note;
  if (!userId || !body || body.length > 4000 || !key) return "rejected";
  const request = {
    action: "appendJobNote", method: "POST", endpoint: `/api/jobs/${jobId}/notes`,
    jobId, body: { body }, idempotencyKey: key,
  } as const;
  // Persist the exact request before sending. A tab closed mid-request can
  // then recover with the same receipt, even if the server already committed.
  const queued = offline ? await enqueueOfflineMutation(userId, request).catch(() => null) : null;
  const uncertain = queued ? "queued" : "unconfirmed";
  if (queued && !navigator.onLine) return "queued";
  let result: "saved" | "rejected";
  try {
    const response = await fetch(request.endpoint, {
      method: request.method,
      redirect: "error",
      signal: AbortSignal.timeout(20_000),
      headers: {
        "content-type": "application/json",
        "x-idempotency-key": key,
        "x-offline-user-id": userId,
      },
      body: JSON.stringify(request.body),
    });
    const data = await response.json();
    if (response.ok && data?.ok === true) result = "saved";
    else if (data?.ok === false && [400, 401, 403, 404, 422].includes(response.status)) result = "rejected";
    else return uncertain;
  } catch {
    return uncertain;
  }
  if (queued) {
    // Only remove the request we confirmed, never an edit or another note.
    await updateQueue(userId, items => items.filter(item => item.id !== queued.id)).catch(() => {});
  }
  return result;
}

export async function getPendingJobNotes(userId: string, jobId: string) {
  const notes = (await readQueue(userId)).filter(item => item.action === "appendJobNote" && item.jobId === jobId);
  return { count: notes.length, failed: notes.some(item => item.attempts > 0) };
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

export async function replayOfflineOutbox(userId: string, signal?: AbortSignal, noteJobId?: string): Promise<{
  processed: number;
  failed: number;
  remaining: number;
}> {
  const queue = await readQueue(userId);
  if (queue.length === 0) {
    return { processed: 0, failed: 0, remaining: 0 };
  }

  if ((signal && pausedSessions.has(signal)) || (typeof navigator !== "undefined" && !navigator.onLine)) {
    return { processed: 0, failed: 0, remaining: queue.length };
  }

  const results = new Map<string, OfflineOutboxItem | null>();
  const syncedJobs: string[] = [];
  let processed = 0;
  let failed = 0;

  for (let index = 0; index < queue.length; index += 1) {
    const item = queue[index];
    if (signal?.aborted) break;
    if (!item || (noteJobId && (item.action !== "appendJobNote" || item.jobId !== noteJobId))) continue;
    // Keep denied work available for an explicit note retry or a replacement
    // status. Polling every 30 seconds cannot restore job permissions.
    if (item.accessDenied && !noteJobId) continue;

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

      const payload = (await response.json().catch(() => null)) as { ok?: boolean; error?: string; code?: string } | null;
      if (response.status === 401 || response.status === 403) {
        // Only a server-confirmed owner can have a job-level denial. An
        // unknown 403 (including older servers) must stop the whole replay.
        const denied = response.status === 403 && payload?.code === "OFFLINE_JOB_FORBIDDEN";
        results.set(item.id, {
          ...item, attempts: item.attempts + 1, lastError: "Access required.",
          accessDenied: denied || item.accessDenied,
        });
        failed += 1;
        if (denied) continue;
        if (signal) pausedSessions.add(signal);
        break;
      }
      if (!response.ok || !payload?.ok) {
        const message = payload?.error || `Request failed with status ${response.status}.`;
        throw new Error(message);
      }

      results.set(item.id, null);
      if (item.action === "appendJobNote") syncedJobs.push(item.jobId);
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
    }), syncedJobs,
  );
  return { processed, failed, remaining };
}
