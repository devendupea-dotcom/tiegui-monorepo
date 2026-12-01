import { prisma } from "@/lib/prisma";
import { withOrgQuery } from "../_lib/portal-scope";
import { dealerProjectsNeedingAttention, unreadBuyerUpdate } from "./dealer-queues";
import styles from "./endeavor-desk.module.css";

type Props = {
  orgId: string;
  orgName: string;
  internalUser: boolean;
  activeContracts: number;
  activeBuilds: number;
  openEstimates: number;
};

const modules = [
  { title: "Buyer pipeline", detail: "Inquiries and follow-ups", href: "/app/jobs?openOnly=1", icon: "buyers" },
  { title: "Contracts", detail: "Agreements and payment milestones", href: "/app/builder#dealer-contracts", icon: "contracts" },
  { title: "Build projects", detail: "Active jobs, notes, and schedules", href: "/app/jobs/records", icon: "builds" },
  { title: "Schedule", detail: "Deliveries, walkthroughs, and appointments", href: "/app/dispatch", icon: "schedule" },
  { title: "Estimates", detail: "Quotes and change requests", href: "/app/estimates", icon: "estimates" },
  { title: "Buyer updates", detail: "Manage private buyer links", href: "/app/builder#buyer-projects", icon: "updates" },
] as const;

const iconPaths = {
  buyers: "M15 20v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2m15-12a3 3 0 0 1 0 6m4 6v-2a4 4 0 0 0-3-3.9M12 7a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z",
  contracts: "M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8Zm0 0v5h5M8 15l2 2 5-5",
  builds: "m3 11 9-8 9 8M5 10v10h14V10m-9 10v-6h4v6",
  schedule: "M7 3v4m10-4v4M4 10h16M6 5h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Zm3 11 2 2 4-4",
  estimates: "M6 3h12v17l-3-1.5-3 1.5-3-1.5L6 20Zm3 5h6m-6 4h6",
  updates: "M5 4h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9l-5 4v-4a2 2 0 0 1-1-2V6a2 2 0 0 1 2-2Zm3 5h8m-8 4h5",
} satisfies Record<(typeof modules)[number]["icon"], string>;

function DeskIcon({ name }: { name: keyof typeof iconPaths }) {
  return <svg className={styles.icon} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={iconPaths[name]} /></svg>;
}

function HomeElevation() {
  return (
    <svg className={styles.elevation} viewBox="0 0 360 166" fill="none" aria-hidden="true">
      <g stroke="currentColor" strokeWidth=".65" opacity=".5">
        <path d="M10 139h338M20 145h318M25 22v133m304-133v133M20 26h315M24 150h307" />
        <path strokeDasharray="3 5" d="M25 42h304M25 119h304M183 18v138M50 35v109m260-109v109" />
        <path d="m20 31 10-10m294 10 10-10M20 155l10-10m294 10 10-10" />
      </g>
      <g stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round">
        <path d="M49 138V83l59-33 59 33v55m0-31h142v31M167 88l52-28 100 37h-10v10M37 89l71-40 71 40m40-29V48h15v18M156 85v53m-96 0V89m-8 31h104m11 7h142" />
        <path d="M84 138v-37h24v37m-18-20h2m31-17h18v19h-18Zm9 0v19m-9-9h18m55-12h30v20h-30Zm15 0v20m34-20h33v20h-33Zm16 0v20" />
      </g>
    </svg>
  );
}

export default async function EndeavorDesk({ orgId, orgName, internalUser, activeContracts, activeBuilds, openEstimates }: Props) {
  const now = new Date();
  const active = { orgId, journeyCompletedAt: null };
  const buyerReview = { orgId, journeyUpdates: { some: unreadBuyerUpdate } } as const;
  const [activeProjects, attentionCount, waitingCount, reviews] = await Promise.all([
    prisma.buyerProject.count({ where: active }),
    prisma.buyerProject.count({ where: dealerProjectsNeedingAttention(orgId, now) }),
    prisma.buyerProject.count({ where: buyerReview }),
    prisma.buyerProject.findMany({
      where: buyerReview,
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
      take: 3,
      select: { id: true, projectName: true, buyerName: true },
    }),
  ]);

  const scoped = (path: string) => withOrgQuery(path, orgId, internalUser);
  const label = (value: number) => new Intl.NumberFormat("en-US").format(value);

  return (
    <div className={styles.desk}>
      <header className={styles.hero} data-workspace-no-fade>
        <div className={styles.heroBody}>
          <div className={styles.heroCopy}>
            <p className={styles.kicker}>{orgName}</p>
            <h1>Dealer Back Room</h1>
            <p className={styles.intro}>Track buyers, projects, and what’s next.</p>
            <div className={styles.heroActions}>
              <a className={styles.primary} href={scoped("/app/builder/workboard?view=attention")}>See priorities <span aria-hidden="true">↗</span></a>
              <a className={styles.projectLink} href={scoped("/app/builder/workboard")}>All active projects <span aria-hidden="true">→</span></a>
            </div>
          </div>
          <HomeElevation />
        </div>
      </header>

      <section className={styles.scoreboard} aria-labelledby="endeavor-snapshot">
        <h2 id="endeavor-snapshot">Your pipeline at a glance</h2>
        <dl className={styles.metrics}>
          {[
            { value: activeProjects, title: "Buyer projects", detail: "Active" },
            { value: activeContracts, title: "Contracts", detail: "Active" },
            { value: activeBuilds, title: "Builds", detail: "Active" },
            { value: openEstimates, title: "Estimates", detail: "Draft or sent" },
          ].map(({ value, title, detail }) => (
            <div className={styles.stat} key={title}>
              <dt>{title}<span>{detail}</span></dt>
              <dd>{label(value)}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className={styles.panel} aria-labelledby="endeavor-priorities">
        <div className={styles.sectionHead}>
          <h2 id="endeavor-priorities">What needs attention</h2>
        </div>
        <div className={styles.priorityGrid}>
          <a className={styles.priority} href={scoped("/app/builder/workboard?view=attention")}>
            <span className={styles.tag} data-attention={attentionCount > 0 ? "" : undefined}>{label(attentionCount)}</span>
            <div><strong>Projects to check</strong><p>Overdue follow-up, missing owner or lead, or no internal next step.</p></div>
            <span className={styles.arrow} aria-hidden="true">→</span>
          </a>
          <div className={styles.review}>
            <a className={styles.priority} href={scoped("/app/builder/workboard?view=buyer_review")}>
              <span className={styles.tag}>{label(waitingCount)}</span>
              <div><strong>Buyer updates to review</strong><p>{waitingCount ? "See every project waiting for review." : "You’re caught up."}</p></div>
              <span className={styles.arrow} aria-hidden="true">→</span>
            </a>
            {reviews.length > 0 ? (
              <ul>
                {reviews.map((project) => (
                  <li key={project.id}><a href={scoped(`/app/builder/projects/${encodeURIComponent(project.id)}`)}><span><strong>{project.projectName}</strong><small>{project.buyerName}</small></span><span aria-hidden="true">→</span></a></li>
                ))}
              </ul>
            ) : null}
          </div>
        </div>
      </section>

      <section className={styles.panel} aria-labelledby="endeavor-workspaces">
        <div className={styles.sectionHead}>
          <h2 id="endeavor-workspaces">Work areas</h2>
        </div>
        <nav className={styles.moduleGrid} aria-label="Dealer work areas">
          {modules.map((item) => (
            <a key={item.href} href={scoped(item.href)} className={styles.module}>
              <DeskIcon name={item.icon} />
              <span className={styles.moduleCopy}><strong>{item.title}</strong><span className={styles.detail}>{item.detail}</span></span>
              <span className={styles.arrow} aria-hidden="true">→</span>
            </a>
          ))}
        </nav>
      </section>
    </div>
  );
}
