import { selectWorkdayFocus } from "@/lib/workday-focus";
import { loadTodayAttention } from "@/lib/today-attention";
import { loadDueQuotes } from "@/lib/quote-reminders";
import { quoteTasks } from "./quote-tasks";
import type { CalendarAccessRole, Prisma } from "@prisma/client";
import {
  ensureTimeZone,
  getUtcRangeForDate,
  localDateFromUtc,
  formatDateTimeForDisplay,
} from "@/lib/calendar/dates";
import { getRequestLocale, getRequestTranslator } from "@/lib/i18n";
import { translateStatusLabel } from "@/lib/i18n-labels";
import { formatCurrency, formatInvoiceNumber } from "@/lib/invoices";
import { prisma } from "@/lib/prisma";
import type { AppScope } from "./_lib/portal-scope";
import { buildWorkspaceHref } from "@/lib/workspace-tools";
import { isEndeavorPortal } from "@/lib/endeavor-portal";
import OwnerTodayView from "./owner-today-view";

export default async function OwnerCommandCenter({
  scope,
  viewerRole,
  mobile,
}: {
  scope: AppScope;
  viewerRole: CalendarAccessRole;
  mobile: boolean;
}) {
  const [t, locale, config] = await Promise.all([
    getRequestTranslator(),
    getRequestLocale(),
    prisma.orgDashboardConfig.findUnique({
      where: { orgId: scope.orgId },
      select: { calendarTimezone: true },
    }),
  ]);
  const now = new Date();
  const timeZone = ensureTimeZone(config?.calendarTimezone);
  const dateKey = localDateFromUtc(now, timeZone);
  const day = getUtcRangeForDate({ date: dateKey, timeZone });
  // Invoice due dates are date-only values stored at UTC midnight.
  const invoiceDueBefore = new Date(`${dateKey}T00:00:00.000Z`);
  const jobsWhere: Prisma.EventWhereInput = {
    orgId: scope.orgId,
    type: { in: ["JOB", "ESTIMATE"] },
    status: { not: "CANCELLED" },
    startAt: { gte: day.startUtc, lt: day.endUtc },
  };
  const overdueWhere: Prisma.InvoiceWhereInput = {
    orgId: scope.orgId,
    status: { in: ["SENT", "PARTIAL", "OVERDUE"] },
    balanceDue: { gt: 0 },
    dueDate: { lt: invoiceDueBefore },
  };
  const jobSelect = {
    id: true, title: true, customerName: true, addressLine: true,
    startAt: true, allDay: true, status: true, leadId: true, jobId: true,
  } satisfies Prisma.EventSelect;
  const [attention, quotes, jobCount, jobs, nextVisit, overdue, invoices] = await Promise.all([
    loadTodayAttention(scope.orgId, now),
    loadDueQuotes({ orgId: scope.orgId }, now, 3),
    prisma.event.count({ where: jobsWhere }),
    prisma.event.findMany({
      where: jobsWhere,
      orderBy: [{ startAt: "asc" }, { id: "asc" }],
      take: 6,
      select: jobSelect,
    }),
    prisma.event.findFirst({
      where: {
        ...jobsWhere,
        allDay: false,
        status: { notIn: ["CANCELLED", "COMPLETED", "NO_SHOW"] },
        OR: [{ startAt: { gte: now } }, { endAt: { gt: now } }],
      },
      orderBy: [{ startAt: "asc" }, { id: "asc" }],
      select: jobSelect,
    }),
    prisma.invoice.aggregate({
      where: overdueWhere,
      _sum: { balanceDue: true },
      _count: true,
    }),
    prisma.invoice.findMany({
      where: overdueWhere,
      orderBy: [{ dueDate: "asc" }, { id: "asc" }],
      take: 3,
      select: {
        id: true,
        invoiceNumber: true,
        balanceDue: true,
        dueDate: true,
        customer: { select: { name: true } },
      },
    }),
  ]);
  const attentionCount = attention.count;
  const leadRows = await prisma.lead.findMany({
    where: {
      orgId: scope.orgId,
      id: { in: attention.preview.map((row) => row.id) },
    },
    select: {
      id: true,
      contactName: true,
      businessName: true,
      phoneE164: true,
      city: true,
      conversationState: { select: { stage: true, workSummary: true } },
      messages: {
        where: { direction: "INBOUND" },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { body: true, createdAt: true },
      },
      calls: {
        where: { direction: "INBOUND" },
        orderBy: { startedAt: "desc" },
        take: 1,
        select: { status: true, startedAt: true },
      },
    },
  });
  const leads = attention.preview.flatMap((item) => {
    const lead = leadRows.find((row) => row.id === item.id);
    return lead
      ? [{ ...lead, followUpStatus: item.status, activityAt: item.at, reminderAt: item.reminderAt }]
      : [];
  });
  const href = (path: string) =>
    buildWorkspaceHref(path, { orgId: scope.orgId, mobile });
  const label = (key: Parameters<typeof t>[0]) => t(key);
  const jobHref = (job: { jobId: string | null; leadId: string | null }) => job.jobId
    ? href(`/app/jobs/records/${job.jobId}`)
    : job.leadId ? href(`/app/jobs/${job.leadId}`) : href("/app/calendar");
  const leadDestination = (lead: typeof leads[number]) => !lead.phoneE164
    ? { actionLabel: t("dashboard.focus.review"), actionHref: href(`/app/jobs/${lead.id}`) }
    : lead.followUpStatus === "needs_callback"
    ? { actionLabel: t("dashboard.focus.moveCall"), actionHref: `tel:${lead.phoneE164}` }
    : { actionLabel: t("dashboard.focus.reply"), actionHref: href(`/app/inbox?leadId=${encodeURIComponent(lead.id)}`) };
  const timeLabel = (at: Date) =>
    formatDateTimeForDisplay(at, { hour: "numeric", minute: "2-digit" }, { locale, timeZone });
  const chosen = selectWorkdayFocus({
    nowMs: now.getTime(), nextVisitStartMs: nextVisit?.startAt.getTime(),
    hasLead: Boolean(leads[0] || quotes.rows.length), hasOverdueInvoice: Boolean(invoices[0]),
  });
  const visits = nextVisit && !jobs.some((job) => job.id === nextVisit.id)
    ? [...jobs, nextVisit]
    : jobs;
  const spanish = locale.startsWith("es");
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: "auto", style: "short" });
  const activityLabel = (value: string) => {
    if (!value) return "";
    const minutes = Math.floor((now.getTime() - Date.parse(value)) / 60_000);
    if (minutes >= 0 && minutes < 60) return relative.format(-minutes, "minute");
    if (minutes >= 60 && minutes < 1440) return relative.format(-Math.floor(minutes / 60), "hour");
    return formatDateTimeForDisplay(value, { month: "short", day: "numeric" }, { locale, timeZone });
  };
  return (
    <OwnerTodayView
      workQueueHref={mobile && !scope.internalUser ? href("/app/today?view=queue") : undefined}
      orgName={scope.orgName}
      workspace={{
        orgId: scope.orgId, portalVertical: scope.portalVertical, internalUser: scope.internalUser,
        endeavor: isEndeavorPortal(scope.orgId), role: viewerRole,
      }}
      mobile={mobile}
      locale={locale}
      breakdown={attention.counts}
      quotes={quoteTasks(quotes, { orgId: scope.orgId, mobile, locale, timeZone, canEdit: true })}
      prioritizeVisit={chosen === "visit"}
      pipeline={{ label: t("jobs.queueTitle"), href: href("/app/jobs") }}
      dateLabel={formatDateTimeForDisplay(
        now,
        { weekday: "long", month: "long", day: "numeric" },
        { locale, timeZone },
      )}
      copy={{
        title: label("appNav.today"),
        attention: label("dashboard.focus.attention"),
        schedule: spanish ? "Agenda" : "Schedule",
        openInvoice: label("dashboard.focus.moveInvoice"),
        nextStop: label("dashboard.focus.moveNextStop"),
        overdue: label("dashboard.focus.overdue"),
        overdueHint: t("dashboard.focus.overdueHint", {
          count: overdue._count,
        }),
        inbox: label("dashboard.focus.inbox"),
        calendar: label("dashboard.focus.calendar"),
        emptyAttention: label("dashboard.focus.emptyAttention"),
        emptySchedule: label("dashboard.focus.emptySchedule"),
        paymentAction: label("dashboard.focus.paymentAction"),
        countShown: t("dashboard.focus.countShown", {
          shown: leads.length,
          count: attentionCount,
        }),
        jobsShown: t("dashboard.focus.countShown", {
          shown: visits.length,
          count: jobCount,
        }),
      }}
      counts={{
        attention: attentionCount,
        invoices: overdue._count,
        jobs: jobCount,
        overdue: formatCurrency(overdue._sum.balanceDue ?? 0),
      }}
      links={{
        inbox: href("/app/inbox"),
        calendar: href("/app/calendar"),
        invoices: href("/app/invoices"),
      }}
      leads={leads.map((lead) => ({
        id: lead.id,
        name: lead.contactName || lead.businessName || lead.phoneE164 || "Lead",
        preview: lead.reminderAt
          ? (spanish ? "Seguimiento pendiente" : "Follow-up due")
          : lead.calls[0] &&
          (!lead.messages[0] ||
            lead.calls[0].startedAt > lead.messages[0].createdAt)
            ? `${translateStatusLabel(lead.calls[0].status, t)} · ${formatDateTimeForDisplay(lead.calls[0].startedAt, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }, { locale, timeZone })}`
            : lead.messages[0]?.body ||
              lead.conversationState?.workSummary ||
              lead.city ||
              lead.phoneE164 || (spanish ? "Sin teléfono" : "No phone number"),
        ...(lead.reminderAt ? {
          reminder: { kind: "lead" as const, dueAt: lead.reminderAt, canEdit: true,
            callHref: lead.phoneE164 ? "tel:" + lead.phoneE164 : undefined },
          actionLabel: lead.phoneE164 ? (spanish ? "Mensaje" : "Text") : (spanish ? "Abrir" : "Open"),
          actionHref: href("/app/jobs/" + encodeURIComponent(lead.id) + (lead.phoneE164 ? "?tab=messages" : "")),
        } : leadDestination(lead)),
        statusLabel: lead.reminderAt
          ? (lead.followUpStatus === "needs_callback" ? (spanish ? "Llamada perdida" : "Missed call")
            : lead.followUpStatus === "waiting_reply" ? (spanish ? "Por responder" : "Reply needed") : undefined)
          : lead.conversationState?.stage === "HUMAN_TAKEOVER"
          ? t("dashboard.focus.review")
          : lead.followUpStatus === "waiting_reply"
            ? undefined
            : lead.followUpStatus === "needs_callback"
              ? (spanish ? "Necesita devolución de llamada" : "Needs callback")
              : (spanish ? "Seguimiento pendiente" : "Follow-up due"),
        activityLabel: lead.reminderAt
          ? formatDateTimeForDisplay(lead.reminderAt, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }, { locale, timeZone })
          : activityLabel(lead.activityAt),
        href: lead.reminderAt ? href("/app/jobs/" + encodeURIComponent(lead.id)) : href(`/app/inbox?leadId=${encodeURIComponent(lead.id)}`),
      }))}
      jobs={visits.map((job) => ({
        id: job.id,
        name: job.title || job.customerName || t("dashboard.common.scheduledJob"),
        customer: job.title && job.customerName !== job.title ? job.customerName : null,
        address: job.addressLine || t("dashboard.common.addressMissing"),
        time: job.allDay
          ? t("dashboard.focus.allDay")
          : timeLabel(job.startAt),
        status: translateStatusLabel(job.status, t),
        complete: job.status === "COMPLETED",
        isNext: job.id === nextVisit?.id,
        href: jobHref(job),
      }))}
      invoices={invoices.map((invoice) => ({
        id: invoice.id,
        name: invoice.customer.name,
        number: formatInvoiceNumber(invoice.invoiceNumber),
        amount: formatCurrency(invoice.balanceDue),
        due: t("dashboard.focus.due", {
          date: formatDateTimeForDisplay(
            invoice.dueDate,
            { month: "short", day: "numeric" },
            { locale, timeZone: "UTC" },
          ),
        }),
        href: href(`/app/invoices/${invoice.id}`),
      }))}
    />
  );
}
