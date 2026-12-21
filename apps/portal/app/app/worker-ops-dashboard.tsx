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
import { DailyTodayList } from "./owner-today-view";

type WorkerOpsDashboardProps = {
  scope: AppScope;
  viewer: AnalyticsViewer;
  mobile: boolean;
};

function buildWorkerLeadScope(userId: string): Prisma.LeadWhereInput {
  return {
    OR: [
      { assignedToUserId: userId },
      { createdByUserId: userId },
      { events: { some: { assignedToUserId: userId } } },
      { events: { some: { workerAssignments: { some: { workerUserId: userId } } } } },
    ],
  };
}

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
  const leadScope = buildWorkerLeadScope(viewer.id);
  const eventScope = buildWorkerEventScope(viewer.id);

  const [workerSummary, assignedJobsCount, todayScheduleCount, nextJob, upcomingJobs, conversationCandidates] = await Promise.all([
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
    prisma.lead.findMany({
      where: {
        orgId: scope.orgId,
        lastInboundAt: { not: null },
        ...leadScope,
      },
      orderBy: [{ lastInboundAt: "desc" }],
      take: 40,
      select: {
        id: true,
        contactName: true,
        businessName: true,
        phoneE164: true,
        lastInboundAt: true,
        lastOutboundAt: true,
      },
    }),
  ]);

  const repliesNeeded = conversationCandidates.filter(
    (lead) => lead.lastInboundAt && (!lead.lastOutboundAt || lead.lastOutboundAt < lead.lastInboundAt),
  );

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
  const tasks = repliesNeeded.slice(0, 5).map(lead => {
    const target = href(`/app/jobs/${lead.id}?tab=messages`);
    return {
      id: lead.id,
      name: lead.contactName || lead.businessName || lead.phoneE164 || "Lead",
      preview: lead.phoneE164 && (lead.contactName || lead.businessName) ? lead.phoneE164 : t("dashboard.worker.replyQueue.needsReply"),
      activityLabel: lead.lastInboundAt ? formatDateLabel(lead.lastInboundAt, locale) : t("dashboard.worker.replyQueue.now"),
      actionLabel: canCreate ? t("dashboard.focus.reply") : t("dashboard.worker.replyQueue.emptyAction"),
      href: target,
      actionHref: target,
    };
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
      jobs={visitRows}
      leadCount={repliesNeeded.length}
      visitCount={Math.max(assignedJobsCount, visitRows.length)}
      inbox={href("/app/inbox")}
      calendar={calendar}
      moreLeads={repliesNeeded.length > tasks.length ? t("dashboard.focus.countShown", { shown: tasks.length, count: repliesNeeded.length }) : undefined}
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
