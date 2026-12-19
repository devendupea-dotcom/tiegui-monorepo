"use client";

import { useEffect, useState } from "react";
import {
  normalizeScopedReferenceQuery,
  SCOPED_REFERENCE_LIMIT,
} from "@/lib/scoped-reference-picker";

type Reference = { id: string };
type SearchResult<T> = { key: string; rows: T[]; failed: boolean };

export function useScopedReferenceSearch<T extends Reference>(input: {
  path: string;
  responseKey: string;
  query: string;
  orgId: string;
}) {
  const { path, responseKey, orgId } = input;
  const query = normalizeScopedReferenceQuery(input.query);
  const key = JSON.stringify([path, responseKey, orgId, query]);
  const [result, setResult] = useState<SearchResult<T> | null>(null);
  const active = query.length >= 2;
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    const timeout = window.setTimeout(async () => {
      try {
        const params = new URLSearchParams({ q: query, orgId, page: "1" });
        const response = await fetch(`${path}?${params}`, {
          signal: controller.signal,
          cache: "no-store",
        });
        const payload = await response.json();
        const rows: unknown = payload?.[responseKey];
        if (
          !response.ok ||
          !payload?.ok ||
          !Array.isArray(rows) ||
          !rows.every((row) => row && typeof row.id === "string")
        ) {
          throw new Error("Reference lookup failed.");
        }
        if (!controller.signal.aborted)
          setResult({
            key,
            rows: rows.slice(0, SCOPED_REFERENCE_LIMIT) as T[],
            failed: false,
          });
      } catch {
        if (!controller.signal.aborted)
          setResult({ key, rows: [], failed: true });
      }
    }, 180);
    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [active, key, orgId, path, query, responseKey]);
  const current = result?.key === key ? result : null;
  return {
    active,
    loading: active && !current,
    failed: Boolean(active && current?.failed),
    rows: active ? current?.rows : undefined,
  };
}
