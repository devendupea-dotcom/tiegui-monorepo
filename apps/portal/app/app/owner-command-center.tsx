import { resolveDirectionsAddress } from "@/lib/lead-location";
import { selectWorkdayFocus } from "@/lib/workday-focus";
import { loadTodayAttention } from "@/lib/today-attention";
import type { Prisma } from "@prisma/client";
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
import OwnerTodayView, { type OwnerTodayProps } from "./owner-today-view";
import "./today.css";

export default async function OwnerCommandCenter({
  scope,
  mobile,
}: {
  scope: AppScope;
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
  const [attention, jobCount, jobs, nextVisit, overdue, invoices] = await Promise.all([
    loadTodayAttention(scope.orgId, now),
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
      ? [{ ...lead, followUpStatus: item.status, activityAt: item.at }]
      : [];
  });
  const href = (path: string) =>
    buildWorkspaceHref(path, { orgId: scope.orgId, mobile });
  const label = (key: Parameters<typeof t>[0]) => t(key);
  const jobHref = (job: { jobId: string | null; leadId: string | null }) => job.jobId
    ? href(`/app/jobs/records/${job.jobId}`)
    : job.leadId ? href(`/app/jobs/${job.leadId}`) : href("/app/calendar");
  const leadDestination = (lead: typeof leads[number]) => lead.followUpStatus === "needs_callback"
    ? { actionLabel: t("dashboard.focus.moveCall"), actionHref: `tel:${lead.phoneE164}` }
    : { actionLabel: t("dashboard.focus.reply"), actionHref: href(`/app/inbox?leadId=${encodeURIComponent(lead.id)}`) };
  const timeLabel = (at: Date) =>
    formatDateTimeForDisplay(at, { hour: "numeric", minute: "2-digit" }, { locale, timeZone });
  const chosen = selectWorkdayFocus({
    nowMs: now.getTime(), nextVisitStartMs: nextVisit?.startAt.getTime(),
    hasLead: Boolean(leads[0]), hasOverdueInvoice: Boolean(invoices[0]),
  });
  let focus: OwnerTodayProps["focus"];
  if (chosen === "visit" && nextVisit) {
    const time = timeLabel(nextVisit.startAt);
    focus = {
      kind: "visit", eyebrow: t("dashboard.focus.moveVisit", { time }),
      title: nextVisit.customerName || nextVisit.title,
      detail: nextVisit.addressLine || t("dashboard.common.addressMissing"),
      directionAddress: resolveDirectionsAddress(nextVisit.addressLine),
      actionLabel: t("dashboard.focus.moveJob"), actionHref: jobHref(nextVisit),
    };
  } else if (chosen === "lead" && leads[0]) {
    const lead = leads[0];
    focus = {
      kind: "lead", eyebrow: t("dashboard.focus.moveFollowUp"),
      title: lead.contactName || lead.businessName || lead.phoneE164,
      detail: lead.followUpStatus === "needs_callback"
        ? t("dashboard.focus.moveMissedCall")
        : lead.followUpStatus === "waiting_reply"
          ? t("dashboard.focus.moveWaiting")
          : t("dashboard.focus.moveDue"),
      ...leadDestination(lead),
    };
  } else if (chosen === "invoice" && invoices[0]) {
    const invoice = invoices[0];
    focus = {
      kind: "invoice", eyebrow: t("dashboard.focus.overdue"),
      title: invoice.customer.name,
      detail: `${formatInvoiceNumber(invoice.invoiceNumber)} · ${formatCurrency(invoice.balanceDue)}`,
      actionLabel: t("dashboard.focus.moveInvoice"), actionHref: href(`/app/invoices/${invoice.id}`),
    };
  } else {
    focus = {
      kind: "plan", eyebrow: t("dashboard.focus.movePlan"),
      title: t("dashboard.focus.moveCaughtUp"), detail: t("dashboard.focus.moveCaughtUpBody"),
      actionLabel: t("dashboard.focus.calendar"), actionHref: href("/app/calendar"),
    };
  }
  return (
    <OwnerTodayView
      orgName={scope.orgName}
      focus={focus}
      pipeline={{ label: t("jobs.queueTitle"), href: href("/app/jobs") }}
      dateLabel={formatDateTimeForDisplay(
        now,
        { weekday: "long", month: "long", day: "numeric" },
        { locale, timeZone },
      )}
      copy={{
        title: label("dashboard.focus.title"),
        subtitle: label("dashboard.focus.subtitle"),
        attention: label("dashboard.focus.attention"),
        attentionHint: label("dashboard.focus.attentionHint"),
        schedule: label("dashboard.focus.schedule"),
        nextStop: label("dashboard.focus.moveNextStop"),
        nextMove: label("dashboard.focus.moveLabel"),
        scheduleHint: label("dashboard.focus.scheduleHint"),
        overdue: label("dashboard.focus.overdue"),
        overdueHint: t("dashboard.focus.overdueHint", {
          count: overdue._count,
        }),
        reply: label("dashboard.focus.reply"),
        inbox: label("dashboard.focus.inbox"),
        calendar: label("dashboard.focus.calendar"),
        invoices: label("dashboard.focus.invoices"),
        addJob: label("dashboard.focus.addJob"),
        emptyAttention: label("dashboard.focus.emptyAttention"),
        emptyAttentionBody: label("dashboard.focus.emptyAttentionBody"),
        emptySchedule: label("dashboard.focus.emptySchedule"),
        emptyScheduleBody: label("dashboard.focus.emptyScheduleBody"),
        emptyPayments: label("dashboard.focus.emptyPayments"),
        emptyPaymentsBody: label("dashboard.focus.emptyPaymentsBody"),
        review: label("dashboard.focus.review"),
        message: label("dashboard.focus.message"),
        paymentAction: label("dashboard.focus.paymentAction"),
        quickActions: label("dashboard.focus.quickActions"),
        newEstimate: label("dashboard.focus.newEstimate"),
        scanNotes: label("dashboard.focus.scanNotes"),
        scanNotesHint: label("dashboard.focus.scanNotesHint"),
        countShown: t("dashboard.focus.countShown", {
          shown: leads.length,
          count: attentionCount,
        }),
        jobsShown: t("dashboard.focus.countShown", {
          shown: jobs.length,
          count: jobCount,
        }),
      }}
      counts={{
        attention: attentionCount,
        jobs: jobCount,
        overdue: formatCurrency(overdue._sum.balanceDue ?? 0),
      }}
      links={{
        inbox: href("/app/inbox"),
        calendar: href("/app/calendar"),
        invoices: href("/app/invoices"),
        addJob: href("/app/calendar?quickAction=schedule"),
        newEstimate: href("/app/estimates?create=1"),
        fieldNotes: href("/app/field-notes"),
      }}
      leads={leads.map((lead) => ({
        id: lead.id,
        name: lead.contactName || lead.businessName || lead.phoneE164,
        preview:
          lead.calls[0] &&
          (!lead.messages[0] ||
            lead.calls[0].startedAt > lead.messages[0].createdAt)
            ? `${translateStatusLabel(lead.calls[0].status, t)} · ${formatDateTimeForDisplay(lead.calls[0].startedAt, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }, { locale, timeZone })}`
            : lead.messages[0]?.body ||
              lead.conversationState?.workSummary ||
              lead.city ||
              lead.phoneE164,
        needsReview: lead.conversationState?.stage === "HUMAN_TAKEOVER",
        ...leadDestination(lead),
        statusLabel:
          lead.followUpStatus === "needs_callback"
            ? locale.startsWith("es")
              ? "Necesita devolución de llamada"
              : "Needs callback"
            : lead.followUpStatus === "waiting_reply"
              ? locale.startsWith("es")
                ? "Cliente espera respuesta"
                : "Customer waiting"
              : locale.startsWith("es")
                ? "Seguimiento pendiente"
                : "Follow-up due",
        activityLabel: lead.activityAt
          ? formatDateTimeForDisplay(
              lead.activityAt,
              {
                month: "short",
                day: "numeric",
                hour: "numeric",
                minute: "2-digit",
              },
              { locale, timeZone },
            )
          : "",
        href: href(`/app/inbox?leadId=${encodeURIComponent(lead.id)}`),
      }))}
      jobs={jobs.map((job) => ({
        id: job.id,
        name: job.customerName || job.title,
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
