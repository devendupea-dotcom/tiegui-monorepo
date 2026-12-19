"use client";

import { useRef, useState } from "react";

import { beginComposerSend, finishComposerSend, emptyComposer, type Composer, type SendAttempt } from "./inbox-composer";

/** Drafts live for the Inbox session and are isolated by workspace and customer. */
export function useInboxComposer(threadKey: string) {
  const [entries, setEntries] = useState<Record<string, Composer>>({});
  const latestEntries = useRef<Record<string, Composer>>({});
  const composer = entries[threadKey] || emptyComposer;

  function update(key: string, change: (current: Composer) => Composer) {
    const next = { ...latestEntries.current, [key]: change(latestEntries.current[key] || emptyComposer) };
    latestEntries.current = next;
    setEntries(next);
  }

  function setDraft(draft: string) {
    update(threadKey, current => ({ ...current, draft, status: null }));
  }

  function beginSend(createId: () => string): SendAttempt | null {
    const current = latestEntries.current[threadKey] || emptyComposer;
    if (!current.draft.trim() || current.sending) return null;
    const next = beginComposerSend(current, threadKey, createId);
    update(threadKey, () => next);
    return next.attempt;
  }

  function finishSend(attempt: SendAttempt, status: string, accepted: boolean, reuseAttempt = true) {
    update(attempt.threadKey, current => finishComposerSend(current, attempt, status, accepted, reuseAttempt));
  }

  return { ...composer, setDraft, beginSend, finishSend };
}
