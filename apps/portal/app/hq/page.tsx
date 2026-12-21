import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { followUpsThroughToday, newUncontactedLeads } from "./lead-queues";
import { endeavorPortalOrgId } from "@/lib/endeavor-portal";
import { requireInternalUser } from "@/lib/session";
import TodayActions from "../app/today-actions";
import styles from "./hq.module.css";

export const dynamic = "force-dynamic";

const nextLead = {
  id: true,
  contactName: true,
  businessName: true,
  org: { select: { name: true } },
} satisfies Prisma.LeadSelect;

function title(row: { contactName: string | null; businessName: string | null }) {
  return row.contactName || row.businessName || "Unnamed lead";
}

export default async function HqDashboardPage({ searchParams }: { searchParams: Promise<{ mobile?: string }> }) {
  await requireInternalUser("/hq");
  const now = new Date();
  const endeavorId = endeavorPortalOrgId();
  const followUp = followUpsThroughToday(now);
  const fresh = newUncontactedLeads;
  const [dueCount, newCount, dueLeads, newLeads, companies] = await Promise.all([
    prisma.lead.count({ where: followUp }),
    prisma.lead.count({ where: fresh }),
    prisma.lead.findMany({ where: followUp, orderBy: [{ manualFollowUpAt: "asc" }, { nextFollowUpAt: "asc" }, { id: "asc" }], take: 5, select: { ...nextLead, manualFollowUpAt: true, nextFollowUpAt: true } }),
    prisma.lead.findMany({ where: fresh, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 5, select: nextLead }),
    prisma.organization.findMany({
      select: { id: true, name: true, portalVertical: true },
      orderBy: [{ name: "asc" }, { id: "asc" }],
    }),
  ]);
  const shortcuts = companies.sort((a, b) => Number(b.id === endeavorId) - Number(a.id === endeavorId));

  return (
    <>
      {companies.length > 0 ? (
        <TodayActions companies={shortcuts.map(company => ({ ...company, endeavor: company.id === endeavorId }))}
          mobile={(await searchParams).mobile === "1"} />
      ) : <h1>Today in HQ</h1>}
      <section className={styles.homeQueues} data-workspace-no-fade>
        <div className={styles.actions}>
          <a href="/hq/inbox?due=through_today" className={`${styles.action} ${styles.primary}`}>Follow-ups due · {dueCount}</a>
          <a href="/hq/inbox?status=NEW&contacted=no" className={styles.action}>New leads · {newCount}</a>
        </div>
      </section>
      <section className={styles.panel} data-workspace-no-fade aria-labelledby="hq-lead-search">
        <div>
          <h2 id="hq-lead-search">Find a lead across companies</h2>
          <p className={styles.meta}>Search by name, business, phone, or linked customer email.</p>
        </div>
        <form action="/hq/inbox" method="get" className={styles.form}>
          <label>Lead search<input type="search" name="q" maxLength={100} placeholder="e.g. name or last four digits" /></label>
          <button className="btn primary" type="submit">Search leads</button>
        </form>
      </section>
      <section className={styles.panel} data-workspace-no-fade>
        <div className={styles.sectionHead}>
          <div><h2>Companies</h2><p className={styles.meta}>Jump back into a workspace.</p></div>
          <Link className={styles.action} href="/hq/businesses" prefetch={false}>All companies · {companies.length}</Link>
        </div>
        <div className={styles.summaryList}>
          {shortcuts.map(company => {
            const orgId = encodeURIComponent(company.id);
            return (
              <div key={company.id} className={`${styles.row} ${styles.company}`}>
                <strong><a className="table-link" href={`/hq/businesses/${orgId}`}>{company.name}</a></strong>
                <div className={styles.actions}>
                  <a className={styles.action} href={`/hq/inbox?orgId=${orgId}`}>Leads<span className="sr-only"> for {company.name}</span></a>
                  {company.id === endeavorId && company.portalVertical === "HOMEBUILDER" ? (
                    <a className={styles.action} href={`/app/builder?orgId=${orgId}`}>Open Back Room</a>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      </section>
      <div className={styles.split} data-workspace-no-fade>
        <section className={styles.panel}>
          <div className={styles.sectionHead}><h2>Follow-ups due</h2><a className={styles.action} href="/hq/inbox?due=through_today">View queue</a></div>
          <div className={styles.summaryList}>
            {dueLeads.length ? dueLeads.map(row => {
              const dueAt = row.manualFollowUpAt ?? row.nextFollowUpAt;
              const overdue = dueAt && dueAt < now;
              return (
                <a key={row.id} className={styles.row} href={`/hq/leads/${row.id}`}>
                  <span><strong>{title(row)}</strong><small>{row.org.name}</small></span>
                  <span className={`badge ${overdue ? "status-overdue" : "status-follow_up"}`}>{overdue ? "Overdue" : "Today"}</span>
                </a>
              );
            }) : <p className={styles.meta}>No open follow-ups due through today.</p>}
          </div>
        </section>
        <section className={styles.panel}>
          <div className={styles.sectionHead}><h2>New leads</h2><a className={styles.action} href="/hq/inbox?status=NEW&contacted=no">View new leads</a></div>
          <div className={styles.summaryList}>
            {newLeads.length ? newLeads.map(row => (
              <a key={row.id} className={styles.row} href={`/hq/leads/${row.id}`}>
                <span><strong>{title(row)}</strong><small>{row.org.name}</small></span>
                <span aria-hidden="true">→</span>
              </a>
            )) : <p className={styles.meta}>No new uncontacted leads.</p>}
          </div>
        </section>
      </div>
    </>
  );
}
