"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type NotificationItem = {
  id: string;
  kind: "lead" | "message" | "booking";
  orgName: string;
  createdAt: string;
  readAt: string | null;
  href: string;
};

type HistoryPage = { items: NotificationItem[]; unreadCount: number; nextCursor: string | null };
type ReadAction = { id: string } | { all: true; through: string };
const endpoint = "/api/notifications";

function validPage(page: HistoryPage) {
  return Number.isSafeInteger(page?.unreadCount) && page.unreadCount >= 0 &&
    (page.nextCursor === null || typeof page.nextCursor === "string") &&
    Array.isArray(page.items) && page.items.every(item =>
      typeof item.id === "string" && ["lead", "message", "booking"].includes(item.kind) &&
      typeof item.orgName === "string" && Number.isFinite(Date.parse(item.createdAt)) &&
      typeof item.href === "string" && item.href.startsWith("/app/notifications/open/"));
}

// A closed panel retains only the count. Never store a workspace name, target or
// read state in browser storage, the service worker or a cross-tab message.
export function useNotifications(viewerId: string, initialCount: number | null) {
  const [history, setHistory] = useState<HistoryPage | null>(null);
  const [count, setCount] = useState<number | null>(initialCount);
  const [error, setError] = useState<"load" | "more" | "read" | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [saving, setSaving] = useState(false);
  const opened = useRef(false);
  const pages = useRef(1);
  const request = useRef<AbortController | null>(null);
  const write = useRef<AbortController | null>(null);
  const channel = useRef<BroadcastChannel | null>(null);

  const clear = useCallback(() => {
    request.current?.abort();
    request.current = null;
    pages.current = 1;
    setHistory(null);
    setLoadingMore(false);
    setError(null);
  }, []);

  const refresh = useCallback(async (cursor?: string) => {
    if (document.hidden || (request.current && !cursor)) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const timeout = window.setTimeout(() => controller.abort(), 15000);
    if (cursor) setLoadingMore(true);
    try {
      // While browsing older history, refresh the same number of pages. An
      // access change must also remove rows outside the first page.
      const items = new Map<string, NotificationItem>();
      let next = cursor || null;
      let unreadCount = 0;
      const depth = cursor ? 1 : pages.current;
      for (let index = 0; index < depth; index++) {
        const query = !opened.current ? "?countOnly=1" : next ? "?cursor=" + encodeURIComponent(next) : "";
        const response = await fetch(endpoint + query, {
          cache: "no-store", mode: "same-origin", redirect: "manual", signal: controller.signal,
          headers: { "X-Notification-Viewer": viewerId },
        });
        if (request.current !== controller) return;
        if (!response.ok) {
          if (response.status === 401 || response.status === 403) {
            clear();
            setCount(null);
            setError("load");
            return;
          }
          throw Error();
        }
        const page: HistoryPage = await response.json();
        if (request.current !== controller) return;
        if (!validPage(page)) throw Error();
        if (!index) unreadCount = page.unreadCount;
        for (const item of page.items) items.set(item.id, item);
        next = page.nextCursor;
        if (!next) break;
      }
      setCount(unreadCount);
      if (opened.current) {
        if (cursor) pages.current++;
        setHistory(previous => {
          const older = cursor && previous ? previous.items.filter(item => !items.has(item.id)) : [];
          return { items: [...older, ...items.values()], nextCursor: next, unreadCount };
        });
      }
      setError(null);
    } catch {
      if (request.current === controller) setError(cursor ? "more" : "load");
    } finally {
      window.clearTimeout(timeout);
      if (request.current === controller) {
        request.current = null;
        setLoadingMore(false);
      }
    }
  }, [clear, viewerId]);

  useEffect(() => {
    function sync() { void refresh(); }
    function restored(event: PageTransitionEvent) { if (event.persisted) sync(); }
    function hide() { clear(); setCount(null); }
    function changed() {
      if (document.hidden) hide();
      else sync();
    }
    function auth(event: StorageEvent) {
      if (event.key === "nextauth.message") { hide(); sync(); }
    }
    try {
      channel.current = new BroadcastChannel("tiegui-notifications");
      channel.current.onmessage = sync;
    } catch { /* Focus and polling cover browsers without cross-tab support. */ }
    window.addEventListener("storage", auth);
    window.addEventListener("focus", sync);
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", restored);
    document.addEventListener("visibilitychange", changed);
    const interval = window.setInterval(sync, 60000);
    return () => {
      request.current?.abort();
      request.current = null;
      channel.current?.close();
      channel.current = null;
      window.clearInterval(interval);
      window.removeEventListener("storage", auth);
      window.removeEventListener("focus", sync);
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", restored);
      document.removeEventListener("visibilitychange", changed);
    };
  }, [clear, refresh]);

  function setOpen(value: boolean) {
    opened.current = value;
    clear();
    if (value || write.current) void refresh();
  }

  async function markRead(action: ReadAction, navigating = false) {
    if (write.current) return;
    const controller = new AbortController();
    write.current = controller;
    const timeout = window.setTimeout(() => controller.abort(), 8000);
    setSaving(true);
    setError(null);
    try {
      const response = await fetch(endpoint, {
        method: "POST", cache: "no-store", redirect: "error", keepalive: true,
        headers: { "Content-Type": "application/json", "X-Notification-Viewer": viewerId },
        body: JSON.stringify(action), signal: controller.signal,
      });
      if (response.status === 401 || response.status === 403) {
        clear();
        setCount(null);
        setError("load");
        return;
      }
      if (!response.ok || !(await response.json()).ok) throw Error();
      channel.current?.postMessage("refresh");
      if (navigating) return;
      // A read-all only covers the newest ID the user actually saw. Reload
      // the authoritative count so a newer arrival stays unread.
      request.current?.abort();
      request.current = null;
      await refresh();
    } catch {
      setError("read");
    } finally {
      window.clearTimeout(timeout);
      write.current = null;
      setSaving(false);
    }
  }

  return { history, count, error, loadingMore, saving, setOpen, refresh, markRead };
}
