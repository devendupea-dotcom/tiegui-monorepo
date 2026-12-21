import Link from "next/link";
import type { Prisma } from "@prisma/client";
import {
  DEFAULT_CALENDAR_TIMEZONE,
  addDaysToDateKey,
  endOfTimeZoneDay,
  formatDateTimeForDisplay,
  getUtcRangeForDate,
  localDateFromUtc,
  startOfTimeZoneDay,
} from "@/lib/calendar/dates";
import type { AnalyticsViewer } from "@/lib/portal-analytics";
import { getRequestLocale, getRequestTranslator } from "@/lib/i18n";
import { translateStatusLabel } from "@/lib/i18n-labels";
import { getPortalSummaryMetrics } from "@/lib/portal-analytics";
import { prisma } from "@/lib/prisma";
import type { AppScope } from "./_lib/portal-scope";
import { buildWorkspaceHref } from "@/lib/workspace-tools";
import { isEndeavorPortal } from "@/lib/endeavor-portal";
import { workerLeadScope } from "@/lib/job-worker-scope";
import { loadTodayAttention } from "@/lib/today-attention";
import { loadDueQuotes } from "@/lib/quote-reminders";
import { quoteTasks } from "./quote-tasks";
import { DailyTodayList } from "./owner-today-view";

type WorkerOpsDashboardProps = {
  scope: AppScope;
  viewer: AnalyticsViewer;
  mobile: boolean;
};

function buildWorkerEventScope(userId: string): Prisma.EventWhereInput {
  return {
    OR: [
      { assignedToUserId: userId },
      { workerAssignments: { some: { workerUserId: userId } } },
    ],
  };
}

function formatNumber(value: number, locale: string): string {
  return new Intl.NumberFormat(locale).format(value);
}

function formatTimeLabel(value: Date, locale: string): string {
  return formatDateTimeForDisplay(value, {
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
  }, { locale });
}

function formatDateLabel(value: Date, locale: string): string {
  return formatDateTimeForDisplay(value, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }, { locale });
}

export default async function WorkerOpsDashboard({ scope, viewer, mobile }: WorkerOpsDashboardProps) {
  const t = await getRequestTranslator();
  const locale = await getRequestLocale();
  const now = new Date();
  const todayStart = startOfTimeZoneDay(now, DEFAULT_CALENDAR_TIMEZONE);
  const todayEnd = endOfTimeZoneDay(now, DEFAULT_CALENDAR_TIMEZONE);
  const nextWeek = getUtcRangeForDate({
    date: addDaysToDateKey(localDateFromUtc(now, DEFAULT_CALENDAR_TIMEZONE), 7),
    timeZone: DEFAULT_CALENDAR_TIMEZONE,
  }).startUtc;
  const leadScope = workerLeadScope(scope.orgId, viewer.id);
  const eventScope = buildWorkerEventScope(viewer.id);

  const [workerSummary, assignedJobsCount, todayScheduleCount, nextJob, upcomingJobs, attention, quotes, config] = await Promise.all([
    getPortalSummaryMetrics({ viewer, range: "7d" }),
    prisma.event.count({
      where: {
        orgId: scope.orgId,
        type: "JOB",
        status: { not: "CANCELLED" },
        startAt: {
          gte: now,
          lt: nextWeek,
        },
        ...eventScope,
      },
    }),
    prisma.event.count({
      where: {
        orgId: scope.orgId,
        type: "JOB",
        status: { not: "CANCELLED" },
        startAt: {
          gte: todayStart,
          lte: todayEnd,
        },
        ...eventScope,
      },
    }),
    prisma.event.findFirst({
      where: {
        orgId: scope.orgId,
        type: "JOB",
        status: { not: "CANCELLED" },
        startAt: {
          gte: now,
        },
        ...eventScope,
      },
      orderBy: [{ startAt: "asc" }],
      select: {
        id: true,
        startAt: true,
        addressLine: true,
        customerName: true,
        leadId: true,
        lead: {
          select: {
            contactName: true,
            businessName: true,
            phoneE164: true,
          },
        },
      },
    }),
    prisma.event.findMany({
      where: {
        orgId: scope.orgId,
        type: "JOB",
        status: { not: "CANCELLED" },
        startAt: {
          gte: now,
          lt: nextWeek,
        },
        ...eventScope,
      },
      orderBy: [{ startAt: "asc" }],
      take: 5,
      select: {
        id: true,
        startAt: true,
        status: true,
        addressLine: true,
        customerName: true,
        leadId: true,
        lead: {
          select: {
            contactName: true,
            businessName: true,
            phoneE164: true,
          },
        },
      },
    }),
    loadTodayAttention(scope.orgId, now, 5, viewer.id),
    loadDueQuotes({ orgId: scope.orgId, workerId: viewer.id }, now, 3),
    prisma.orgDashboardConfig.findUnique({
      where: { orgId: scope.orgId }, select: { calendarTimezone: true },
    }),
  ]);
  const conversationCandidates = await prisma.lead.findMany({
    where: { ...leadScope, id: { in: attention.preview.map(item => item.id) } },
    select: { id: true, contactName: true, businessName: true, phoneE164: true },
  });
  const timeZone = config?.calendarTimezone || DEFAULT_CALENDAR_TIMEZONE;
  const es = locale.startsWith("es");
  const href = (path: string) => buildWorkspaceHref(path, { orgId: scope.orgId, mobile });
  const calendar = href("/app/calendar");
  const canCreate = viewer.calendarAccessRole === "WORKER" && !isEndeavorPortal(scope.orgId);
  const next = nextJob && !upcomingJobs.some(job => job.id === nextJob.id)
    ? [...upcomingJobs, nextJob]
    : upcomingJobs;
  const visitRows = next.map(job => ({
    id: job.id,
    name: job.customerName || job.lead?.contactName || job.lead?.businessName
      || job.lead?.phoneE164 || t("dashboard.common.scheduledJob"),
    time: job.startAt >= nextWeek ? formatDateLabel(job.startAt, locale) : formatTimeLabel(job.startAt, locale),
    address: job.addressLine || t("dashboard.common.addressMissing"),
    status: "status" in job ? translateStatusLabel(String(job.status), t) : "",
    complete: "status" in job && job.status === "COMPLETED",
    isNext: job.id === nextJob?.id,
    href: job.leadId ? href(`/app/jobs/${job.leadId}`) : calendar,
  }));
  const tasks = attention.preview.flatMap(item => {
    const lead = conversationCandidates.find(row => row.id === item.id);
    if (!lead) return [];
    const detail = href(`/app/jobs/${lead.id}`);
    const target = lead.phoneE164 ? href(`/app/jobs/${lead.id}?tab=messages`) : detail;
    const canCall = canCreate && item.status === "needs_callback" && lead.phoneE164;
    const reminder = item.reminderAt && {
      kind: "lead" as const, dueAt: item.reminderAt, canEdit: canCreate,
      callHref: canCreate && lead.phoneE164 ? "tel:" + lead.phoneE164 : undefined,
    };
    const due = reminder || item.status === "no_action";
    const preview = due ? (es ? "Seguimiento pendiente" : "Follow-up due")
      : item.status === "needs_callback" ? (es ? "Llamada perdida" : "Missed call")
      : t("dashboard.worker.replyQueue.needsReply");
    return [{
      id: lead.id,
      name: lead.contactName || lead.businessName || lead.phoneE164 || "Lead",
      preview,
      activityLabel: item.at ? formatDateTimeForDisplay(item.at, {
        month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
      }, { locale, timeZone }) : t("dashboard.worker.replyQueue.now"),
      actionLabel: !canCreate || !lead.phoneE164 ? (es ? "Abrir" : "Open")
        : reminder ? (es ? "Mensaje" : "Text") : canCall ? t("dashboard.focus.moveCall") : t("dashboard.focus.reply"),
      href: reminder ? detail : target,
      actionHref: !reminder && canCall ? "tel:" + lead.phoneE164 : target,
      reminder: reminder || undefined,
    }];
  });
  const steps = [
    ["capture", "/app/jobs"],
    ["reply", "/app/inbox"],
    ["estimate", "/app/estimates"],
    ["schedule", "/app/calendar?quickAction=schedule"],
    ["invoice", "/app/invoices"],
  ] as const;

  return (
    <DailyTodayList
      orgName={scope.orgName}
      locale={locale}
      dateLabel={formatDateTimeForDisplay(now, { weekday: "long", month: "long", day: "numeric" }, { locale, timeZone: DEFAULT_CALENDAR_TIMEZONE })}
      workspace={{
        orgId: scope.orgId, portalVertical: scope.portalVertical, internalUser: scope.internalUser,
        endeavor: isEndeavorPortal(scope.orgId), role: viewer.calendarAccessRole,
        allowWorkerLeadCreate: scope.allowWorkerLeadCreate,
      }}
      mobile={mobile}
      workQueueHref={mobile && !isEndeavorPortal(scope.orgId) ? href("/app/today?view=queue") : undefined}
      createOrgId={canCreate ? scope.orgId : undefined}
      labels={{
        title: t("appNav.today"), attention: t("dashboard.focus.attention"),
        schedule: t("dashboard.worker.assignedJobs.eyebrow"), nextStop: t("dashboard.focus.moveNextStop"),
        calendar: t("dashboard.focus.calendar"), inbox: t("dashboard.focus.inbox"),
        emptyAttention: t("dashboard.worker.replyQueue.emptyTitle"), emptySchedule: t("dashboard.worker.assignedJobs.emptyTitle"),
      }}
      leads={tasks}
      breakdown={attention.counts}
      moreLeadsHref={href("/app/inbox?lane=attention")}
      quotes={quoteTasks(quotes, { orgId: scope.orgId, mobile, locale, timeZone, canEdit: canCreate })}
      jobs={visitRows}
      leadCount={attention.count}
      visitCount={Math.max(assignedJobsCount, visitRows.length)}
      inbox={href("/app/inbox")}
      calendar={calendar}
      moreLeads={attention.count > tasks.length ? t("dashboard.focus.countShown", { shown: tasks.length, count: attention.count }) : undefined}
      moreVisits={assignedJobsCount > visitRows.length ? t("dashboard.focus.countShown", { shown: visitRows.length, count: assignedJobsCount }) : undefined}
    >
      <div className="day-shortcuts">
        <Link href={calendar} prefetch={false}>{t("dashboard.worker.kpis.todayScheduleLabel")} · {formatNumber(todayScheduleCount, locale)}</Link>
        <Link href={calendar} prefetch={false}>{t("dashboard.worker.kpis.assignedJobsLabel")} · {formatNumber(assignedJobsCount, locale)} · {t("dashboard.worker.kpis.assignedJobsHint")}</Link>
        <Link href={calendar} prefetch={false}>{t("dashboard.worker.kpis.openSlotsLabel")} · {formatNumber(workerSummary.openSlotsNext7Days, locale)} · {t("dashboard.worker.kpis.assignedJobsHint")}</Link>
        {mobile && !isEndeavorPortal(scope.orgId) && (
          <Link href={href("/app/today?view=queue")} prefetch={false}>{locale.startsWith("es") ? "Cola de trabajo" : "Work queue"}</Link>
        )}
        <Link href={href("/app/inbox")} prefetch={false}>{t("dashboard.focus.inbox")}</Link>
      </div>
      {canCreate && (
        <details className="day-guidance">
          <summary>{t("dashboard.workflow.title")}</summary>
          <ol>
            {steps.map(([key, path]) => (
              <li key={key}>
                <strong>{t(`dashboard.workflow.steps.${key}.title`)}</strong>
                <p>{t(`dashboard.workflow.steps.${key}.detail`)}</p>
                <Link href={href(path)} prefetch={false}>{t(`dashboard.workflow.steps.${key}.action`)}</Link>
              </li>
            ))}
          </ol>
        </details>
      )}
    </DailyTodayList>
  );
}
