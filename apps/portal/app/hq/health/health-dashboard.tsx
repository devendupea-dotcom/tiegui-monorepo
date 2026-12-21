"use client";

import { useLocale } from "next-intl";
import { useId, useRef, useState } from "react";
import { trapDialogFocus } from "@/lib/dialog-focus";
import { healthAreas, type HealthArea, type HealthIssue, type HealthReport, type HealthStatus } from "@/lib/system-health-types";
import { useHealth } from "./use-health";
import styles from "./health.module.css";

const symbols = {
  messaging: "M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-6 4V6a2 2 0 0 1 2-2ZM7 9h10M7 13h6",
  notifications: "M18.5 10a6.5 6.5 0 0 0-13 0c0 5-2.5 5.3-2.5 7h18c0-1.7-2.5-2-2.5-7ZM10 20a2.5 2.5 0 0 0 4 0M12 2v1.5",
  payments: "M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM2 10h20M6 15h4",
  intake: "M3 13h5l2 3h4l2-3h5M8 5H6l-3 8v7h18v-7l-3-8h-2M12 2v9m-3-3 3 3 3-3",
  calendar: "M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM7 3v4m10-4v4M3 10h18m-13 5 2.5 2.5L16 13",
  automations: "M13 2 4 14h7l-1 8 10-13h-8l1-7Z",
  refresh: "M20 4v6h-6M4 20v-6h6M20 10a8 8 0 0 0-14-3M4 14a8 8 0 0 0 14 3",
  healthy: "m5 12 4.5 4.5L19 7",
  warning: "M12 8v5m0 3.5v.1M2 20 12 3l10 17H2Z",
  critical: "M12 7v6m0 3.5v.1M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z",
  unknown: "M12 16.5v.1M9 9a3 3 0 1 1 4 2.8q-1 .4-1 1.7M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z",
};

function Icon({ name }: { name: keyof typeof symbols }) {
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" aria-hidden="true"><path d={symbols[name]} /></svg>;
}

const areas = {
  en: { messaging: "Messaging", notifications: "Notifications", payments: "Payments", intake: "Website leads", calendar: "Calendar sync", automations: "Automations" },
  es: { messaging: "Mensajes", notifications: "Notificaciones", payments: "Pagos", intake: "Leads web", calendar: "Sincronización", automations: "Automatizaciones" },
};
const statusLabels = {
  en: { healthy: "Healthy", warning: "Review", critical: "Urgent", unknown: "Unknown" },
  es: { healthy: "En orden", warning: "Revisar", critical: "Urgente", unknown: "Sin verificar" },
};

// A partial or malformed response must never become a green dashboard.
function parseReport(report: HealthReport) {
  const validTime = (value: string) => typeof value === "string" && Number.isFinite(Date.parse(value));
  const validRow = (row: { area: HealthArea; status: HealthStatus; detail: string; href: string | null }) =>
    healthAreas.includes(row.area) && Object.hasOwn(statusLabels.en, row.status) && typeof row.detail === "string" &&
    (row.href === null || (typeof row.href === "string" && /^\/(?:hq|app)(?:\/|$)/.test(row.href)));
  const validIssue = (row: HealthIssue) => validRow(row) && typeof row.title === "string" &&
    typeof row.id === "string" && !!row.id && typeof row.retryable === "boolean" && validTime(row.occurredAt);
  if (!validTime(report?.checkedAt) || !Array.isArray(report.monitors) ||
      report.monitors.length !== healthAreas.length || new Set(report.monitors.map(row => row.area)).size !== healthAreas.length ||
      !report.monitors.every(row => validRow(row) && Number.isSafeInteger(row.count) && row.count >= 0 &&
        (row.lastRunAt === null || validTime(row.lastRunAt))) ||
      !Array.isArray(report.issues) || !report.issues.every(validIssue) ||
      !Array.isArray(report.history) || !report.history.every(validIssue)) throw Error();
  return report;
}

function RetryAction({ issue, es, disabled, onComplete }: {
  issue: HealthIssue; es: boolean; disabled: boolean; onComplete: (ok: boolean) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const lock = useRef(false);
  const [saving, setSaving] = useState(false);
  const id = useId();
  const consent = issue.area === "messaging";
  const label = consent ? (es ? "Reintentar" : "Retry") : (es ? "Reintentar entrega" : "Retry delivery");

  async function confirm() {
    if (lock.current || disabled) return;
    lock.current = true;
    setSaving(true);
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 20_000);
    let ok = false;
    try {
      const response = await fetch("/api/hq/health/retry", {
        method: "POST", mode: "same-origin", redirect: "error", cache: "no-store", signal: controller.signal,
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: issue.id }),
      });
      ok = response.ok && (await response.json()).ok === true;
    } catch {
      // A lost response is ambiguous. Refresh status without replaying the POST.
    } finally {
      window.clearTimeout(timeout);
      dialog.current?.close();
      setSaving(false);
      lock.current = false;
      onComplete(ok);
    }
  }

  return (
    <>
      <button data-glass="" type="button" className={styles.control} ref={trigger} disabled={disabled || saving}
        aria-haspopup="dialog" aria-label={label + " · " + issue.title} onClick={() => dialog.current?.showModal()}>
        <Icon name="refresh" />{label}
      </button>
      <dialog ref={dialog} aria-labelledby={id} aria-describedby={id + "-body"} className={styles.dialog}
        onKeyDown={trapDialogFocus} onCancel={event => { if (saving) event.preventDefault(); }}
        onClose={() => trigger.current?.focus({ preventScroll: true })}>
        <h2 id={id}>{es ? "¿Reintentar esta tarea?" : "Retry this task?"}</h2>
        <div id={id + "-body"}>
          <strong>{issue.title}</strong>
          <p>{consent
            ? (es ? "Se aplicarán las preferencias pendientes de este número en orden. No se enviará ningún SMS."
              : "Apply pending preferences for this number in order. No text will be sent.")
            : (es ? "Se volverá a intentar la entrega solo si el aviso sigue vigente y sin leer."
              : "Delivery will be retried only if the alert is still current and unread.")}</p>
        </div>
        <div className={styles.controls}>
          <button type="button" data-glass="" className={styles.control} disabled={saving}
            onClick={() => dialog.current?.close()}>{es ? "Cancelar" : "Cancel"}</button>
          <button type="button" data-glass="primary" className={styles.control} disabled={saving || disabled}
            onClick={confirm}>{saving ? (es ? "En curso…" : "Retrying…") : label}</button>
        </div>
      </dialog>
    </>
  );
}

export default function HealthDashboard() {
  const locale = useLocale();
  const es = locale.startsWith("es");
  const names = areas[es ? "es" : "en"];
  const labels = statusLabels[es ? "es" : "en"];
  const { data, loading, error, refresh } = useHealth("/api/hq/health", parseReport);
  const [area, setArea] = useState("all");
  const [retry, setRetry] = useState<boolean | null>(null);
  const formatter = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });
  const time = (iso: string) => <time dateTime={iso}>{formatter.format(new Date(iso))}</time>;
  const history = data?.history.filter(item => area === "all" || item.area === area) ?? [];
  const alerts = data?.issues.filter(item => item.status === "critical" || item.status === "warning") ?? [];
  const unknown = data?.issues.filter(item => item.status === "unknown") ?? [];
  const healthy = data?.monitors.filter(item => item.status === "healthy").length ?? 0;
  const status = data?.monitors.some(item => item.status === "critical") || alerts.some(item => item.status === "critical") ? "critical"
    : alerts.length || data?.monitors.some(item => item.status === "warning") ? "warning"
    : healthy === healthAreas.length && !unknown.length ? "healthy" : "unknown";
  const refreshLabel = es ? "Actualizar" : "Refresh";
  const results = es
    ? { healthy: "Todo en orden", warning: "Hay tareas por revisar", critical: "Se necesita atención", unknown: "Faltan verificaciones" }
    : { healthy: "All systems healthy", warning: "Review needed", critical: "Action needed", unknown: "Some checks are unavailable" };
  const reload = () => { setRetry(null); void refresh(true); };
  const retryComplete = (ok: boolean) => { setRetry(ok); void refresh(true); };

  return (
    <div className={styles.root} data-workspace-no-fade="" data-system-health="">
      <header className={styles.header}>
        <h1>{es ? "Estado del sistema" : "System health"}</h1>
        <button type="button" className={styles.control} data-glass="" aria-label={refreshLabel} aria-busy={loading}
          disabled={loading} onClick={reload}><Icon name="refresh" /><span>{refreshLabel}</span></button>
      </header>

      {error && <div role="alert" className={styles.notice} data-status="critical">
        {error === "access"
          ? <a href="/login?next=%2Fhq%2Fhealth">{es ? "Inicia sesión en HQ para ver el estado." : "Sign in to HQ to view system health."}</a>
          : data ? (es ? "No se pudo actualizar. Se muestran los últimos datos disponibles." : "Refresh failed. Showing the last available results.")
            : (es ? "No se pudo consultar el estado. Vuelve a intentarlo." : "Couldn’t load system health. Try refreshing.")}
      </div>}
      {retry !== null && !error && <div className={styles.notice} role="status" data-status={retry ? "healthy" : "warning"}>
        {retry
          ? (es ? "Reintento solicitado. Revisa el estado actualizado." : "Retry requested. Check the updated status.")
          : (es ? "No pudimos confirmar el reintento. Revisa el estado antes de volver a intentarlo."
            : "We couldn’t confirm the retry. Check the current status before trying again.")}
      </div>}
      {!data && !error && <p role="status" className={styles.loading}>{es ? "Comprobando el sistema…" : "Checking system health…"}</p>}
      {data && <>
        <div data-glass-panel="" className={styles.summary} data-status={error ? "unknown" : status}>
          <span className={styles.symbol}><Icon name={error ? "unknown" : status} /></span>
          <div className={styles.summaryText}>
            <h2>{error ? (es ? "Último informe" : "Previous report") : results[status]}</h2>
            <p>{es ? "Revisión" : "Checked"} {time(data.checkedAt)}</p>
          </div>
          <strong className={styles.total}>{healthy}/{data.monitors.length} {es ? "en orden" : "healthy"}</strong>
        </div>

        {alerts.length > 0 && <section className={styles.section} aria-labelledby="health-attention">
          <h2 id="health-attention">{es ? "Por revisar" : "Needs attention"} <span className={styles.count}>{alerts.length}</span></h2>
          <ul className={styles.events}>
            {alerts.map(issue => {
              const canRetry = issue.retryable && (issue.area === "messaging" || issue.area === "notifications");
              return (
                <li key={issue.id} data-status={issue.status}>
                  <div className={styles.description}>
                    <div className={styles.meta}><strong>{names[issue.area]}</strong> · {labels[issue.status]} · {time(issue.occurredAt)}</div>
                    <h3>{issue.title}</h3>
                    <p>{issue.detail}</p>
                  </div>
                  {(issue.href || canRetry) && <div className={styles.controls}>
                    {issue.href && <a className={styles.control} data-glass="" href={issue.href}
                      aria-label={(es ? "Abrir " : "Open ") + issue.title}>{es ? "Abrir" : "Open"}</a>}
                    {canRetry && <RetryAction issue={issue} es={es} disabled={!!error || loading} onComplete={retryComplete} />}
                  </div>}
                </li>
              );
            })}
          </ul>
        </section>}

        <section className={styles.section} aria-labelledby="health-systems">
          <h2 id="health-systems">{es ? "Servicios" : "Systems"}</h2>
          <ul className={styles.monitors}>
            {data.monitors.map(item => (
              <li key={item.area} data-status={item.status} data-glass-panel="">
                <div className={styles.topLine}>
                  <h3><Icon name={item.area} />{names[item.area]}</h3>
                  <span className={styles.status}>{labels[item.status]}{item.count > 0 ? " · " + item.count : ""}</span>
                </div>
                <p>{item.detail}</p>
                {(item.href || item.lastRunAt) && <div className={styles.foot}>
                  {item.lastRunAt && <small>{es ? "Última ejecución" : "Last run"} {time(item.lastRunAt)}</small>}
                  {item.href && <a href={item.href} aria-label={(es ? "Ver " : "View ") + names[item.area]}>{es ? "Ver" : "View"} <span aria-hidden="true">→</span></a>}
                </div>}
              </li>
            ))}
          </ul>
        </section>

        {unknown.length > 0 && <details className={styles.unknown}>
          <summary>{es ? "Pendientes de verificación" : "Awaiting verification"} · {unknown.length}</summary>
          <ul>{unknown.map(item => <li key={item.id}><strong>{item.title}</strong> · {item.detail}</li>)}</ul>
        </details>}

        <section className={styles.section} aria-labelledby="health-history">
          <div className={styles.header}>
            <h2 id="health-history">{es ? "Historial reciente" : "Recent history"}</h2>
            <select value={area} aria-label={es ? "Filtrar historial por servicio" : "Filter history by system"}
              onChange={event => setArea(event.target.value)}>
              <option value="all">{es ? "Todos los servicios" : "All systems"}</option>
              {healthAreas.map(key => <option key={key} value={key}>{names[key]}</option>)}
            </select>
          </div>
          {history.length === 0 ? <p className={styles.empty}>{es ? "No hay eventos recientes." : "No recent events."}</p>
            : <ul className={styles.events}>
              {history.map(item => (
                <li key={item.id} data-status={item.status}>
                  <div className={styles.description}>
                    <div className={styles.meta}><strong>{names[item.area]}</strong> · {time(item.occurredAt)}</div>
                    <h3>{item.title}</h3>
                    <p>{item.detail}</p>
                  </div>
                  <span className={styles.status}>{item.status === "healthy" ? (es ? "Recuperado" : "Recovered") : labels[item.status]}</span>
                </li>
              ))}
            </ul>}
        </section>
      </>}
    </div>
  );
}
