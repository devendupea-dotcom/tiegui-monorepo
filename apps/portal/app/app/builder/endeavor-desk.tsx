import { isEndeavorTeamConversationEnabled, unseenTeamMessages } from "@/lib/buyer-team-conversation";
import { getRequestTranslator } from "@/lib/i18n";
import { prisma } from "@/lib/prisma";
import { buildWorkspaceHref } from "@/lib/workspace-tools";
import { dealerProjectsNeedingAttention, unreadBuyerUpdate } from "./dealer-queues";
import styles from "./endeavor-desk.module.css";

type Props = {
  orgId: string;
  viewerId: string;
  orgName: string;
  mobile: boolean;
  activeContracts: number;
  activeBuilds: number;
  openEstimates: number;
  staffWorkspace: boolean;
};

const modules = [
  { title: "Buyer pipeline", detail: "Inquiries and follow-ups", href: "/app/jobs?openOnly=1", icon: "buyers" },
  { title: "Contracts", detail: "Agreements and payment milestones", href: "/app/builder#dealer-contracts", icon: "contracts" },
  { title: "Build projects", detail: "Active jobs, notes, and schedules", href: "/app/jobs/records", icon: "builds" },
  { title: "Schedule", detail: "Deliveries, walkthroughs, and appointments", href: "/app/dispatch", icon: "schedule" },
  { title: "Estimates", detail: "Quotes and change requests", href: "/app/estimates", icon: "estimates" },
  { title: "Buyer updates", detail: "Manage private buyer links", href: "/app/builder#buyer-projects", icon: "updates" },
] as const;

const moduleKey = { buyers: "Buyers", contracts: "Contracts", builds: "Builds", schedule: "Schedule", estimates: "Estimates", updates: "Updates" } as const;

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

export default async function EndeavorDesk({ orgId, viewerId, orgName, mobile, activeContracts, activeBuilds, openEstimates, staffWorkspace }: Props) {
  const t = await getRequestTranslator();
  const showTeam = isEndeavorTeamConversationEnabled(orgId);
  const now = new Date();
  const active = { orgId, journeyCompletedAt: null };
  const buyerReview = { orgId, journeyUpdates: { some: unreadBuyerUpdate } } as const;
  const [activeProjects, attentionCount, waitingCount, reviews, unseenProjects] = await Promise.all([
    prisma.buyerProject.count({ where: active }),
    prisma.buyerProject.count({ where: dealerProjectsNeedingAttention(orgId, now) }),
    prisma.buyerProject.count({ where: buyerReview }),
    prisma.buyerProject.findMany({
      where: buyerReview,
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
      take: 3,
      select: { id: true, projectName: true, buyerName: true },
    }),
    showTeam ? prisma.buyerProject.count({ where: { orgId, teamMessages: { some: unseenTeamMessages(viewerId) } } }) : Promise.resolve(0),
  ]);

  const shortName = orgName.replace(/\s+Homes NW$/i, "").trim() || orgName;
  const scoped = (path: string) => buildWorkspaceHref(path, { orgId, mobile });
  const shortcuts = [
    { label: t("dashboard.focus.newEstimate"), href: "/app/estimates?create=1", path: "M4 3h11l4 4v14H4V3Zm8 6v8m-4-4h8" },
    { label: t("dashboard.focus.scanNotes"), href: "/app/field-notes", path: "M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5M7 8h10M7 12h10m-10 4h6" },
    { label: t("dashboard.focus.addJob"), href: "/app/calendar?quickAction=schedule", path: iconPaths.schedule },
    { label: t("dashboard.focus.invoices"), href: "/app/invoices", path: iconPaths.estimates },
  ];
  const label = (value: number) => new Intl.NumberFormat("en-US").format(value);

  return (
    <div className={styles.desk}>
      <header className={styles.hero} data-workspace-no-fade>
        <div className={styles.heroBody}>
          <div className={styles.heroCopy}>
            {!staffWorkspace && <p className={styles.kicker}>{orgName}</p>}
            <h1>{staffWorkspace ? t("endeavor.staff.welcome", { name: shortName }) : "Dealer Back Room"}</h1>
            {staffWorkspace && <p className={styles.intro}>{t("endeavor.staff.deskIntro")}</p>}
            <div className={styles.heroActions}>
              <a className={staffWorkspace ? `${styles.primary} endeavor-primary` : styles.primary} href={scoped("/app/jobs?openOnly=1")}>{t("endeavor.staff.openInquiries")} <span aria-hidden="true">↗</span></a>
              {staffWorkspace && <a className={styles.projectLink} href={scoped("/app/jobs?openOnly=1&mine=1")}>{t("endeavor.contact.mine")}</a>}
              <a className={styles.projectLink} href={scoped("/app/builder/workboard")}>{t("endeavor.staff.activeProjects")} <span aria-hidden="true">→</span></a>
            </div>
          </div>
          <HomeElevation />
        </div>
      </header>

      <nav className={styles.shortcuts} aria-label={t("dashboard.focus.quickActions")} data-workspace-no-fade>
        {shortcuts.map(({ label, href, path }) => (
          <a key={href} href={scoped(href)}>
            <svg className={styles.icon} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d={path} />
            </svg>
            <span>{label}</span>
          </a>
        ))}
      </nav>

      <section className={styles.panel} aria-labelledby="endeavor-priorities">
        <div className={styles.sectionHead}>
          <h2 id="endeavor-priorities">{t("endeavor.staff.attention")}</h2>
        </div>
        <div className={styles.priorityGrid}>
          {showTeam && <a className={styles.priority} href={scoped("/app/builder/workboard?view=team_unseen")}>
            <span className={styles.tag} data-attention={unseenProjects > 0 ? "" : undefined}>{label(unseenProjects)}</span>
            <div><strong>{t("endeavor.staff.unseenTeam")}</strong><p>{t("endeavor.staff.unseenTeamBody")}</p></div>
            <span className={styles.arrow} aria-hidden="true">→</span>
          </a>}
          <a className={styles.priority} href={scoped("/app/builder/workboard?view=attention")}>
            <span className={styles.tag} data-attention={attentionCount > 0 ? "" : undefined}>{label(attentionCount)}</span>
            <div><strong>{t("endeavor.staff.check")}</strong><p>{t("endeavor.staff.checkBody")}</p></div>
            <span className={styles.arrow} aria-hidden="true">→</span>
          </a>
          <div className={styles.review}>
            <a className={styles.priority} href={scoped("/app/builder/workboard?view=buyer_review")}>
              <span className={styles.tag}>{label(waitingCount)}</span>
              <div><strong>{t("endeavor.staff.reviewQueue")}</strong><p>{waitingCount ? t("endeavor.staff.reviewBody") : t("endeavor.staff.caughtUp")}</p></div>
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

      <details className={styles.scoreboard}>
        <summary className={styles.disclosureSummary}>{t("endeavor.staff.tools")}</summary>
        <nav className={styles.moduleGrid} aria-label={t("endeavor.staff.toolNav")}>
          {modules.filter((item) => !staffWorkspace || !["estimates", "builds"].includes(item.icon)).map((item) => (
            <a key={item.href} href={scoped(item.href)} className={styles.module}>
              <DeskIcon name={item.icon} />
              <span className={styles.moduleCopy}><strong>{staffWorkspace ? t(`endeavor.staff.tool${moduleKey[item.icon]}`) : item.title}</strong><span className={styles.detail}>{staffWorkspace ? t(`endeavor.staff.tool${moduleKey[item.icon]}Detail`) : item.detail}</span></span>
              <span className={styles.arrow} aria-hidden="true">→</span>
            </a>
          ))}
        </nav>
      </details>

      <details className={styles.scoreboard}>
        <summary className={styles.disclosureSummary}>{t("endeavor.staff.countTitle")}</summary>
        <dl className={styles.metrics}>
          {[
            { value: activeProjects, title: t("endeavor.staff.buyerProjects"), detail: t("endeavor.staff.active") },
            { value: activeContracts, title: "Contracts", detail: t("endeavor.staff.active") },
            { value: activeBuilds, title: t("endeavor.staff.builds"), detail: t("endeavor.staff.active") },
            { value: openEstimates, title: "Estimates", detail: t("endeavor.staff.draftOrSent") },
          ].filter(({ title }) => !staffWorkspace || title !== "Estimates").map(({ value, title, detail }) => (
            <div className={styles.stat} key={title}>
              <dt>{title}<span>{detail}</span></dt>
              <dd>{label(value)}</dd>
            </div>
          ))}
        </dl>
      </details>
    </div>
  );
}
