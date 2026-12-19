import type { Prisma } from "@prisma/client";
import { ensureTimeZone, getUtcRangeForDate, localDateFromUtc, formatDateTimeForDisplay } from "@/lib/calendar/dates";
import { getRequestLocale, getRequestTranslator } from "@/lib/i18n";
import { translateStatusLabel } from "@/lib/i18n-labels";
import { formatCurrency, formatInvoiceNumber } from "@/lib/invoices";
import { prisma } from "@/lib/prisma";
import type { AppScope } from "./_lib/portal-scope";
import { withOrgQuery } from "./_lib/portal-scope";
import OwnerTodayView from "./owner-today-view";
import "./today.css";

export default async function OwnerCommandCenter({ scope }: { scope: AppScope }) {
  const [t, locale, config] = await Promise.all([
    getRequestTranslator(),
    getRequestLocale(),
    prisma.orgDashboardConfig.findUnique({ where: { orgId: scope.orgId }, select: { calendarTimezone: true } }),
  ]);
  const now = new Date();
  const timeZone = ensureTimeZone(config?.calendarTimezone);
  const day = getUtcRangeForDate({ date: localDateFromUtc(now, timeZone), timeZone });
  // Count the same queue we display, including older unanswered conversations.
  const attentionWhere: Prisma.LeadWhereInput = {
    orgId: scope.orgId,
    status: { notIn: ["DNC", "NOT_INTERESTED"] },
    OR: [
      { lastInboundAt: { not: null }, OR: [
        { lastOutboundAt: null },
        { lastOutboundAt: { lt: prisma.lead.fields.lastInboundAt } },
      ] },
      { conversationState: { is: { stage: "HUMAN_TAKEOVER", stoppedAt: null } } },
    ],
  };
  const jobsWhere: Prisma.EventWhereInput = {
    orgId: scope.orgId, type: "JOB", status: { not: "CANCELLED" },
    startAt: { gte: day.startUtc, lt: day.endUtc },
  };
  const overdueWhere: Prisma.InvoiceWhereInput = {
    orgId: scope.orgId, status: { in: ["SENT", "PARTIAL", "OVERDUE"] },
    balanceDue: { gt: 0 }, dueDate: { lt: day.startUtc },
  };
  const [attentionCount, leads, jobCount, jobs, overdue, invoices] = await Promise.all([
    prisma.lead.count({ where: attentionWhere }),
    prisma.lead.findMany({
      where: attentionWhere, orderBy: [{ lastInboundAt: { sort: "asc", nulls: "last" } }, { updatedAt: "asc" }], take: 5,
      select: { id: true, contactName: true, businessName: true, phoneE164: true, city: true,
        conversationState: { select: { stage: true, workSummary: true } },
        messages: { where: { direction: "INBOUND" }, orderBy: { createdAt: "desc" }, take: 1, select: { body: true } },
      },
    }),
    prisma.event.count({ where: jobsWhere }),
    prisma.event.findMany({
      where: jobsWhere, orderBy: [{ startAt: "asc" }, { id: "asc" }], take: 6,
      select: { id: true, title: true, customerName: true, addressLine: true, startAt: true, allDay: true, status: true, leadId: true, jobId: true },
    }),
    prisma.invoice.aggregate({ where: overdueWhere, _sum: { balanceDue: true }, _count: true }),
    prisma.invoice.findMany({
      where: overdueWhere, orderBy: [{ dueDate: "asc" }, { id: "asc" }], take: 3,
      select: { id: true, invoiceNumber: true, balanceDue: true, dueDate: true, customer: { select: { name: true } } },
    }),
  ]);
  const href = (path: string) => withOrgQuery(path, scope.orgId, scope.internalUser);
  const label = (key: Parameters<typeof t>[0]) => t(key);
  return <OwnerTodayView
    orgName={scope.orgName}
    dateLabel={formatDateTimeForDisplay(now, { weekday: "long", month: "long", day: "numeric" }, { locale, timeZone })}
    copy={{
      title: label("dashboard.focus.title"), subtitle: label("dashboard.focus.subtitle"),
      attention: label("dashboard.focus.attention"), attentionHint: label("dashboard.focus.attentionHint"),
      schedule: label("dashboard.focus.schedule"), scheduleHint: label("dashboard.focus.scheduleHint"),
      overdue: label("dashboard.focus.overdue"), overdueHint: t("dashboard.focus.overdueHint", { count: overdue._count }),
      reply: label("dashboard.focus.reply"), inbox: label("dashboard.focus.inbox"), calendar: label("dashboard.focus.calendar"),
      invoices: label("dashboard.focus.invoices"), addJob: label("dashboard.focus.addJob"),
      emptyAttention: label("dashboard.focus.emptyAttention"), emptyAttentionBody: label("dashboard.focus.emptyAttentionBody"),
      emptySchedule: label("dashboard.focus.emptySchedule"), emptyScheduleBody: label("dashboard.focus.emptyScheduleBody"),
      emptyPayments: label("dashboard.focus.emptyPayments"), emptyPaymentsBody: label("dashboard.focus.emptyPaymentsBody"),
      review: label("dashboard.focus.review"), message: label("dashboard.focus.message"),
      paymentAction: label("dashboard.focus.paymentAction"), more: label("dashboard.focus.more"),
      estimates: label("dashboard.focus.estimates"), newLead: label("dashboard.focus.newLead"),
      scanNotes: label("dashboard.focus.scanNotes"), scanNotesHint: label("dashboard.focus.scanNotesHint"),
      countShown: t("dashboard.focus.countShown", { shown: leads.length, count: attentionCount }),
      jobsShown: t("dashboard.focus.countShown", { shown: jobs.length, count: jobCount }),
    }}
    counts={{ attention: attentionCount, jobs: jobCount, overdue: formatCurrency(overdue._sum.balanceDue ?? 0) }}
    links={{ fieldNotes: href("/app/field-notes"), inbox: href("/app/inbox"), calendar: href("/app/calendar"), invoices: href("/app/invoices"),
      addJob: href("/app/calendar?quickAction=schedule"), newLead: href("/app?quickAdd=1"), estimates: href("/app/estimates") }}
    leads={leads.map(lead => ({ id: lead.id, name: lead.contactName || lead.businessName || lead.phoneE164,
      preview: lead.messages[0]?.body || lead.conversationState?.workSummary || lead.city || lead.phoneE164,
      needsReview: lead.conversationState?.stage === "HUMAN_TAKEOVER", href: href(`/app/inbox?leadId=${encodeURIComponent(lead.id)}`),
    }))}
    jobs={jobs.map(job => ({ id: job.id, name: job.customerName || job.title,
      address: job.addressLine || t("dashboard.common.addressMissing"),
      time: job.allDay ? t("dashboard.focus.allDay") : formatDateTimeForDisplay(job.startAt, { hour: "numeric", minute: "2-digit" }, { locale, timeZone }),
      status: translateStatusLabel(job.status, t), complete: job.status === "COMPLETED",
      href: job.jobId ? href(`/app/jobs/records/${job.jobId}`) : job.leadId ? href(`/app/jobs/${job.leadId}`) : href("/app/calendar"),
    }))}
    invoices={invoices.map(invoice => ({ id: invoice.id, name: invoice.customer.name,
      number: formatInvoiceNumber(invoice.invoiceNumber), amount: formatCurrency(invoice.balanceDue),
      due: t("dashboard.focus.due", { date: formatDateTimeForDisplay(invoice.dueDate, { month: "short", day: "numeric" }, { locale, timeZone: "UTC" }) }),
      href: href(`/app/invoices/${invoice.id}`),
    }))}
  />;
}
