import { endeavorDemoProjectName } from "@/lib/endeavor-demo";
import Link from "next/link";
import { notFound } from "next/navigation";
import BuyerJourneyForm from "@/components/buyer-journey-form";
import {
  buildBuyerProjectMilestones,
  formatBuyerProjectStageLabel,
} from "@/lib/buyer-projects";
import { prisma } from "@/lib/prisma";
import { useDatabaseJourneyVideo } from "@/lib/buyer-journey-video";
import { requireAppOrgActor, withOrgQuery } from "../../../_lib/portal-scope";
import BuyerProjectTrackingLinkButton from "../../buyer-project-tracking-link-button";
import BuyerProjectControls from "../../project-controls";
import {
  buyerUpdatePageSize,
  getBuyerUpdatePage,
  getBuyerUpdateView,
  getBuyerUpdateWhere,
} from "../../buyer-update-pages";

export const dynamic = "force-dynamic";

export default async function BuilderJourneyPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectId: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ projectId }, query] = await Promise.all([params, searchParams]);
  const scope = await prisma.buyerProject.findUnique({
    where: { id: projectId },
    select: { orgId: true, org: { select: { portalVertical: true } } },
  });
  if (!scope || scope.org.portalVertical !== "HOMEBUILDER") notFound();
  const path = `/app/builder/projects/${encodeURIComponent(projectId)}`;
  const actor = await requireAppOrgActor(path, scope.orgId);
  if (
    !actor.internalUser &&
    !["OWNER", "ADMIN"].includes(actor.calendarAccessRole)
  )
    notFound();
  const project = await prisma.buyerProject.findFirst({
    where: { id: projectId, orgId: scope.orgId },
    include: {
      lead: { select: { id: true, orgId: true, deletedAt: true, notes: true, intakeLocationText: true } },
      customer: { select: { orgId: true, email: true, phoneE164: true } },
      contractProject: { select: {
        id: true, orgId: true, contractStatus: true, changeOrderStatus: true,
        paymentStatus: true, contractDocumentUrl: true, contractDocumentLabel: true,
        depositDueCents: true,
      } },
    },
  });
  if (!project) notFound();
  const lead = project.lead?.orgId === project.orgId && !project.lead.deletedAt ? project.lead : null;
  const customer = project.customer?.orgId === project.orgId ? project.customer : null;
  const updatesView = getBuyerUpdateView(query?.updates);
  const reviewWhere = getBuyerUpdateWhere(project.id, "review");
  const historyWhere = getBuyerUpdateWhere(project.id, "all");
  const [reviewCount, historyCount] = await Promise.all([
    prisma.buyerJourneyUpdate.count({ where: reviewWhere }),
    prisma.buyerJourneyUpdate.count({ where: historyWhere }),
  ]);
  const total = updatesView === "review" ? reviewCount : historyCount;
  const pagination = getBuyerUpdatePage(query?.updatesPage, total);
  const updates = await prisma.buyerJourneyUpdate.findMany({
    where: updatesView === "review" ? reviewWhere : historyWhere,
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    skip: pagination.skip,
    take: buyerUpdatePageSize,
    select: {
      id: true, stage: true, kind: true, author: true, text: true, createdAt: true,
      reviewedAt: true, reviewedBy: true, videoKey: true, emailState: true,
    },
  });
  function updatesHref(view: "all" | "review", page = 1) {
    const search = new URLSearchParams({ updates: view });
    if (page > 1) search.set("updatesPage", String(page));
    return withOrgQuery(`${path}?${search}#buyer-updates`, actor.orgId, actor.internalUser);
  }
  const milestones = buildBuyerProjectMilestones(
    project.currentStage,
    Boolean(project.journeyCompletedAt),
  );
  const endpoint = `/api/buyer-projects/${project.id}/journey`;
  return (
    <div className="buyer-journey">
      <header className="field-work-hero">
        <Link
          className="fieldboard-link"
          href={withOrgQuery("/app/builder", project.orgId, actor.internalUser)}
        >
          ← Builder workspace
        </Link>
        <p className="fieldboard-kicker">Buyer project</p>
        <h1>{endeavorDemoProjectName(scope.orgId, project)}</h1>
        <p className="muted">
          {project.journeyCompletedAt
            ? "Journey complete"
            : formatBuyerProjectStageLabel(project.currentStage)}
        </p>
        <div className="portal-empty-actions">
          <BuyerProjectTrackingLinkButton buyerProjectId={project.id} />
          {lead ? (
            <Link className="btn secondary" href={withOrgQuery(`/app/jobs/${encodeURIComponent(lead.id)}`, project.orgId, actor.internalUser)}>
              Open buyer inquiry
            </Link>
          ) : null}
        </div>
      </header>

      <section className="card">
        <h2>Original inquiry</h2>
        <dl className="journey-contact">
          {Object.entries({
            Name: project.buyerName,
            Email: project.email || customer?.email,
            Phone: project.phoneE164 || customer?.phoneE164,
            "Build city": project.buildCity,
            "Build ZIP": project.buildZip,
            Address: project.buildAddress || lead?.intakeLocationText,
            Parcel: project.buildParcel,
          }).map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value || "Not supplied"}</dd>
            </div>
          ))}
        </dl>
        {(project.originalInquiry ||
          lead?.notes ||
          project.buyerGoal) && (
          <p className="journey-update-text">
            {project.originalInquiry ||
              lead?.notes ||
              project.buyerGoal}
          </p>
        )}
      </section>

      <section className="card">
        <h2>Home and planning</h2>
        <dl className="journey-contact">
          {Object.entries({
            "Selected home": project.selectedHomeTitle,
            Budget: project.budgetRange,
            Financing: project.financingStatus,
            "Land status": project.landStatus,
            Timeline: project.timeline,
          }).map(([label, value]) => (
            <div key={label}><dt>{label}</dt><dd>{value || "Not recorded"}</dd></div>
          ))}
        </dl>
      </section>

      <BuyerProjectControls project={project} saved={query?.saved} error={query?.error} />

      <section className="card">
        <h2>Six-step journey</h2>
        <ol className="journey-stages">
          {milestones.map((stage) => (
            <li
              key={stage.key}
              aria-current={stage.state === "current" ? "step" : undefined}
            >
              {stage.label} <small>{stage.state}</small>
            </li>
          ))}
        </ol>
        <h3>Post a buyer update</h3>
        <BuyerJourneyForm
          endpoint={endpoint}
          stages={milestones}
          currentStage={project.currentStage}
          staff
          privateClips={useDatabaseJourneyVideo(project.orgId)}
          completed={Boolean(project.journeyCompletedAt)}
        />
      </section>

      <section className="card" id="buyer-updates" style={{ scrollMarginTop: "5rem" }}>
        <h2>Updates &amp; reviews</h2>
        <nav className="portal-empty-actions" aria-label="Buyer update views">
          <Link prefetch={false} className={`btn ${updatesView === "review" ? "primary" : "secondary"}`} aria-current={updatesView === "review" ? "page" : undefined} href={updatesHref("review")}>
            Needs review · {reviewCount}
          </Link>
          <Link prefetch={false} className={`btn ${updatesView === "all" ? "primary" : "secondary"}`} aria-current={updatesView === "all" ? "page" : undefined} href={updatesHref("all")}>
            History · {historyCount}
          </Link>
        </nav>
        {updates.length === 0 ? (
          <p className="muted">{updatesView === "review" ? "No buyer updates waiting for review." : "No updates yet."}</p>
        ) : (
          <p className="muted">Showing {pagination.from}–{pagination.through} of {total}</p>
        )}
        <div className="stack">
          {updates.map((update) => (
            <article className="journey-entry" key={update.id}>
              <strong>
                {formatBuyerProjectStageLabel(update.stage)} ·{" "}
                {update.kind === "BUYER"
                  ? update.reviewedAt
                    ? "Reviewed"
                    : "Pending review"
                  : update.kind === "ADVANCED"
                    ? "Step completed"
                    : "Team update"}
              </strong>
              <p className="muted">
                {update.author} ·{" "}
                {update.createdAt.toLocaleDateString("en-US", {
                  timeZone: "America/Los_Angeles",
                })}
              </p>
              <p className="journey-update-text">{update.text}</p>
              {update.reviewedBy ? (
                <p className="muted">Reviewed by {update.reviewedBy}</p>
              ) : null}
              {update.videoKey ? (
                <p className="muted">Private video published</p>
              ) : null}
              {update.emailState === "FAILED" ||
              update.emailState === "NOT_AVAILABLE" ? (
                <p className="muted">
                  Email not sent. The update is available in the project room.
                </p>
              ) : null}
              {update.kind === "BUYER" && !update.reviewedAt ? (
                <details>
                  <summary>Review this update</summary>
                  <BuyerJourneyForm
                    endpoint={endpoint}
                    stages={milestones}
                    currentStage={update.stage}
                    staff
                    reviewId={update.id}
                    completed
                  />
                </details>
              ) : null}
            </article>
          ))}
        </div>
        {pagination.max > 1 ? (
          <nav className="portal-empty-actions" aria-label="Buyer update pages">
            {pagination.page > 1 ? <Link prefetch={false} className="btn secondary" href={updatesHref(updatesView, pagination.page - 1)}>Previous updates</Link> : null}
            {pagination.page < pagination.max ? <Link prefetch={false} className="btn secondary" href={updatesHref(updatesView, pagination.page + 1)}>Next updates</Link> : null}
          </nav>
        ) : null}
      </section>
    </div>
  );
}
