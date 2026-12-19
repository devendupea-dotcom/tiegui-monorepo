"use client";

import { createContext, useContext, useEffect } from "react";
import { replayOfflineOutbox } from "./app/_lib/offline-outbox";

const OutboxOwner = createContext("");

export function useOutboxOwner() {
  return useContext(OutboxOwner);
}

export default function OfflineSyncBootstrap({ userId, children }: { userId: string; children: React.ReactNode }) {
  useEffect(() => {
    if (!userId) return;
    let running = false;
    const controller = new AbortController();
    async function runReplay() {
      if (running || controller.signal.aborted || !navigator.onLine) return;
      running = true;
      try {
        await replayOfflineOutbox(userId, controller.signal);
      } catch {
        // Restricted or temporarily unavailable storage must not break the page.
      } finally {
        running = false;
      }
    }

    void runReplay();
    const interval = window.setInterval(runReplay, 30_000);
    window.addEventListener("online", runReplay);
    return () => {
      controller.abort();
      window.clearInterval(interval);
      window.removeEventListener("online", runReplay);
    };
  }, [userId]);

  return <OutboxOwner.Provider value={userId}>{children}</OutboxOwner.Provider>;
}
