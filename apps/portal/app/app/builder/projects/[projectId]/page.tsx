import { buildWorkspaceHref } from "@/lib/workspace-tools";
import { getRequestLocale } from "@/lib/i18n";
import { endeavorDemoProjectName } from "@/lib/endeavor-demo";
import Link from "next/link";
import TeamConversation from "./team-conversation";
import { isEndeavorTeamConversationEnabled } from "@/lib/buyer-team-conversation";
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
  const locale = await getRequestLocale();
  const tr = (en: string, es: string) => locale === "es" ? es : en;

  const path = `/app/builder/projects/${projectId}`;
  const actor = await requireAppOrgActor(path, scope.orgId);
  if (
    !actor.internalUser &&
    !["OWNER", "ADMIN"].includes(actor.calendarAccessRole)
  )
    notFound();
  const scopeLinks = actor.internalUser || actor.accessibleOrgs.length > 1;
  const project = await prisma.buyerProject.findFirst({
    where: { id: projectId, orgId: scope.orgId },
    include: {
      lead: { select: { orgId: true, notes: true, intakeLocationText: true, nextFollowUpAt: true,
        assignedTo: { select: { name: true, organizationMemberships: {
          where: { organizationId: scope.orgId, status: "ACTIVE" }, select: { id: true }, take: 1,
        } } },
      } },
      customer: { select: { orgId: true, email: true, phoneE164: true } },
    },
  });
  if (!project) notFound();
  const lead = project.lead?.orgId === project.orgId ? project.lead : null;
  const customer = project.customer?.orgId === project.orgId ? project.customer : null;
  const projectOrgId = project.orgId;
  const fromDemo = query?.from === "demo" && endeavorDemoProjectName(scope.orgId, project) !== project.projectName;
  const mobile = query?.mobile === "1";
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
    if (fromDemo) search.set("from", "demo");
    if (mobile) search.set("mobile", "1");
    if (page > 1) search.set("updatesPage", String(page));
    return withOrgQuery(`${path}?${search}#buyer-updates`, projectOrgId, scopeLinks);
  }
  const milestones = buildBuyerProjectMilestones(
    project.currentStage,
    Boolean(project.journeyCompletedAt),
    locale,
  );
  const endpoint = `/api/buyer-projects/${project.id}/journey`;
  return (
    <div className="buyer-journey">
      <header className="field-work-hero">
        <Link
          className="fieldboard-link"
          href={buildWorkspaceHref(fromDemo ? "/app/builder/workboard?view=demo" : "/app/builder", {
            orgId: scopeLinks ? project.orgId : null, mobile,
          })}
        >
          {fromDemo ? tr("← Demo projects", "← Proyectos de ejemplo") : tr("← Builder workspace", "← Proyectos")}
        </Link>
        <h1>{endeavorDemoProjectName(scope.orgId, project)}</h1>
        <p className="muted">
          {project.journeyCompletedAt
            ? tr("Journey complete", "Proceso completado")
            : formatBuyerProjectStageLabel(project.currentStage, locale)}
        </p>
        <BuyerProjectTrackingLinkButton buyerProjectId={project.id} locale={locale} />
      </header>

      {isEndeavorTeamConversationEnabled(project.orgId) && <TeamConversation
        orgId={project.orgId} projectId={project.id} viewerId={actor.id} internalUser={scopeLinks}
        locale={locale} pageParam={query?.teamPage} unseenOnly={query?.teamView === "unseen"} result={query?.teamResult} nextStep={project.internalNextStep}
        owner={lead?.assignedTo?.organizationMemberships.length ? lead.assignedTo.name : null}
        due={lead?.nextFollowUpAt ?? null}
      />}

      <section className="card">
        <h2>{tr("Original inquiry", "Consulta original")}</h2>
        <dl className="journey-contact">
          {Object.entries({
            [tr("Name", "Nombre")]: project.buyerName,
            [tr("Email", "Correo electrónico")]: project.email || customer?.email,
            [tr("Phone", "Teléfono")]: project.phoneE164 || customer?.phoneE164,
            [tr("Build city", "Ciudad del proyecto")]: project.buildCity,
            [tr("Build ZIP", "Código postal")]: project.buildZip,
            [tr("Address", "Dirección")]: project.buildAddress || lead?.intakeLocationText,
            [tr("Parcel", "Parcela")]: project.buildParcel,
          }).map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value || tr("Not supplied", "Sin datos")}</dd>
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
        <h2>{tr("Six-step journey", "Etapas de la vivienda")}</h2>
        <ol className="journey-stages">
          {milestones.map((stage) => (
            <li
              key={stage.key}
              aria-current={stage.state === "current" ? "step" : undefined}
            >
              {stage.label} <small>{{
                current: tr("Current", "Actual"),
                complete: tr("Complete", "Completada"),
                upcoming: tr("Upcoming", "Próxima"),
              }[stage.state]}</small>
            </li>
          ))}
        </ol>
        <h3>{tr("Post a buyer update", "Publicar una novedad para el comprador")}</h3>
        <BuyerJourneyForm
          endpoint={endpoint}
          locale={locale}
          stages={milestones}
          currentStage={project.currentStage}
          staff
          privateClips={useDatabaseJourneyVideo(project.orgId)}
          completed={Boolean(project.journeyCompletedAt)}
        />
      </section>

      <section className="card" id="buyer-updates" style={{ scrollMarginTop: "5rem" }}>
        <h2>{tr("Updates & reviews", "Novedades y revisiones")}</h2>
        <nav className="portal-empty-actions" aria-label={tr("Buyer update views", "Vistas de novedades")}>
          <Link prefetch={false} className={`btn ${updatesView === "review" ? "primary" : "secondary"}`} aria-current={updatesView === "review" ? "page" : undefined} href={updatesHref("review")}>
            {tr("Needs review", "Por revisar")} · {reviewCount}
          </Link>
          <Link prefetch={false} className={`btn ${updatesView === "all" ? "primary" : "secondary"}`} aria-current={updatesView === "all" ? "page" : undefined} href={updatesHref("all")}>
            {tr("History", "Historial")} · {historyCount}
          </Link>
        </nav>
        {updates.length === 0 ? (
          <p className="muted">{updatesView === "review" ? tr("No buyer updates waiting for review.", "No hay novedades pendientes de revisión.") : tr("No updates yet.", "Aún no hay novedades.")}</p>
        ) : (
          <p className="muted">{tr("Showing", "Mostrando")} {pagination.from}–{pagination.through} {tr("of", "de")} {total}</p>
        )}
        <div className="stack">
          {updates.map((update) => (
            <article className="journey-entry" key={update.id}>
              <strong>
                {formatBuyerProjectStageLabel(update.stage, locale)} ·{" "}
                {update.kind === "BUYER"
                  ? update.reviewedAt
                    ? tr("Reviewed", "Revisado")
                    : tr("Pending review", "Pendiente de revisión")
                  : update.kind === "ADVANCED"
                    ? tr("Step completed", "Etapa completada")
                    : tr("Team update", "Novedad del equipo")}
              </strong>
              <p className="muted">
                {update.author} ·{" "}
                {update.createdAt.toLocaleDateString(locale, {
                  timeZone: "America/Los_Angeles",
                })}
              </p>
              <p className="journey-update-text">{update.text}</p>
              {update.reviewedBy ? (
                <p className="muted">{tr("Reviewed by", "Revisado por")} {update.reviewedBy}</p>
              ) : null}
              {update.videoKey ? (
                <p className="muted">{tr("Private video published", "Video privado publicado")}</p>
              ) : null}
              {update.emailState === "FAILED" ||
              update.emailState === "NOT_AVAILABLE" ? (
                <p className="muted">
                  {tr("Email not sent. The update is available in the project room.", "El correo no se envió. La novedad está en el espacio del proyecto.")}
                </p>
              ) : null}
              {update.kind === "BUYER" && !update.reviewedAt ? (
                <details>
                  <summary>{tr("Review this update", "Revisar esta novedad")}</summary>
                  <BuyerJourneyForm
                    endpoint={endpoint}
          locale={locale}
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
          <nav className="portal-empty-actions" aria-label={tr("Buyer update pages", "Páginas de novedades")}>
            {pagination.page > 1 ? <Link prefetch={false} className="btn secondary" href={updatesHref(updatesView, pagination.page - 1)}>{tr("Previous updates", "Novedades anteriores")}</Link> : null}
            {pagination.page < pagination.max ? <Link prefetch={false} className="btn secondary" href={updatesHref(updatesView, pagination.page + 1)}>{tr("Next updates", "Novedades siguientes")}</Link> : null}
          </nav>
        ) : null}
      </section>
    </div>
  );
}
