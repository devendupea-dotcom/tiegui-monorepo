import PortalLanguageSwitch from "@/components/portal-language-switch";
import { getRequestLocale, getRequestTranslator } from "@/lib/i18n";
import EndeavorPortalLogo from "@/components/endeavor-portal-logo";
import { getEndeavorPortalBrand } from "@/lib/endeavor-portal";
import { AppApiError } from "@/lib/app-api-permissions";
import {
  formatBuyerProjectStageLabel,
  getBuyerProjectByToken,
} from "@/lib/buyer-projects";
import BuyerJourneyForm from "@/components/buyer-journey-form";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const metadata = {
  referrer: "no-referrer" as const,
  robots: {
    index: false,
    follow: false,
  },
};

function formatProjectDate(value: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(new Date(value));
}

function formatProjectMoneyFromCents(value: number, locale: string): string {
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(value / 100);
}

function resolveExternalHomeUrl(input: {
  homeUrl: string | null;
  website: string;
}): string | null {
  if (!input.homeUrl) return null;
  if (
    input.homeUrl.startsWith("http://") ||
    input.homeUrl.startsWith("https://")
  ) {
    return input.homeUrl;
  }
  if (!input.website) return input.homeUrl;
  return `${input.website.replace(/\/$/, "")}/${input.homeUrl.replace(/^\//, "")}`;
}

export default async function BuyerProjectPage(props: {
  params: Promise<{
    token: string;
  }>;
}) {
  const [params, locale, translate] = await Promise.all([props.params, getRequestLocale(), getRequestTranslator()]);
  const t = (key: Parameters<typeof translate>[0], values?: Record<string, string | number>) => translate(key, values);

  try {
    const project = await getBuyerProjectByToken(params.token, locale);
    const [brand, updates] = await Promise.all([
      getEndeavorPortalBrand(project.organization),
      prisma.buyerJourneyUpdate.findMany({
      where: { buyerProjectId: project.projectId },
      orderBy: { createdAt: "desc" },
      take: 100,
      select: {
        id: true,
        stage: true,
        kind: true,
        text: true,
        author: true,
        reviewedBy: true,
        reviewedAt: true,
        createdAt: true,
        videoKey: true,
        videoType: true,
      },
      }),
    ]);
    const journeyEndpoint = `/api/buyer-journey/${encodeURIComponent(params.token)}`;
    const homeUrl = resolveExternalHomeUrl({
      homeUrl: project.selectedHome.url,
      website: project.organization.website,
    });
    const homeFacts = [
      project.selectedHome.type,
      project.selectedHome.beds ? t("endeavor.buyer.beds", { count: project.selectedHome.beds }) : null,
      project.selectedHome.bathsLabel,
      project.selectedHome.sqft ? t("endeavor.buyer.squareFeet", { area: project.selectedHome.sqft.toLocaleString(locale) }) : null,
    ].filter(Boolean);

    return (
      <main className="estimate-share-page tracking-page" data-endeavor-portal={brand ? "" : undefined} lang={locale}>
        <section className="card estimate-share-card tracking-card">
          <header className="estimate-share-header">
            <div className="estimate-share-brand">
              <div className="stack-cell">
                {brand ? <EndeavorPortalLogo brand={brand} /> : (
                  <span className="estimate-share-eyebrow">Endeavor Home Journey</span>
                )}
                <h1>{brand ? t("endeavor.buyer.title") : project.organization.name}</h1>
                {project.organization.website ? (
                  <a
                    href={project.organization.website}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {project.organization.website}
                  </a>
                ) : null}
              </div>
            </div>
            <div className="stack-cell estimate-share-status">
              {brand && <PortalLanguageSwitch />}
              <span className="badge status-scheduled">
                {project.currentStageLabel}
              </span>
              <strong>{project.projectName}</strong>
              <span className="muted">
                {t("endeavor.buyer.privateRoom", { name: project.buyerName })}
              </span>
            </div>
          </header>

          <div className="estimate-share-meta-grid">
            <article className="estimate-share-panel">
              <span className="muted">{t("endeavor.buyer.type")}</span>
              <strong>{project.projectTypeLabel}</strong>
              <span>{project.timeline || t("endeavor.buyer.timeline")}</span>
              <span className="muted">
                {t("endeavor.buyer.updated", { date: formatProjectDate(project.updatedAt, locale) })}
              </span>
            </article>
            <article className="estimate-share-panel">
              <span className="muted">{t("endeavor.buyer.budget")}</span>
              <strong>{project.budgetRange || t("endeavor.buyer.budgetPending")}</strong>
              <span>
                {project.financingStatus || t("endeavor.buyer.financingPending")}
              </span>
              <span className="muted">
                {project.landStatus || t("endeavor.buyer.landPending")}
              </span>
            </article>
            <article className="estimate-share-panel">
              <span className="muted">{t("endeavor.buyer.contact")}</span>
              <strong>{project.organization.name}</strong>
              {project.organization.phone ? (
                <span>{project.organization.phone}</span>
              ) : null}
              {project.organization.email ? (
                <span>{project.organization.email}</span>
              ) : null}
            </article>
          </div>

          <section className="estimate-share-section">
            <div className="dispatch-panel-head">
              <div>
                <h2>{t("endeavor.buyer.selectedHome")}</h2>
                <p className="muted">
                  {t("endeavor.buyer.selectedContext")}
                </p>
                <a className="btn secondary buyer-project-reply-action" href="#buyer-project-reply">{t("endeavor.buyer.askAboutHome")}</a>
              </div>
            </div>

            <article className="estimate-share-panel">
              <span className="muted">
                {project.selectedHome.modelSeries ||
                  project.selectedHome.status ||
                  t("endeavor.buyer.modelStarting")}
              </span>
              <strong>
                {project.selectedHome.title || t("endeavor.buyer.selectionPending")}
              </strong>
              {homeFacts.length > 0 ? (
                <span>{homeFacts.join(" | ")}</span>
              ) : null}
              {project.selectedHome.priceLabel ? (
                <span>{project.selectedHome.priceLabel}</span>
              ) : null}
              {project.selectedHome.locationLabel ? (
                <span>{project.selectedHome.locationLabel}</span>
              ) : null}
              {homeUrl ? (
                <a href={homeUrl} target="_blank" rel="noreferrer">
                  {t("endeavor.buyer.viewHome")}
                </a>
              ) : null}
            </article>
          </section>

          <section className="estimate-share-section">
            <div className="dispatch-panel-head">
              <div>
                <h2>{t("endeavor.buyer.journey")}</h2>
                <p className="muted">
                  {t("endeavor.buyer.journeyBody")}
                </p>
                <a className="btn secondary buyer-project-reply-action" href="#buyer-project-reply">{t("endeavor.buyer.askAboutTimeline")}</a>
              </div>
            </div>

            <div className="tracking-progress-grid">
              {project.milestones.map((step, index) => (
                <article
                  key={step.key}
                  className={`tracking-progress-step tracking-progress-step--${step.state}`}
                  aria-current={step.state === "current" ? "step" : undefined}
                >
                  <span className="tracking-progress-index">{index + 1}</span>
                  <strong>{step.label}</strong>
                  <span className="muted">{step.detail}</span>
                </article>
              ))}
            </div>
          </section>

          <section id="buyer-project-reply" className="estimate-share-section buyer-journey" tabIndex={-1} aria-labelledby="buyer-project-reply-title">
            <h2 id="buyer-project-reply-title">{t("endeavor.buyer.updates")}</h2>
            <p className="muted">
              {t("endeavor.buyer.updatesBody")}
            </p>
            <BuyerJourneyForm
              endpoint={journeyEndpoint}
              locale={locale}
              stages={project.milestones}
              currentStage={project.currentStage}
            />
            {updates.map((update) => (
              <article className="journey-entry" key={update.id}>
                <strong>
                  {formatBuyerProjectStageLabel(update.stage, locale)} ·{" "}
                  {update.kind === "BUYER"
                    ? update.reviewedAt
                      ? t("endeavor.buyer.reviewed")
                      : t("endeavor.buyer.pendingReview")
                    : update.kind === "ADVANCED"
                      ? t("endeavor.buyer.stepCompleted")
                      : t("endeavor.buyer.teamUpdate")}
                </strong>
                <p className="muted">
                  {update.author} ·{" "}
                  {formatProjectDate(update.createdAt.toISOString(), locale)}
                </p>
                <p className="journey-update-text">{update.text}</p>
                {update.kind !== "BUYER" ? (
                  <a className="btn secondary buyer-project-reply-action" href="#buyer-project-reply">
                    {t("endeavor.buyer.askAboutUpdate")}
                  </a>
                ) : null}
                {update.reviewedBy ? (
                  <p className="muted">{t("endeavor.buyer.reviewedBy", { name: update.reviewedBy })}</p>
                ) : null}
                {update.videoKey ? (
                  <>
                    <video
                      controls
                      playsInline
                      preload="none"
                      aria-label={t("endeavor.buyer.privateVideo")}
                    >
                      <source
                        src={`${journeyEndpoint}?video=${encodeURIComponent(update.id)}`}
                        type={update.videoType || undefined}
                      />
                    </video>
                    <a
                      href={`${journeyEndpoint}?video=${encodeURIComponent(update.id)}`}
                      className="btn secondary"
                    >
                      {t("endeavor.buyer.openVideo")}
                    </a>
                  </>
                ) : null}
              </article>
            ))}
          </section>

          {project.contractProject ? (
            <section className="estimate-share-section">
              <div className="dispatch-panel-head">
                <div>
                  <h2>{t("endeavor.buyer.contractBuild")}</h2>
                  <p className="muted">
                    {t("endeavor.buyer.contractBuildBody")}
                  </p>
                </div>
              </div>

              <div className="estimate-share-meta-grid">
                <article className="estimate-share-panel">
                  <span className="muted">{t("endeavor.buyer.contractStatus")}</span>
                  <strong>{project.contractProject.statusLabel}</strong>
                  {project.contractProject.contractDocumentUrl ? (
                    <a
                      href={project.contractProject.contractDocumentUrl}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {project.contractProject.contractDocumentLabel ||
                        t("endeavor.buyer.openContract")}
                    </a>
                  ) : (
                    <span>{t("endeavor.buyer.contractPending")}</span>
                  )}
                  <span className="muted">
                    {project.contractProject.contractSignedAt
                      ? t("endeavor.buyer.signed", { date: formatProjectDate(project.contractProject.contractSignedAt, locale) })
                      : t("endeavor.buyer.signaturePending")}
                  </span>
                </article>
                <article className="estimate-share-panel">
                  <span className="muted">{t("endeavor.buyer.depositPayments")}</span>
                  <strong>{project.contractProject.paymentStatusLabel}</strong>
                  <span>
                    {project.contractProject.depositDueCents === null
                      ? t("endeavor.buyer.depositAmount")
                      : formatProjectMoneyFromCents(project.contractProject.depositDueCents, locale)}
                  </span>
                  <span className="muted">
                    {project.contractProject.depositPaidAt
                      ? t("endeavor.buyer.depositReceived", { date: formatProjectDate(project.contractProject.depositPaidAt, locale) })
                      : t("endeavor.buyer.depositPending")}
                  </span>
                </article>
                <article className="estimate-share-panel">
                  <span className="muted">{t("endeavor.buyer.changeOrders")}</span>
                  <strong>
                    {project.contractProject.changeOrderStatusLabel}
                  </strong>
                  <span>
                    {project.contractProject.activeStartedAt
                      ? t("endeavor.buyer.buildStarted", { date: formatProjectDate(project.contractProject.activeStartedAt, locale) })
                      : t("endeavor.buyer.buildPending")}
                  </span>
                  {project.contractProject.completedAt ? (
                    <span className="muted">
                      {t("endeavor.buyer.completedDate", { date: formatProjectDate(project.contractProject.completedAt, locale) })}
                    </span>
                  ) : null}
                </article>
              </div>
            </section>
          ) : null}

          <section className="estimate-share-section">
            <div className="estimate-share-meta-grid">
              <article className="estimate-share-panel">
                <span className="muted">{t("endeavor.buyer.buyerNext")}</span>
                <strong>{project.currentStageLabel}</strong>
                <span>
                  {project.buyerNextStep ||
                    project.milestones.find((step) => step.state === "current")
                      ?.buyerPrompt}
                </span>
                <a className="btn primary buyer-project-reply-action" href="#buyer-project-reply">
                  {t("endeavor.buyer.replyToStep")}
                </a>
                <span className="muted">{t("endeavor.buyer.replyForReview")}</span>
              </article>
              <article className="estimate-share-panel">
                <span className="muted">{t("endeavor.buyer.buyerGoal")}</span>
                <strong>
                  {project.buyerGoal
                    ? t("endeavor.buyer.shared")
                    : t("endeavor.buyer.toConfirm")}
                </strong>
                {project.buyerGoal ? <span>{project.buyerGoal}</span> : null}
              </article>
              <article className="estimate-share-panel">
                <span className="muted">{t("endeavor.buyer.projectNotes")}</span>
                <strong>
                  {project.publicNotes || t("endeavor.buyer.notesPending")}
                </strong>
                <span className="muted">
                  {t("endeavor.buyer.created", { date: formatProjectDate(project.createdAt, locale) })}
                </span>
              </article>
            </div>
          </section>
        </section>
      </main>
    );
  } catch (error) {
    const message = error instanceof AppApiError && locale === "en" ? error.message : t("endeavor.buyer.unavailableBody");

    return (
      <main className="estimate-share-page tracking-page" lang={locale}>
        <section className="card estimate-share-card">
          <div className="portal-empty-state tracking-empty-state">
            <strong>{t("endeavor.buyer.unavailable")}</strong>
            <p className="muted">{message}</p>
          </div>
        </section>
      </main>
    );
  }
}
