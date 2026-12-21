import "server-only";
import { prisma } from "./prisma";
import { canRetryNotificationDispatch, retryNotificationDispatch } from "./notification-delivery";
import { resolveSmsConsent } from "./sms-consent-recovery";
import { healthAction } from "./system-health-events";
import { healthAreas, type HealthArea, type HealthIssue, type HealthMonitor, type HealthReport, type HealthStatus } from "./system-health-types";

const minute = 60_000;
const day = 1440 * minute;
const links: Partial<Record<HealthArea, string>> = {
  calendar: "/hq/integrations/google/health",
  messaging: "/hq/messaging",
};
type Text = (en: string, es: string) => string;
type Reading = { monitor: HealthMonitor; issues: HealthIssue[]; history: HealthIssue[] };
const rank = { critical: 3, warning: 2, unknown: 1, healthy: 0 };

const schedules = [
  ["intake", 15, "Intake and follow-ups", "Solicitudes y seguimientos"],
  ["owner-booking-reminders", 15, "Booking reminders", "Recordatorios de citas"],
  ["integrations/refresh", 15, "Integration refresh", "Actualización de integraciones"],
  ["ghost-buster", 90, "Lead follow-ups", "Seguimiento de clientes"],
  ["invoice-collections", 36 * 60, "Invoice reminders", "Recordatorios de facturas"],
  ["invoice-assist", 36 * 60, "Invoice drafts", "Borradores de facturas"],
] as const;

async function readArea(area: HealthArea, now: Date, t: Text, summary: boolean): Promise<Reading> {
  const issues: HealthIssue[] = [], history: HealthIssue[] = [];
  const since = (ms: number) => new Date(now.getTime() - ms);
  const href = links[area] ?? null;
  const monitor: HealthMonitor = { area, status: "healthy", detail: "", count: 0, href, lastRunAt: null };
  function add(id: string, status: HealthStatus, title: string, detail: string, at: Date, count = 1, retryable = false) {
    const issue = { id, area, status, title, detail, occurredAt: at.toISOString(), retryable, href };
    issues.push(issue);
    monitor.count += count;
    if (rank[status] > rank[monitor.status]) {
      monitor.status = status;
      monitor.detail = title;
    }
  }
  function past(id: string, status: HealthStatus, title: string, detail: string, at: Date) {
    history.push({ id, area, status, title, detail, occurredAt: at.toISOString(), retryable: false, href });
  }
  const checkHeartbeat = (name: string, label: string, threshold: number,
      row: { startedAt: Date; finishedAt: Date | null; status: string } | null) => {
    if (!row) {
      add(name, "unknown", label, t("No completed run recorded yet.", "Aún no hay ejecuciones registradas."), now);
      return;
    }
    if (!monitor.lastRunAt || row.startedAt.toISOString() > monitor.lastRunAt) monitor.lastRunAt = row.startedAt.toISOString();
    if (row.startedAt < since(threshold * minute)) {
      add(name, "critical", label, t("Overdue. Check the scheduler and its credentials.", "Hay un retraso. Revisa la programación y sus credenciales."), row.startedAt);
    } else if (row.status === "ERROR") {
      add(name, "warning", label, t("The latest run reported errors. Review it before retrying.", "Hubo errores en la última ejecución. Revísala antes de reintentar."), row.startedAt);
    }
  };
  const lastCron = (name: string) => prisma.internalCronRunLog.findFirst({
    where: { route: "/api/cron/" + name, orgId: null, finishedAt: { not: null } },
    select: { startedAt: true, finishedAt: true, status: true }, orderBy: { startedAt: "desc" },
  });

  if (area === "messaging") {
    const [pending, late, failures] = await Promise.all([
      prisma.smsConsentCommand.findFirst({ orderBy: { sequence: "asc" }, select: { id: true, createdAt: true } }),
      prisma.smsDispatchQueue.aggregate({ where: { status: "QUEUED", sendAfterAt: { lt: since(10 * minute) } }, _count: true, _min: { sendAfterAt: true } }),
      prisma.message.aggregate({ where: { direction: "OUTBOUND", status: "FAILED", createdAt: { gte: since(day) } }, _count: true, _max: { createdAt: true } }),
    ]);
    if (pending) add("consent:" + pending.id, "critical", t("Pending SMS preference", "Preferencia de SMS pendiente"),
      t("Apply the oldest pending preference and any later updates for the same number. No text will be sent.", "Aplica la preferencia pendiente más antigua y los cambios posteriores para ese número. No se enviará un SMS."), pending.createdAt, 1, true);
    if (late._min.sendAfterAt) add("sms-late", "warning", t("Texts waiting over 10 minutes", "Mensajes con más de 10 minutos de retraso"),
      t("Review the queue and consent before sending anything.", "Revisa la cola y el consentimiento antes de enviar."), late._min.sendAfterAt, late._count);
    if (failures._max.createdAt) add("sms-failed", "warning", t("Failed texts in the last day", "Mensajes fallidos en las últimas 24 horas"),
      t("Check delivery receipts in Messaging. A failure may already have been reviewed.", "Revisa los recibos en Mensajes. Es posible que ya se hayan revisado."), failures._max.createdAt, failures._count);
    monitor.detail ||= t("No pending preferences, overdue texts or recent failures.", "Sin preferencias pendientes, mensajes atrasados ni fallos recientes.");
  } else if (area === "notifications") {
    const failed = { failedAt: { gte: since(day) } };
    const [rows, total, late, run] = await Promise.all([
      prisma.notificationDispatch.findMany({
        where: failed, orderBy: { failedAt: "desc" }, take: 12,
        select: { notificationId: true, deviceId: true, failureCode: true, failedAt: true, retryRequestedAt: true, nextAttemptAt: true, notification: { select: { createdAt: true } } },
      }),
      prisma.notificationDispatch.count({ where: failed }),
      prisma.notificationDispatch.aggregate({ where: { failedAt: null, nextAttemptAt: { lt: since(6 * minute) } }, _count: true, _min: { nextAttemptAt: true } }),
      lastCron("notifications"),
    ]);
    if (late._min.nextAttemptAt) add("push-late", "critical", t("Delayed phone alerts", "Avisos atrasados"),
      t("Check the notification worker and push configuration.", "Revisa el servicio de avisos y su configuración."), late._min.nextAttemptAt, late._count);
    let manual = 0;
    for (const row of rows) {
      if (!row.failedAt) continue;
      const id = "push:" + row.notificationId + ":" + row.deviceId;
      if (canRetryNotificationDispatch(row, now.getTime())) {
        ++manual;
        add(id, "warning", t("A temporary delivery failure can be retried", "Se puede reintentar una entrega fallida"),
          t("Retry once while this alert is current. Access and read status are checked again.", "Reintenta una vez mientras el aviso esté vigente. Se verifican el acceso y la lectura."), row.failedAt, 1, true);
      }
      past(id, "warning", t("Phone alert delivery failed", "Falló la entrega de un aviso"),
        row.failureCode === "EXPIRED" ? t("The delivery window closed.", "Venció el plazo de entrega.") :
        t("The in-app alert remains available.", "El aviso sigue disponible en la aplicación."), row.failedAt);
    }
    if (rows.length && total > manual) add("push-failed", "warning", t("Undelivered alerts in the last day", "Avisos sin entregar en las últimas 24 horas"),
      t("Review recent failures. Old or uncertain deliveries are never resent.", "Revisa los fallos recientes. No se reenvían avisos vencidos o de entrega dudosa."), rows[0]?.failedAt || now, total - manual);
    checkHeartbeat("push-run", t("Notification delivery", "Entrega de avisos"), 15, run);
    monitor.detail ||= t("The queue is on time. No delivery failures in the last day.", "La cola está al día. Sin fallos de entrega en las últimas 24 horas.");
  } else if (area === "payments" || area === "intake") {
    const billing = area === "payments";
    const [events, extra] = await Promise.all([
      prisma.systemHealthEvent.aggregate({ where: { code: billing ? "STRIPE_EVENT" : "WEBSITE_INTAKE", resolvedAt: null }, _count: true, _min: { createdAt: true } }),
      billing ? prisma.invoiceCheckoutSession.aggregate({
        where: { status: "OPEN", OR: [{ lastError: { not: null } }, { expiresAt: { lt: since(15 * minute) } }] },
        _count: true, _min: { createdAt: true },
      }) : prisma.websiteLeadSubmissionReceipt.aggregate({ where: { createdLeadId: null, createdAt: { lt: since(5 * minute) } }, _count: true, _min: { createdAt: true } }),
    ]);
    if (events._min.createdAt) add(area + "-event", "critical",
      billing ? t("Payment update failed", "Falló una actualización de pago") : t("Website submission failed", "Falló un formulario web"),
      billing ? t("Review the provider event and invoice. Do not charge again.", "Revisa el evento y la factura. No vuelvas a cobrar.") :
        t("Check the signed submission and its receipt before resubmitting.", "Revisa el envío firmado y su recibo antes de volver a enviarlo."), events._min.createdAt, events._count);
    if (extra._min.createdAt) add(area + "-open", "warning", billing ? t("Open checkout needs review", "Hay un pago pendiente de revisión") :
      t("Incomplete website receipt", "Recibo web incompleto"), billing ? t("Reconcile failed or expired checkout sessions with the provider.", "Compara los pagos fallidos o vencidos con el proveedor.") :
      t("A submission has no linked lead after five minutes.", "Una solicitud sigue sin cliente vinculado tras cinco minutos."), extra._min.createdAt, extra._count);
    monitor.detail ||= billing ? t("No unresolved payment updates or checkout errors.", "Sin errores de pago ni actualizaciones pendientes.") :
      t("No failed submissions or incomplete receipts recorded.", "Sin envíos fallidos ni recibos incompletos.");
  } else if (area === "calendar") {
    const [jobs, run] = await Promise.all([
      prisma.googleSyncJob.aggregate({ where: { OR: [
        { status: "ERROR" }, { status: "PENDING", runAfter: { lt: since(15 * minute) } },
        { status: "PROCESSING", updatedAt: { lt: since(15 * minute) } },
      ] }, _count: true, _min: { updatedAt: true } }),
      prisma.googleSyncRun.findFirst({ where: { source: "CRON", finishedAt: { not: null } },
        select: { status: true, startedAt: true, finishedAt: true }, orderBy: { startedAt: "desc" } }),
    ]);
    checkHeartbeat("google-run", t("Calendar sync", "Sincronización del calendario"), 15, run);
    if (jobs._min.updatedAt) add("google-jobs", "warning", t("Calendar changes need review", "Cambios de calendario por revisar"),
      t("Inspect failed or delayed updates in Google Calendar health.", "Revisa las actualizaciones fallidas o atrasadas en el estado de Google Calendar."), jobs._min.updatedAt, jobs._count);
    monitor.detail ||= t("No failed or overdue calendar changes.", "Sin cambios fallidos ni atrasados.");
  } else {
    const runs = await Promise.all(schedules.map(([name]) => lastCron(name)));
    schedules.forEach(([name, limit, en, es], i) => checkHeartbeat(name, t(en, es), limit, runs[i] ?? null));
    monitor.detail ||= t("All six scheduled tasks completed on time.", "Las seis tareas programadas se completaron a tiempo.");
  }
  if (!summary && ["messaging", "notifications", "calendar"].includes(area)) {
    for (const row of issues) if (!row.retryable && !row.id.startsWith("push-") && row.status !== "unknown") {
      past("observed-" + row.id, row.status, row.title, row.detail, new Date(row.occurredAt));
    }
  }
  return { monitor, issues, history };
}

async function recentHistory(t: Text): Promise<HealthIssue[]> {
  const catalog = new Map<string, [HealthArea, string]>([
    ["STRIPE_EVENT", ["payments", t("Payment update", "Actualización de pago")]],
    ["WEBSITE_INTAKE", ["intake", t("Website submission", "Formulario web")]],
    ["PUSH_SWEEP", ["notifications", t("Notification worker", "Servicio de avisos")]],
    ["CONSENT_DELAY", ["messaging", t("SMS preferences", "Preferencias de SMS")]],
    ["CONSENT_RECOVERED", ["messaging", t("SMS preference applied", "Preferencia de SMS aplicada")]],
    ["PUSH_REQUEUED", ["notifications", t("Phone alert requeued", "Aviso de nuevo en la cola")]],
  ]);
  const [events, runs] = await Promise.all([
    prisma.systemHealthEvent.findMany({
      orderBy: { lastSeenAt: "desc" }, take: 25,
      select: { id: true, code: true, createdAt: true, lastSeenAt: true, resolvedAt: true },
    }),
    prisma.internalCronRunLog.findMany({
      where: { status: "ERROR", orgId: null, route: { in: schedules.map(([name]) => "/api/cron/" + name) } },
      orderBy: { createdAt: "desc" }, take: 10,
      select: { id: true, route: true, createdAt: true },
    }),
  ]);
  const history: HealthIssue[] = [];
  for (const event of events) {
    const item = catalog.get(event.code);
    if (!item) continue;
    const [area, title] = item;
    const action = event.code === "PUSH_REQUEUED" || event.code === "CONSENT_RECOVERED";
    if (!action) history.push({
      id: "failed-" + event.id, area, title, status: "warning", occurredAt: event.createdAt.toISOString(),
      detail: t("Processing failed. Check current status above.", "Falló el procesamiento. Revisa el estado actual arriba."), retryable: false, href: null,
    });
    if (event.resolvedAt) history.push({
      id: "resolved-" + event.id, area, title, status: "healthy", occurredAt: event.resolvedAt.toISOString(),
      detail: event.code === "PUSH_REQUEUED"
        ? t("Retry requested. Device delivery is unconfirmed.", "Se solicitó un reintento. Entrega sin confirmar.")
        : t("Processing completed.", "Procesamiento completado."), retryable: false, href: null,
    });
  }
  for (const run of runs) {
    const task = schedules.find(([name]) => run.route === "/api/cron/" + name);
    if (task) history.push({
      id: run.id, area: "automations", status: "warning", occurredAt: run.createdAt.toISOString(), retryable: false, href: null,
      title: t(task[2], task[3]), detail: t("Scheduled run reported errors.", "La ejecución programada informó errores."),
    });
  }
  return history;
}

export async function systemHealthReport(locale: string, summary = false, now = new Date()): Promise<HealthReport> {
  const t: Text = (en, es) => locale === "es" ? es : en;
  const checkedAt = now.toISOString();
  // Keep one unavailable data source from hiding failures in the others.
  const [readings, past] = await Promise.all([
    Promise.all(healthAreas.map(async (area): Promise<Reading> => {
      try {
        return await readArea(area, now, t, summary);
      } catch {
        const detail = t("Unable to check this service. Refresh or check the database.", "No se pudo revisar el servicio. Actualiza o verifica la base de datos.");
        return {
          monitor: { area, status: "unknown", count: 0, href: null, lastRunAt: null, detail },
          issues: [{ id: "offline-" + area, area, status: "unknown", href: null, title: t("Check unavailable", "Revisión no disponible"), detail, retryable: false, occurredAt: checkedAt }],
          history: [],
        };
      }
    })),
    summary ? [] : recentHistory(t),
  ]);
  return {
    checkedAt,
    monitors: readings.map(result => result.monitor),
    issues: readings.flatMap(result => result.issues).sort((a, b) => rank[b.status] - rank[a.status] || b.occurredAt.localeCompare(a.occurredAt)),
    history: [...past, ...readings.flatMap(result => result.history)].sort((a, b) => b.occurredAt.localeCompare(a.occurredAt)).slice(0, 40),
  };
}

// Recheck current state on every request, including clicks from stale tabs.
// No endpoint accepts a phone, message body, charge, URL or arbitrary job.
export async function retryHealthIssue(id: string, operator: string) {
  const push = /^push:([a-f0-9]{64}):([a-f0-9]{64}|)$/.exec(id);
  if (push?.[1] && push[2] !== undefined) {
    if (!await retryNotificationDispatch(push[1], push[2])) return false;
    await healthAction("PUSH_REQUEUED", id, operator);
    return true;
  }
  const consent = /^consent:([a-zA-Z0-9_-]{1,128})$/.exec(id);
  if (!consent?.[1]) return false;
  const pending = await prisma.smsConsentCommand.findUnique({
    where: { id: consent[1] }, select: { orgId: true, phoneE164: true },
  });
  if (!pending || !(await resolveSmsConsent(pending)).processed) return false;
  await healthAction("CONSENT_RECOVERED", id, operator);
  return true;
}
