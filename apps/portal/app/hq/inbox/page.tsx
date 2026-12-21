import Link from "next/link";
import { Prisma } from "@prisma/client";
import { activeBookingEventStatuses, bookingEventTypes } from "@/lib/booking-read-model";
import { prisma } from "@/lib/prisma";
import { requireInternalUser } from "@/lib/session";
import styles from "../hq.module.css";
import { followUpsInRange } from "../lead-queues";
import { HQ_INBOX_PAGE_SIZE, hqInboxHref, hqLeadDetailHref, inboxPageWindow, inboxRequestedPage, inboxSearchWhere, inboxStatusWhere } from "./queue";
import {
  endOfToday,
  endOfWeek,
  formatDateTime,
  formatLabel,
  isOverdueFollowUp,
  leadPriorityOptions,
  leadStatusOptions,
  startOfToday,
} from "@/lib/hq";

export const dynamic = "force-dynamic";

function getParam(value: string | string[] | undefined): string {
  return typeof value === "string" ? value.trim().slice(0, 100) : "";
}

function isLeadStatus(value: string): value is (typeof leadStatusOptions)[number] {
  return leadStatusOptions.some((option) => option === value);
}

function isLeadPriority(value: string): value is (typeof leadPriorityOptions)[number] {
  return leadPriorityOptions.some((option) => option === value);
}

export default async function HqInboxPage(
  props: {
    searchParams?: Promise<Record<string, string | string[] | undefined>>;
  }
) {
  await requireInternalUser("/hq/inbox");
  const searchParams = await props.searchParams;
  const requestedStatus = getParam(searchParams?.status);
  const status = isLeadStatus(requestedStatus) ? requestedStatus : "";
  const assignedToUserId = getParam(searchParams?.assignedToUserId);
  const orgId = getParam(searchParams?.orgId);
  const requestedPriority = getParam(searchParams?.priority);
  const priority = isLeadPriority(requestedPriority) ? requestedPriority : "";
  const requestedDue = getParam(searchParams?.due);
  const due = ["overdue", "through_today", "today", "this_week"].includes(requestedDue) ? requestedDue : "";
  const contacted = getParam(searchParams?.contacted) === "no" ? "no" : "";
  const requestedSort = getParam(searchParams?.sort);
  const sort = requestedSort === "newest" || requestedSort === "oldest" ? requestedSort : "";
  const q = getParam(searchParams?.q);
  const filters = { q, status, assignedToUserId, orgId, priority, due, contacted, sort };
  const requestedPage = inboxRequestedPage(getParam(searchParams?.page));
  const now = new Date();

  const clauses: Prisma.LeadWhereInput[] = [];
  if (status) clauses.push(inboxStatusWhere(status));
  if (q) clauses.push(inboxSearchWhere(q));
  if (contacted) clauses.push({ firstContactedAt: null });
  if (priority) clauses.push({ priority });
  if (orgId) clauses.push({ orgId });
  if (assignedToUserId) clauses.push({ assignedToUserId: assignedToUserId === "unassigned" ? null : assignedToUserId });
  if (due) {
    const date = due === "overdue" ? { lt: now }
      : due === "today" ? { gte: startOfToday(now), lte: endOfToday(now) }
      : due === "this_week" ? { gte: now, lte: endOfWeek(now) }
      : { lte: endOfToday(now) };
    clauses.push(followUpsInRange(date));
  }
  const where: Prisma.LeadWhereInput = clauses.length ? { AND: clauses } : {};
  const orderBy: Prisma.LeadOrderByWithRelationInput[] = sort === "newest"
    ? [{ createdAt: "desc" }, { id: "desc" }]
    : sort === "oldest"
      ? [{ createdAt: "asc" }, { id: "asc" }]
      : [{ manualFollowUpAt: { sort: "asc", nulls: "last" } }, { nextFollowUpAt: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }, { id: "desc" }];

  const [organizations, internalUsers, total] = await Promise.all([
    prisma.organization.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.user.findMany({ where: { role: "INTERNAL" }, select: { id: true, name: true, email: true }, orderBy: { createdAt: "asc" } }),
    prisma.lead.count({ where }),
  ]);
  const window = inboxPageWindow(total, requestedPage);
  const currentHref = hqInboxHref(filters, window.page);
  const leads = total ? await prisma.lead.findMany({
    where, orderBy, skip: window.skip, take: HQ_INBOX_PAGE_SIZE,
    select: {
      id: true, contactName: true, businessName: true, phoneE164: true,
      status: true, priority: true, manualFollowUpAt: true, nextFollowUpAt: true, createdAt: true,
      org: { select: { name: true } },
      assignedTo: { select: { name: true, email: true } },
      events: { where: { type: { in: bookingEventTypes }, status: { in: activeBookingEventStatuses } }, select: { id: true }, take: 1 },
    },
  }) : [];
  const visibleLeads = leads.map(({ events, ...lead }) => ({
    ...lead,
    status: events.length && lead.status !== "DNC" ? "BOOKED" : lead.status,
    nextFollowUpAt: events.length ? null : lead.manualFollowUpAt ?? lead.nextFollowUpAt,
  }));
  const activeFilterCount = [status, assignedToUserId, orgId, priority, due, contacted].filter(Boolean).length;

  return (
    <>
      <section className={styles.panel} data-workspace-no-fade>
        <h1>{orgId ? (organizations.find(org => org.id === orgId)?.name || "Company") + " leads" : "Leads"}</h1>
        <p className={styles.meta}>Open a lead to view the conversation and plan the next step.</p>
        <form className={styles.form} method="get" action="/hq/inbox">
          {Object.entries(filters).filter(([key, value]) => key !== "q" && Boolean(value)).map(([key, value]) => <input key={key} type="hidden" name={key} value={value} />)}
          <label>Find a lead<input type="search" name="q" maxLength={100} defaultValue={q} placeholder="Name, business, phone or linked email" /></label>
          <button type="submit" className="btn primary">Search leads</button>
          {q ? <a className={styles.action} href={hqInboxHref({ ...filters, q: "" })}>Clear search</a> : null}
        </form>
        <div className={styles.actions}>
          <a className={styles.action} href={`/hq/inbox?due=through_today${orgId ? "&orgId=" + encodeURIComponent(orgId) : ""}`}>Due through today</a>
          <a className={styles.action} href={`/hq/inbox?status=NEW&contacted=no${orgId ? "&orgId=" + encodeURIComponent(orgId) : ""}`}>New and uncontacted</a>
          <a className={styles.action} href={orgId ? `/hq/inbox?orgId=${encodeURIComponent(orgId)}` : "/hq/inbox"}>Clear filters</a>
        </div>
        {(due || contacted === "no") ? <p className={styles.meta}>{contacted === "no" ? "Showing leads not yet contacted." : due === "through_today" ? "Showing open follow-ups due through today." : "Showing selected follow-up dates."}</p> : null}
      </section>
      <details className={`${styles.panel} ${styles.tools}`} data-workspace-no-fade>
        <summary>Filters and sort{activeFilterCount ? ` · ${activeFilterCount} active` : ""}</summary>
        <form className={styles.form} method="get" action="/hq/inbox">
          {q ? <input type="hidden" name="q" value={q} /> : null}
          <label>
            Status
            <select name="status" defaultValue={status}>
              <option value="">All</option>
              {leadStatusOptions.map((option) => (
                <option key={option} value={option}>
                  {formatLabel(option)}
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
            Priority
            <select name="priority" defaultValue={priority}>
              <option value="">All</option>
              {leadPriorityOptions.map((option) => (
                <option key={option} value={option}>
                  {formatLabel(option)}
                </option>
              ))}
            </select>
          </label>

          <label>
            Follow-up due
            <select name="due" defaultValue={due}>
              <option value="">Any</option>
              <option value="overdue">Overdue</option>
              <option value="today">Today</option>
              <option value="through_today">Due through today</option>
              <option value="this_week">This week</option>
            </select>
          </label>

          <label>
            Contact history
            <select name="contacted" defaultValue={contacted}>
              <option value="">Any</option><option value="no">Not yet contacted</option>
            </select>
          </label>
          <label>
            Sort by
            <select name="sort" defaultValue={sort}>
              <option value="">Follow-up first</option>
              <option value="newest">Newest added</option>
              <option value="oldest">Oldest added</option>
            </select>
          </label>
          <button className="btn primary" type="submit">
            Apply filters
          </button>
          <Link className="btn secondary" href="/hq/inbox">
            Reset
          </Link>
        </form>
      </details>

      <section className={styles.panel} data-workspace-no-fade>
        <div className={styles.sectionHead}>
          <h2>{total ? `${window.start.toLocaleString("en-US")}–${window.end.toLocaleString("en-US")} of ${total.toLocaleString("en-US")} leads` : "No matching leads"}</h2>
          {window.pages > 1 ? <HqInboxPager page={window.page} pages={window.pages} filters={filters} /> : null}
        </div>

        {visibleLeads.length === 0 ? (
          <p className="muted" style={{ marginTop: 10 }}>
            No leads match these filters.
          </p>
        ) : (
          <div className={styles.summaryList}>
            {visibleLeads.map((lead) => {
              const overdue = lead.nextFollowUpAt && isOverdueFollowUp(lead.nextFollowUpAt)
                ? `Overdue follow-up: ${formatDateTime(lead.nextFollowUpAt)}`
                : null;
              return (
                <a key={lead.id} className={overdue ? `${styles.row} ${styles.overdueRow}` : styles.row} href={hqLeadDetailHref(lead.id, currentHref)}>
                  <span>
                    <strong>{lead.contactName || lead.businessName || "Unnamed lead"}</strong>
                    <small>{lead.org.name} · {formatLabel(lead.priority)} priority</small>
                    <span className={`badge status-${lead.status.toLowerCase()}`}>{formatLabel(lead.status)}</span>
                    <small>{lead.assignedTo?.name || lead.assignedTo?.email || "Unassigned"}{lead.phoneE164 ? ` · ${lead.phoneE164}` : ""}</small>
                  </span>
                  {overdue ? (
                    <span className={styles.overdueMarker} role="img" aria-label={overdue} title={overdue}>
                      <span aria-hidden="true">!</span>
                    </span>
                  ) : (
                    <span className={styles.meta}>
                      {lead.nextFollowUpAt
                        ? <>Follow-up: {formatDateTime(lead.nextFollowUpAt)}</>
                        : <>Added {formatDateTime(lead.createdAt)}</>}
                      <span aria-hidden="true"> →</span>
                    </span>
                  )}
                </a>
              );
            })}
          </div>
        )}
        {window.pages > 1 ? <HqInboxPager page={window.page} pages={window.pages} filters={filters} /> : null}
      </section>
    </>
  );
}


function HqInboxPager({ page, pages, filters }: {
  page: number;
  pages: number;
  filters: Parameters<typeof hqInboxHref>[0];
}) {
  return (
    <nav className={styles.actions} aria-label="Lead results pages">
      {page > 2 ? <a className={styles.action} href={hqInboxHref(filters)}>First</a> : null}
      {page > 1 ? <a className={styles.action} href={hqInboxHref(filters, page - 1)} rel="prev">Previous</a> : null}
      <span className={styles.meta}>Page {page} of {pages}</span>
      {page < pages ? <a className={styles.action} href={hqInboxHref(filters, page + 1)} rel="next">Next</a> : null}
      {page < pages - 1 ? <a className={styles.action} href={hqInboxHref(filters, pages)}>Last</a> : null}
    </nav>
  );
}
