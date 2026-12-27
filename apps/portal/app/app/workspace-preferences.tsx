"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { useLocale } from "next-intl";
import { trapDialogFocus } from "@/lib/dialog-focus";
import { APP_TOUR_EVENT } from "./app-tour";
import ThemeToggle from "./theme-toggle";
import AccentPicker from "./accent-picker";
import PushPreferences from "./push-preferences";

export default function WorkspacePreferences({ accountId }: { accountId?: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const replay = useRef(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const id = useId();
  const spanish = useLocale().startsWith("es");
  const title = spanish ? "Preferencias" : "Preferences";

  // Keep an existing opt-in tied to the live session and selected language.
  // This never asks permission or subscribes an unregistered browser.
  useEffect(() => {
    if (!accountId || !("Notification" in window) || !("serviceWorker" in navigator)) return;
    let lastRefresh = 0;
    const controller = new AbortController();
    async function refresh() {
      if (document.hidden || Date.now() - lastRefresh < 3600000 || Notification.permission !== "granted") return;
      lastRefresh = Date.now();
      try {
        const registration = await navigator.serviceWorker.getRegistration("/");
        const subscription = await registration?.pushManager?.getSubscription();
        if (!subscription || controller.signal.aborted) return;
        await fetch("/api/push", {
          method: "POST", cache: "no-store", redirect: "error", signal: controller.signal,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "refresh", subscription: subscription.toJSON(), locale: spanish ? "es" : "en" }),
        });
      } catch { /* Offline or restricted browsers keep the original expiry. */ }
    }
    void refresh();
    document.addEventListener("visibilitychange", refresh);
    return () => {
      controller.abort();
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [accountId, spanish]);

  function openPreferences() {
    const panel = dialog.current;
    if (!panel || panel.open) return;
    panel.showModal();
    setOpen(true);
    closeButton.current?.focus({ preventScroll: true });
  }

  return (
    <div className="workspace-preferences">
      <button
        ref={trigger}
        type="button"
        className="workspace-preferences-trigger"
        aria-label={title}
        title={title}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={`${id}-dialog`}
        onClick={openPreferences}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
          strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m9.5 4 .5-2h4l.5 2 2.1 1.2 2-.6 2 3.5-1.5 1.5v4.8l1.5 1.5-2 3.5-2-.6-2.1 1.2-.5 2h-4l-.5-2-2.1-1.2-2 .6-2-3.5 1.5-1.5V9.6L3.4 8.1l2-3.5 2 .6Z" />
          <circle cx="12" cy="12" r="3.5" />
        </svg>
        <span>{title}</span>
      </button>
      <dialog
        ref={dialog}
        id={`${id}-dialog`}
        className="workspace-preferences-panel"
        aria-labelledby={`${id}-title`}
        onKeyDown={trapDialogFocus}
        onClose={() => {
          setOpen(false);
          trigger.current?.focus({ preventScroll: true });
          if (replay.current) {
            replay.current = false;
            window.dispatchEvent(new Event(APP_TOUR_EVENT));
          }
        }}
        onClick={(event) => {
          if (event.target !== event.currentTarget) return;
          const bounds = event.currentTarget.getBoundingClientRect();
          if (
            event.clientX < bounds.left || event.clientX > bounds.right ||
            event.clientY < bounds.top || event.clientY > bounds.bottom
          ) {
            event.currentTarget.close();
          }
        }}
      >
        <header className="workspace-preferences-header">
          <h2 id={`${id}-title`}>{title}</h2>
          <button ref={closeButton} type="button" onClick={() => dialog.current?.close()}>
            {spanish ? "Listo" : "Done"}
          </button>
        </header>
        <div className="workspace-preferences-body">
          <button type="button" className="btn secondary" data-tour-replay aria-haspopup="dialog"
            onClick={() => { replay.current = true; dialog.current?.close(); }}>
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
              <circle cx="12" cy="12" r="9" /><path d="m16 8-2 6-6 2 2-6Z" />
            </svg>
            {spanish ? "Recorrido de la app" : "App tour"}
          </button>
          {accountId && (
            <Link className="btn secondary" href="/app/settings/ai" prefetch={false}
              style={{ minHeight: 44, gap: 8 }} onClick={() => dialog.current?.close()}>
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"
                strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M10 3c0 6 2 9 8 9-6 0-8 3-8 9 0-6-2-9-8-9 6 0 8-3 8-9ZM19 2v6m-3-3h6" />
              </svg>
              {spanish ? "Conexiones de IA" : "AI connections"}
            </Link>
          )}
          <p>{spanish ? "Apariencia" : "Appearance"}</p>
          <ThemeToggle accountId={accountId} />
          {accountId && <AccentPicker key={accountId} accountId={accountId} />}
          {open && accountId && <PushPreferences key={accountId + "-push"} />}
        </div>
      </dialog>
    </div>
  );
}
