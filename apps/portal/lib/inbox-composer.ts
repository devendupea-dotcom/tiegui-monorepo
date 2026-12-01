export type SendAttempt = {
  threadKey: string;
  body: string;
  idempotencyKey: string;
};

export type Composer = {
  draft: string;
  sending: boolean;
  status: string | null;
  attempt: SendAttempt | null;
};

export const emptyComposer: Composer = { draft: "", sending: false, status: null, attempt: null };

export function beginComposerSend(current: Composer, threadKey: string, createId: () => string): Composer {
  const body = current.draft.trim();
  if (!body || current.sending) return current;
  const attempt = current.attempt?.body === body
    ? current.attempt
    : { threadKey, body, idempotencyKey: createId() };
  return { ...current, sending: true, status: null, attempt };
}

export function finishComposerSend(current: Composer, attempt: SendAttempt, status: string, accepted: boolean, reuseAttempt = true): Composer {
  if (current.attempt?.idempotencyKey !== attempt.idempotencyKey) return current;
  return {
    ...current,
    sending: false,
    status,
    draft: accepted && current.draft.trim() === attempt.body ? "" : current.draft,
    attempt: accepted || !reuseAttempt ? null : attempt,
  };
}
