"use client";

import { useEffect, useTransition } from "react";
import { useRouter } from "next/navigation";
import styles from "./meta.module.css";

export default function Refresh({ es }: { es: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (pending) return;
    const refresh = () => {
      if (document.visibilityState === "visible" && navigator.onLine) {
        startTransition(() => router.refresh());
      }
    };
    // Returning from Business Suite and reconnecting should show recent messages.
    const timer = window.setInterval(refresh, 60_000);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("online", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("online", refresh);
    };
  }, [pending, router]);

  return (
    <button
      type="button"
      className={styles.refresh}
      aria-busy={pending}
      disabled={pending}
      onClick={() => startTransition(() => router.refresh())}
    >
      <svg
        viewBox="0 0 24 24"
        width="18"
        height="18"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M21 4v6h-6M3 20v-6h6M20.8 10a9 9 0 0 0-16.6-2M3.2 14a9 9 0 0 0 16.6 2" />
      </svg>
      {pending ? (es ? "Actualizando…" : "Refreshing…") : es ? "Actualizar" : "Refresh"}
    </button>
  );
}
