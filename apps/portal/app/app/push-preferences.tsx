"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useLocale } from "next-intl";
import styles from "./push-preferences.module.css";

type Config = {
  publicKey: string;
  workspaces: { id: string; name: string }[];
  defaultOrgId: string | null;
};
type Locale = "en" | "es";
type Action = "status" | "subscribe" | "unsubscribe" | "test" | "test-delayed";
type Status = "checking" | "on" | "off" | "tested" | "scheduled" | "install" | "unsupported" | "blocked"
  | "dismissed" | "expired" | "error" | "unavailable";

export function selectedPushWorkspace(config: Config, requested: string | null) {
  const { workspaces, defaultOrgId } = config;
  for (const id of [requested, defaultOrgId]) {
    if (id && workspaces.some(workspace => workspace.id === id)) return id;
  }
  return workspaces.length === 1 ? workspaces[0]!.id : "";
}

export async function getPushConfig(signal: AbortSignal): Promise<Config | null> {
  const response = await fetch("/api/push", { cache: "no-store", redirect: "error", signal });
  if ([401, 403, 503].includes(response.status)) return null;
  if (!response.ok) throw new Error("Push settings unavailable");
  const config: Config = await response.json();
  return config.publicKey && config.workspaces.length ? config : null;
}

function applicationServerKey(publicKey: string) {
  const base64 = publicKey.replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "=")), c => c.charCodeAt(0));
}

export async function pushAction(
  action: Action, config: Config, orgId: string, locale: Locale, signal: AbortSignal,
): Promise<Status> {
  if (signal.aborted || !config.workspaces.some(workspace => workspace.id === orgId)) return "unavailable";
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent)
    || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (ios && !(navigator as Navigator & { standalone?: boolean }).standalone
    && !window.matchMedia("(display-mode: standalone)").matches) return "install";
  if (!window.isSecureContext || !("serviceWorker" in navigator)
    || !("PushManager" in window) || !("Notification" in window)) return "unsupported";

  if (window.Notification.permission === "denied") return "blocked";
  if (action === "subscribe" && window.Notification.permission !== "granted") {
    // Safari requires the prompt to run directly in the Enable button's gesture.
    const permission = await window.Notification.requestPermission();
    if (permission !== "granted") return permission === "denied" ? "blocked" : "dismissed";
  }
  signal.throwIfAborted();
  const registration = await navigator.serviceWorker.getRegistration("/");
  if (registration?.active?.state !== "activated" || !registration.pushManager) return "error";
  const manager = registration.pushManager;
  let subscription = await manager.getSubscription();
  signal.throwIfAborted();
  if (!subscription && action === "subscribe") {
    subscription = await manager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: applicationServerKey(config.publicKey),
    });
  }
  if (!subscription) return action === "test" || action === "test-delayed" ? "expired" : "off";
  signal.throwIfAborted();
  const response = await fetch("/api/push", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    cache: "no-store",
    redirect: "error",
    signal,
    body: JSON.stringify({ action, orgId, subscription: subscription.toJSON(), locale }),
  });
  if (response.status === 401 || response.status === 403) return "unavailable";
  if (!response.ok && response.status !== 410) return "error";
  const result: { enabled: boolean; hasSubscriptions: boolean } = await response.json();
  if (response.status === 410 || (action === "unsubscribe" && result.enabled === false)) {
    // Other workspaces may still be using this same device endpoint.
    if (result.hasSubscriptions === false) await subscription.unsubscribe();
    return response.status === 410 ? "expired" : "off";
  }
  if (typeof result.enabled !== "boolean") return "error";
  if (action === "test-delayed") return response.status === 202 && result.enabled ? "scheduled" : "error";
  if (action === "test") return result.enabled ? "tested" : "expired";
  if (action === "subscribe" && !result.enabled) return "error";
  return result.enabled ? "on" : "off";
}

export default function PushPreferences() {
  const id = useId();
  const es = useLocale().startsWith("es");
  const locale = es ? "es" : "en";
  const [config, setConfig] = useState<Config | null>(null);
  const [orgId, setOrgId] = useState("");
  const [status, setStatus] = useState<Status>("checking");
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const request = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    async function load() {
      try {
        const settings = await getPushConfig(signal);
        if (signal.aborted) return;
        if (!settings) {
          setStatus("unavailable");
          return;
        }
        const active = new URLSearchParams(window.location.search).get("orgId");
        const selected = selectedPushWorkspace(settings, active);
        setConfig(settings);
        setOrgId(selected);
        if (!selected) return;
        const current = await pushAction("status", settings, selected, locale, signal);
        if (!signal.aborted) setStatus(current);
      } catch {
        if (!signal.aborted) setStatus("error");
      }
    }
    void load();
    return () => request.current?.abort();
  }, [attempt, locale]);

  async function run(action: Action, workspace = orgId) {
    if (!config || !workspace || busy) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    try {
      const next = await pushAction(action, config, workspace, locale, controller.signal);
      if (!controller.signal.aborted) setStatus(next);
    } catch {
      if (!controller.signal.aborted) setStatus("error");
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  useEffect(() => {
    if (status !== "scheduled") return;
    // Only reset the controls here. Delivery does not depend on this timer.
    const timer = window.setTimeout(() => setStatus("on"), 30_000);
    return () => window.clearTimeout(timer);
  }, [status]);

  if (status === "unavailable" || (!config && status === "checking")) return null;
  const selected = config?.workspaces.find(workspace => workspace.id === orgId);
  const scheduled = status === "scheduled";
  const enabled = status === "on" || status === "tested" || scheduled;
  const allowEnable = status === "off" || status === "dismissed" || status === "expired";
  const messages = {
    checking: es ? "Consultando…" : "Checking…",
    on: es ? "Activadas en este dispositivo." : "On for this device.",
    off: es ? "Desactivadas en este dispositivo." : "Off for this device.",
    scheduled: es
      ? "Prueba en 30 segundos. Cierra TieGui sin cerrar sesión y bloquea la pantalla."
      : "Test scheduled in 30 seconds. Close TieGui without signing out and lock your screen.",
    tested: es ? "Se solicitó una notificación de prueba." : "Test notification requested.",
    install: es
      ? "Abre TieGui en Safari, toca Compartir y elige Agregar a inicio. Abre TieGui desde el ícono para activar las notificaciones."
      : "Open TieGui in Safari, tap Share, then Add to Home Screen. Open TieGui from its icon to enable notifications.",
    blocked: es
      ? "Las notificaciones están bloqueadas. Permítelas para TieGui en los ajustes del dispositivo o del navegador y vuelve a intentarlo."
      : "Notifications are blocked. Allow them for TieGui in device or browser settings, then try again.",
    unsupported: es
      ? "Este navegador no admite notificaciones. Prueba con otro navegador actualizado."
      : "This browser doesn’t support notifications. Try an up-to-date browser.",
    dismissed: es ? "No se concedió el permiso. Puedes volver a intentarlo." : "Permission wasn’t granted. You can try again.",
    expired: es ? "La suscripción venció. Vuelve a activar las notificaciones." : "This subscription expired. Enable notifications again.",
    error: es ? "No se pudieron confirmar los ajustes. Revisa tu conexión e inténtalo de nuevo."
      : "Couldn’t confirm notification settings. Check your connection and try again.",
  };

  function retry() {
    if (config && orgId) {
      void run("status");
    } else {
      setStatus("checking");
      setAttempt(count => count + 1);
    }
  }

  return (
    <section className={styles.panel} data-push-preferences aria-labelledby={id}>
      <h3 id={id}>
        <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none"
          stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.7">
          <path d="M6 9a6 6 0 0 1 12 0c0 5 2 6 3 8H3c1-2 3-3 3-8m4 11a2.5 2.5 0 0 0 4 0" />
        </svg>
        {es ? "Notificaciones" : "Notifications"}
      </h3>
      {config && (
        <>
          <p>{es ? "Nuevos clientes potenciales, mensajes de texto y citas nuevas o reprogramadas para trabajos y presupuestos."
            : "New leads, incoming texts, and scheduled or rescheduled jobs and estimates."}</p>
          {config.workspaces.length > 1 ? (
            <label>
              {es ? "Espacio de trabajo" : "Workspace"}
              <select data-push-workspace value={orgId} disabled={busy} onChange={event => {
                const value = event.target.value;
                setOrgId(value);
                setStatus("checking");
                void run("status", value);
              }}>
                {!orgId && <option value="" disabled>{es ? "Elige un espacio" : "Choose a workspace"}</option>}
                {config.workspaces.map(workspace => <option key={workspace.id} value={workspace.id}>{workspace.name}</option>)}
              </select>
            </label>
          ) : <strong>{selected?.name}</strong>}
        </>
      )}
      <p className={styles.status} data-push-status role="status" aria-atomic="true">
        {busy ? (es ? "Procesando…" : "Working…") : !selected && config ? null : messages[status]}
      </p>
      <div className={styles.actions}>
        {allowEnable && (
          <button type="button" data-push-action="subscribe" disabled={busy} onClick={() => void run("subscribe")}>
            {es ? "Activar notificaciones" : "Enable notifications"}
          </button>
        )}
        {enabled && (
          <>
            <button type="button" data-push-action="test-delayed" disabled={busy || scheduled} onClick={() => void run("test-delayed")}>
              {es ? "Probar en 30 segundos" : "Test in 30 seconds"}
            </button>
            <button type="button" data-push-action="test" disabled={busy || scheduled} onClick={() => void run("test")}>
              {es ? "Enviar prueba" : "Send test"}
            </button>
            <button type="button" data-push-action="unsubscribe" disabled={busy} onClick={() => void run("unsubscribe")}>
              {es ? "Desactivar" : "Turn off"}
            </button>
          </>
        )}
        {(status === "blocked" || status === "error") && (
          <button type="button" data-push-action="retry" disabled={busy} onClick={retry}>
            {es ? "Volver a intentar" : "Try again"}
          </button>
        )}
      </div>
    </section>
  );
}
