import { withDisplayFollowUp } from "@/lib/manual-follow-up";
import Link from "next/link";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireInternalUser } from "@/lib/session";
import { buildWorkspaceHref } from "@/lib/workspace-tools";
import { addDaysToDateKey, DEFAULT_CALENDAR_TIMEZONE, getUtcRangeForDate, localDateFromUtc } from "@/lib/calendar/dates";
import { followUpsInRange } from "../lead-queues";
import styles from "../hq.module.css";
import calendar from "./calendar.module.css";
import { formatDateTime, formatLabel, isOverdueFollowUp } from "@/lib/hq";

export const dynamic = "force-dynamic";

// Calendar keys are Pacific dates. Format them as date-only values without another zone shift.
const rangeLabel = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const weekdayLabel = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" });
const dayLabel = new Intl.DateTimeFormat("en-US", { dateStyle: "full", timeZone: "UTC" });

function getParam(value: string | string[] | undefined): string {
  return typeof value === "string" ? value.trim().slice(0, 100) : "";
}

type CalendarItem = {
  id: string;
  orgId: string;
  orgName: string;
  leadId?: string;
  leadLabel?: string;
  assignedTo?: string;
  type: string;
  title: string;
  description?: string;
  startAt: Date;
  endAt: Date | null;
  overdue: boolean;
};

export default async function HqCalendarPage(
  props: {
    searchParams?: Promise<Record<string, string | string[] | undefined>>;
  }
) {
  await requireInternalUser("/hq/calendar");
  const searchParams = await props.searchParams;
  const orgId = getParam(searchParams?.orgId);
  const assignedToUserId = getParam(searchParams?.assignedToUserId);
  const mobile = getParam(searchParams?.mobile) === "1";

  const pickedDays = getParam(searchParams?.days);
  const days = ["1", "7", "14", "30"].includes(pickedDays) ? Number(pickedDays) : 7;
  const today = localDateFromUtc(new Date(), DEFAULT_CALENDAR_TIMEZONE);
  const candidate = getParam(searchParams?.date);
  let date = today;
  if (/^20\d{2}-\d{2}-\d{2}$/.test(candidate)) {
    const parsed = new Date(`${candidate}T00:00:00Z`);
    if (Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === candidate) date = candidate;
  }
  const endDate = addDaysToDateKey(date, days - 1);
  const start = getUtcRangeForDate({ date, timeZone: DEFAULT_CALENDAR_TIMEZONE }).startUtc;
  const end = getUtcRangeForDate({ date: endDate, timeZone: DEFAULT_CALENDAR_TIMEZONE }).endUtc;
  const dateRange = { gte: start, lt: end };
  const listLimit = 100;
  const leadWhere = followUpsInRange(dateRange);
  const eventWhere: Prisma.EventWhereInput = { startAt: dateRange, status: { not: "CANCELLED" } };

  if (orgId) {
    leadWhere.orgId = orgId;
    eventWhere.orgId = orgId;
  }

  if (assignedToUserId === "unassigned") {
    leadWhere.assignedToUserId = null;
    eventWhere.assignedToUserId = null;
  } else if (assignedToUserId) {
    leadWhere.assignedToUserId = assignedToUserId;
    eventWhere.assignedToUserId = assignedToUserId;
  }

  const [organizations, internalUsers, followUpLeads, events, leadCount, eventCount] = await Promise.all([
    prisma.organization.findMany({
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    prisma.user.findMany({
      where: { role: "INTERNAL" },
      select: { id: true, name: true, email: true },
      orderBy: { createdAt: "asc" },
    }),
    prisma.lead.findMany({
      where: leadWhere,
      select: {
        id: true,
        orgId: true,
        org: { select: { name: true } },
        contactName: true,
        businessName: true,
        phoneE164: true,
        notes: true,
        nextFollowUpAt: true,
        manualFollowUpAt: true,
        assignedTo: { select: { name: true, email: true } },
      },
      orderBy: [{ manualFollowUpAt: "asc" }, { nextFollowUpAt: "asc" }, { id: "asc" }],
      take: listLimit,
    }),
    prisma.event.findMany({
      where: eventWhere,
      select: {
        id: true,
        orgId: true,
        org: { select: { name: true } },
        leadId: true,
        lead: { select: { contactName: true, businessName: true, phoneE164: true } },
        type: true,
        title: true,
        description: true,
        startAt: true,
        endAt: true,
        assignedTo: { select: { name: true, email: true } },
      },
      orderBy: [{ startAt: "asc" }, { id: "asc" }],
      take: listLimit,
    }),
    prisma.lead.count({ where: leadWhere }),
    prisma.event.count({ where: eventWhere }),
  ]);

  const items: CalendarItem[] = [
    ...followUpLeads.map(withDisplayFollowUp)
      .filter((lead): lead is typeof lead & { nextFollowUpAt: Date } => Boolean(lead.nextFollowUpAt))
      .map((lead) => ({
        id: `followup-${lead.id}`,
        orgId: lead.orgId,
        orgName: lead.org.name,
        leadId: lead.id,
        leadLabel: lead.contactName || lead.businessName || lead.phoneE164 || "Lead",
        assignedTo: lead.assignedTo?.name || lead.assignedTo?.email || "Unassigned",
        type: "FOLLOW_UP",
        title: `Follow-up: ${lead.contactName || lead.businessName || lead.phoneE164 || "Lead"}`,
        description: lead.notes || undefined,
        startAt: lead.nextFollowUpAt,
        endAt: null,
        overdue: isOverdueFollowUp(lead.nextFollowUpAt),
      })),
    ...events.map((event) => ({
      id: event.id,
      orgId: event.orgId,
      orgName: event.org.name,
      leadId: event.leadId || undefined,
      leadLabel: event.lead
        ? event.lead.contactName || event.lead.businessName || event.lead.phoneE164 || "Lead"
        : undefined,
      assignedTo: event.assignedTo?.name || event.assignedTo?.email || "Unassigned",
      type: event.type,
      title: event.title,
      description: event.description || undefined,
      startAt: event.startAt,
      endAt: event.endAt,
      overdue: event.type === "FOLLOW_UP" && isOverdueFollowUp(event.startAt),
    })),
  ].sort((a, b) => a.startAt.getTime() - b.startAt.getTime() || a.id.localeCompare(b.id)).slice(0, listLimit);

  const calendarHref = (startDate: string, rangeDays = days) => {
    const query = new URLSearchParams({ date: startDate, days: String(rangeDays) });
    if (orgId) query.set("orgId", orgId);
    if (assignedToUserId) query.set("assignedToUserId", assignedToUserId);
    if (mobile) query.set("mobile", "1");
    return `/hq/calendar?${query.toString()}`;
  };
  const overdueQuery = new URLSearchParams({ due: "overdue" });
  if (orgId) overdueQuery.set("orgId", orgId);
  if (assignedToUserId) overdueQuery.set("assignedToUserId", assignedToUserId);
  const total = leadCount + eventCount;
  const gridStart = days === 1 ? addDaysToDateKey(date, -new Date(date).getUTCDay()) : date;
  const gridDays = Math.max(7, days);
  const dates = Array.from({ length: gridDays }, (_, index) => addDaysToDateKey(gridStart, index));
  const gridEnd = addDaysToDateKey(gridStart, gridDays - 1);
  // A one-day query doesn't cover the other six cells. A capped agenda can also omit entire days.
  const scheduled = new Set<string>();
  if (days > 1 && total === items.length) {
    for (const item of items) scheduled.add(localDateFromUtc(item.startAt, DEFAULT_CALENDAR_TIMEZONE));
  }
  const workspaceHref = orgId && organizations.some((organization) => organization.id === orgId)
    ? buildWorkspaceHref(`/app/calendar?date=${date}&view=${days === 1 ? "day" : days === 7 ? "week" : "month"}`, { orgId, mobile })
    : null;

  return (
    <>
      <section className="card">
        <h1>HQ Schedule</h1>
        <p className="muted">Follow-ups and scheduled events across client workspaces. Times are shown in Pacific time.</p>
        <nav className={styles.actions} aria-label="Schedule date ranges">
          <Link className={styles.action} href={calendarHref(addDaysToDateKey(date, -days))}>Previous {days === 1 ? "day" : `${days} days`}</Link>
          <Link className={styles.action} href={calendarHref(today)}>Today</Link>
          <Link className={styles.action} href={calendarHref(addDaysToDateKey(date, days))}>Next {days === 1 ? "day" : `${days} days`}</Link>
          <Link className={styles.action} href={`/hq/inbox?${overdueQuery.toString()}`}>All overdue follow-ups</Link>
        </nav>

      </section>

      <section className={styles.panel} id="schedule-calendar" data-workspace-no-fade aria-labelledby="calendar-range">
        <div className={styles.sectionHead}>
          <h2 id="calendar-range">{rangeLabel.formatRange(new Date(gridStart), new Date(gridEnd))}</h2>
          <div className={styles.actions}>
            {days === 1 ? <Link className={styles.action} href={calendarHref(gridStart, 7) + "#schedule-calendar"}>View week</Link> : null}
            {workspaceHref ? <Link className={styles.action} href={workspaceHref} prefetch={false}>Open workspace calendar</Link> : null}
          </div>
        </div>
        <nav className={calendar.grid} aria-label="Choose a day">
          {dates.slice(0, 7).map((key) => (
            <span key={key} className={calendar.weekday} aria-hidden="true">{weekdayLabel.format(new Date(key))}</span>
          ))}
          {dates.map((key) => (
            <Link
              key={key}
              className={calendar.day}
              href={calendarHref(key, 1) + "#schedule-calendar"}
              prefetch={false}
              aria-current={key === today ? "date" : undefined}
              aria-label={[dayLabel.format(new Date(key)), key === today && "today", key === date && "selected", scheduled.has(key) && "scheduled"].filter(Boolean).join(", ")}
              data-selected={key === date || undefined}
            >
              <time dateTime={key}>{Number(key.slice(-2))}</time>
              {scheduled.has(key) ? <span aria-hidden="true" className={calendar.dot} /> : null}
            </Link>
          ))}
        </nav>
        <p className={calendar.legend}>
          {dates.includes(today) ? <span><u>Today</u></span> : null}
          <span>Choose a date to view its agenda.</span>
          {scheduled.size ? <span><span aria-hidden="true" className={calendar.dot} /> Scheduled</span> : null}
        </p>
      </section>

      <section className="card" aria-label="Schedule filters">
        <form key={calendarHref(date)} className="filters" method="get">
          {mobile ? <input name="mobile" type="hidden" value="1" /> : null}
          <label>
            Starting date
            <input name="date" type="date" defaultValue={date} required />
          </label>
          <label>
            Show
            <select name="days" defaultValue={String(days)}>
              {[1, 7, 14, 30].map(value => <option key={value} value={value}>{value} {value === 1 ? "day" : "days"}</option>)}
            </select>
          </label>
          <label>
            Client Workspace
            <select name="orgId" defaultValue={orgId}>
              <option value="">All</option>
              {organizations.map((organization) => (
                <option key={organization.id} value={organization.id}>
                  {organization.name}
                </option>
              ))}
            </select>
          </label>

          <label>
            Assigned to
            <select name="assignedToUserId" defaultValue={assignedToUserId}>
              <option value="">Anyone</option>
              <option value="unassigned">Unassigned</option>
              {internalUsers.map((user) => (
                <option key={user.id} value={user.id}>
                  {user.name || user.email}
                </option>
              ))}
            </select>
          </label>

          <button className="btn primary" type="submit">
            Apply filters
          </button>
          <Link className="btn secondary" href="/hq/calendar">
            Reset
          </Link>
        </form>
      </section>

      <section className="card">
        <h2>{date === endDate ? date : `${date} to ${endDate}`}</h2>
        <p className="muted">{total > items.length ? `Showing the first ${items.length} of ${total} items. Narrow the date range or select a workspace or assignee to see more.` : `${total} scheduled ${total === 1 ? "item" : "items"}`}</p>
        {items.length === 0 ? (
          <p className="muted" style={{ marginTop: 10 }}>
            No events in this date range.
          </p>
        ) : (
          <ul className={styles.agendaList}>
            {items.map((item) => (
              <li className={styles.agendaRow} key={item.id}>
                <div className={styles.agendaTime}>
                  <time dateTime={item.startAt.toISOString()}>{formatDateTime(item.startAt)}</time>
                  <span className={`badge status-${item.type.toLowerCase()}`}>{formatLabel(item.type)}</span>
                  {item.overdue ? <span className="overdue-chip">Overdue</span> : null}
                </div>
                <div className={styles.agendaBody}>
                  <strong>{item.title}</strong>
                  <small>{item.orgName} · {item.assignedTo}</small>
                  {item.description ? <p className={styles.meta}>{item.description}</p> : null}
                </div>
                {item.leadId ? (
                  <Link className={styles.action} href={`/hq/leads/${encodeURIComponent(item.leadId)}`}>
                    Open lead<span className="sr-only">: {item.leadLabel || item.title}</span>
                  </Link>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
