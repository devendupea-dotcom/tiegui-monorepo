import { prisma } from "@/lib/prisma";
import { requireInternalUser } from "@/lib/session";
import { normalizeEnvValue } from "@/lib/env";
import { followUpsThroughToday } from "../lead-queues";
import styles from "../hq.module.css";

export const dynamic = "force-dynamic";

export default async function HqBusinessesPage(props: { searchParams?: Promise<Record<string,string|string[]|undefined>> }) {
  await requireInternalUser("/hq/businesses");
  const params = await props.searchParams;
  const search = typeof params?.q === "string" ? params.q.trim().slice(0, 90) : "";
  const endeavorId = normalizeEnvValue(process.env.ENDEAVOR_ORG_ID);
  const [organizations, dueCounts] = await Promise.all([
    prisma.organization.findMany({
      where: search ? { name: { contains: search, mode: "insensitive" } } : {},
      select: { id: true, name: true, portalVertical: true, _count: { select: { leads: true } } },
      orderBy: [{ name: "asc" }, { id: "asc" }],
    }),
    prisma.lead.groupBy({
      by: ["orgId"],
      where: followUpsThroughToday(),
      _count: { _all: true },
    }),
  ]);
  const dueByOrg = new Map(dueCounts.map((item) => [item.orgId, item._count._all]));
  const sorted = [...organizations].sort((a, b) => Number(b.id === endeavorId) - Number(a.id === endeavorId));
  return (
    <>
      <section className={styles.panel} data-workspace-no-fade>
        <h1>Companies</h1>
        <p className={styles.meta}>Select a company name to see its activity and next steps.</p>
        <form method="get" className={styles.form}>
          <label>Company name<input name="q" type="search" defaultValue={search} placeholder="Search by name" maxLength={90} /></label>
          <button type="submit" className="btn primary">Search</button>
          {search ? <a className={styles.action} href="/hq/businesses">Clear</a> : null}
        </form>
      </section>
      <section className={styles.panel} data-workspace-no-fade>
        <h2>{sorted.length} {sorted.length === 1 ? "company" : "companies"}</h2>
        <div className={styles.summaryList}>
          {sorted.length ? sorted.map(org => {
            const portalLabel = org.portalVertical === "HOMEBUILDER" ? "Back Room" : "Portal";
            return (
              <article className={`${styles.row} ${styles.company}`} key={org.id}>
                <span><strong><a className="table-link" href={`/hq/businesses/${encodeURIComponent(org.id)}`}>{org.name}</a></strong><small>{org._count.leads} total leads · {dueByOrg.get(org.id) ?? 0} follow-ups due</small></span>
                <div className={styles.actions}>
                  <a className={styles.action} href={`/hq/inbox?orgId=${encodeURIComponent(org.id)}`} aria-label={`Leads for ${org.name}`}>Leads</a>
                  <a className={styles.action} href={`${org.portalVertical === "HOMEBUILDER" ? "/app/builder" : "/app"}?orgId=${encodeURIComponent(org.id)}`} aria-label={`${portalLabel} for ${org.name}`}>{portalLabel}</a>
                  <a className={styles.action} href={`/hq/businesses/${encodeURIComponent(org.id)}/analytics`} aria-label={`Analytics & social for ${org.name}`}>Analytics &amp; social</a>
                  <a className={styles.action} href={`/hq/businesses/${encodeURIComponent(org.id)}`} aria-label={`Settings for ${org.name}`}>Settings</a>
                </div>
              </article>
            );
          }) : <p className={styles.meta}>{search ? "No companies match that name." : "No companies have been added yet."}</p>}
        </div>
      </section>
    </>
  );
}
