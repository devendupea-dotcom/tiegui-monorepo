import type { MetaReplyInput as Attempt } from "@/lib/meta-reply-input";

type DeliveryMode = Attempt["mode"];
export type ReplyMode = DeliveryMode | "paused" | "disabled" | "expired" | "unavailable" | "uncertain";
export type ReplyTarget = {
  actorId: string;
  orgId: string;
  threadId: string;
  version: number;
  mode: ReplyMode;
  maxBytes: number;
  expiresAt: number | null;
};

const rejections = [
  "failed",
  "stale",
  "disabled",
  "expired",
  "invalid",
  "forbidden",
  "paused",
  "unavailable",
  "limited",
] as const;
export type ReplyOutcome = "simulated" | "accepted" | "uncertain" | (typeof rejections)[number];

export type ReplyDraft = {
  identity: string;
  text: string;
  version: number;
  mode: ReplyMode;
  status?: ReplyOutcome | "sending";
  attempt?: Attempt;
};

export function replyIdentity(target: Pick<ReplyTarget, "actorId" | "orgId" | "threadId">) {
  return JSON.stringify([target.orgId, target.actorId, target.threadId]);
}

export function newDraft(target: ReplyTarget, text = ""): ReplyDraft {
  return { identity: replyIdentity(target), text, version: target.version, mode: target.mode };
}

export function byteLength(text: string) {
  return new TextEncoder().encode(text.trim()).length;
}

export function draftChanged(draft: ReplyDraft, target: ReplyTarget) {
  return !!draft.text && (draft.version !== target.version || draft.mode !== target.mode);
}

// Each attempt carries the exact conversation and displayed revision. An
// ambiguous response can only be retried with the original body and key.
export function prepareReply(draft: ReplyDraft, target: ReplyTarget, makeKey: () => string): Attempt | null {
  const { actorId, orgId, threadId, version, mode, expiresAt, maxBytes } = target;
  const body = draft.text.trim();
  if (
    draft.identity !== replyIdentity(target) ||
    !body ||
    draft.status === "sending" ||
    draft.status === "stale" ||
    draftChanged(draft, target) ||
    (mode !== "practice" && mode !== "live") ||
    (expiresAt !== null && Date.now() >= expiresAt) ||
    byteLength(body) > maxBytes
  )
    return null;

  if (draft.status === "uncertain") {
    const prior = draft.attempt;
    return prior &&
      prior.body === body &&
      prior.orgId === orgId &&
      prior.actorId === actorId &&
      prior.threadId === threadId &&
      prior.mode === mode &&
      prior.version === version
      ? prior
      : null;
  }
  return { actorId, orgId, threadId, version, mode, body, clientKey: makeKey() };
}

export async function postReply(attempt: Attempt, signal: AbortSignal): Promise<ReplyOutcome> {
  try {
    const response = await fetch("/api/inbox/meta/reply", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      redirect: "error",
      signal,
      body: JSON.stringify(attempt),
    });
    const payload = await response.json();
    const status = payload?.status;
    if (response.status === 200 && status === (attempt.mode === "practice" ? "simulated" : "accepted"))
      return status;
    if (!response.ok && rejections.includes(status)) return status;
  } catch {
    // An interrupted response can follow a successful provider request.
  }
  return "uncertain";
}
