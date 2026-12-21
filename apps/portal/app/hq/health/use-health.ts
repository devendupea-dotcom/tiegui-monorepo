"use client";

import { useCallback, useEffect, useRef, useState } from "react";

// The HQ header polls only for a count. The dashboard requests the full report
// instead. Never retain an earlier account's snapshot after an access change.
export function useHealth<T>(url: string | null, parse: (value: T) => T) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<"access" | "unavailable" | null>(null);
  const [loading, setLoading] = useState(false);
  const request = useRef<AbortController | null>(null);

  const refresh = useCallback(async (force = false) => {
    if (!url || document.hidden || (request.current && !force)) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const timeout = window.setTimeout(() => controller.abort(), 20_000);
    setLoading(true);
    try {
      const response = await fetch(url, {
        cache: "no-store", mode: "same-origin", redirect: "manual", signal: controller.signal,
      });
      if (request.current !== controller) return;
      if (response.status === 401 || response.status === 403 || response.type === "opaqueredirect") {
        setData(null);
        setError("access");
        return;
      }
      if (!response.ok) throw Error();
      const next = parse(await response.json());
      if (request.current !== controller) return;
      setData(next);
      setError(null);
    } catch {
      if (request.current === controller) setError("unavailable");
    } finally {
      window.clearTimeout(timeout);
      if (request.current === controller) {
        request.current = null;
        setLoading(false);
      }
    }
  }, [parse, url]);

  useEffect(() => {
    if (!url) return;
    function stop() {
      request.current?.abort();
      request.current = null;
    }
    function hide() {
      stop();
      setData(null);
      setLoading(false);
    }
    function changed() {
      if (document.hidden) hide();
      else void refresh();
    }
    function auth(event: StorageEvent) {
      if (event.key === "nextauth.message") {
        hide();
        void refresh();
      }
    }
    function restore(event: PageTransitionEvent) {
      if (event.persisted) void refresh();
    }
    // Let quick pass-through navigation settle before starting a background
    // badge request. An explicitly opened health report loads immediately.
    const initial = window.setTimeout(refresh, url.endsWith("?summary=1") ? 1500 : 0);
    const timer = window.setInterval(refresh, 120_000);
    document.addEventListener("visibilitychange", changed);
    window.addEventListener("storage", auth);
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", restore);
    return () => {
      stop();
      window.clearTimeout(initial);
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", changed);
      window.removeEventListener("storage", auth);
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", restore);
    };
  }, [url, refresh]);

  return { data, loading, error, refresh };
}
