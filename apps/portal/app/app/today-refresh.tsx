"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

// Time-based reminders can become due while Today stays open, even when
// no one has changed a record. Keep background tabs and open editors quiet.
export default function TodayRefresh() {
  const router = useRouter();
  useEffect(() => {
    let lastRefresh = Date.now();
    const refresh = (minAge: number) => {
      if (document.visibilityState !== "visible" || !navigator.onLine ||
          Date.now() - lastRefresh < minAge ||
          document.querySelector('dialog[open], [role="dialog"][aria-modal="true"], [data-follow-up-actions][aria-busy="true"]') ||
          document.activeElement?.matches("input, textarea, select, [contenteditable=true]")) return;
      lastRefresh = Date.now();
      router.refresh();
    };
    const resume = () => refresh(30_000);
    const reconnect = () => refresh(0);
    const timer = window.setInterval(() => refresh(5 * 60_000), 60_000);
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("focus", resume);
    window.addEventListener("online", reconnect);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("focus", resume);
      window.removeEventListener("online", reconnect);
    };
  }, [router]);
  return null;
}
