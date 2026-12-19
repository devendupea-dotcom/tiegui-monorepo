import Link from "next/link";
import WorkspaceBrandLink from "./_components/workspace-brand-link";
import { endeavorPortalOrgId, getEndeavorPortalBrand, getEndeavorPreviewBrand } from "@/lib/endeavor-portal";
import { NextIntlClientProvider, createTranslator } from "next-intl";
import type { CalendarAccessRole } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { isInternalRole, requireSessionUser } from "@/lib/session";
import {
  AppApiError,
  requireAppApiActor,
  resolveActorOrgId,
} from "@/lib/app-api-permissions";
import { getRequestI18nContext } from "@/lib/i18n";
import ClientPortalNav from "./client-portal-nav";
import LocaleToggle from "./locale-toggle";
import LogoutButton from "./logout-button";
import QuickAddLeadButton from "./quick-add-lead-button";
import MobileActionBar from "./mobile-action-bar";
import MobilePortalMenu from "./mobile-portal-menu";
import WorkspacePreferences from "./workspace-preferences";
import OfflineSyncBootstrap from "../offline-sync-bootstrap";
import MobileModeFlag from "./mobile-mode-flag";
import WorkspaceToolSearch from "./workspace-tool-search";
import WorkspaceLink from "./_components/workspace-link";
import PortalActionFeedback from "../_components/portal-action-feedback";
import WorkspaceScrollFade from "../_components/workspace-scroll-fade";

export const dynamic = "force-dynamic";

export default async function ClientPortalLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const { locale, messages } = await getRequestI18nContext();
  const t = createTranslator({ locale, messages });
  const user = await requireSessionUser("/app");
  const internalUser = isInternalRole(user.role);
  const displayName = user.name?.trim()
    ? user.name.trim().split(/\s+/)[0] || user.name.trim()
    : user.email?.split("@")[0] || (internalUser ? "Admin" : "Contractor");
  let defaultOrgId: string | null = null;
  let calendarAccessRole: CalendarAccessRole = internalUser
    ? "OWNER"
    : "WORKER";
  let portalVertical: string | null = null;
  let singleClientWorkspace = false;
  let endeavorOrgId: string | null = null;
  try {
    const actor = await requireAppApiActor();
    const configuredId = endeavorPortalOrgId();
    if (actor.internalUser || actor.accessibleOrgs.some((org) => org.orgId === configuredId)) {
      endeavorOrgId = configuredId || null;
    }
    singleClientWorkspace = !actor.internalUser && actor.accessibleOrgs.length === 1;
    try {
      defaultOrgId = await resolveActorOrgId({ actor });
      calendarAccessRole = actor.calendarAccessRole;
    } catch (error) {
      if (error instanceof AppApiError && error.status === 400) {
        const [firstOrg] = actor.accessibleOrgs;
        if (firstOrg) {
          defaultOrgId = firstOrg.orgId;
          calendarAccessRole = firstOrg.effectiveOrgRole;
        }
      }
      if (
        !(error instanceof AppApiError) ||
        (error.status !== 400 && error.status !== 404)
      ) {
        console.error(
          "ClientPortalLayout failed to resolve active workspace context.",
          error,
        );
      }
    }
  } catch (error) {
    console.error("ClientPortalLayout failed to load workspace actor.", error);
  }

  const onboardingOrg = defaultOrgId
    ? await prisma.organization
        .findUnique({
          where: { id: defaultOrgId },
          select: {
            id: true,
            name: true,
            logoPhotoId: true,
            onboardingCompletedAt: true,
            portalVertical: true,
          },
        })
        .catch((error) => {
          console.error(
            "ClientPortalLayout failed to load onboarding status.",
            error,
          );
          return null;
        })
    : null;
  if (onboardingOrg?.portalVertical) {
    portalVertical = onboardingOrg.portalVertical;
  }
  const endeavorBrand = singleClientWorkspace && onboardingOrg
    ? await getEndeavorPortalBrand(onboardingOrg)
    : null;
  const previewBrand = internalUser ? getEndeavorPreviewBrand() : null;
  const showOnboardingReminder =
    !internalUser &&
    (calendarAccessRole === "OWNER" || calendarAccessRole === "ADMIN") &&
    !endeavorBrand &&
    onboardingOrg !== null &&
    !onboardingOrg.onboardingCompletedAt;
  const brandTitle = internalUser
    ? t("portalLayout.internalBrandTitle")
    : t("portalLayout.brandTitle");
  const brandSubtitle = internalUser
    ? t("portalLayout.internalBrandSubtitle")
    : t("portalLayout.brandSubtitle");
  const brandDescription = internalUser
    ? t("portalLayout.internalBrandDescription")
    : t("portalLayout.brandDescription");
  const workspaceSettingsLabel = internalUser
    ? t("portalLayout.internalWorkspaceSettings")
    : t("portalLayout.workspaceSettings");
  const workspaceLabel = locale.startsWith("es")
    ? "Tu espacio"
    : "Your workspace";
  const workspaceDescription = locale.startsWith("es")
    ? "Clientes, proyectos y próximos pasos."
    : "People, projects, and next steps.";
  const canUseQuickActions = Boolean(defaultOrgId) &&
    (internalUser || calendarAccessRole === "OWNER" || calendarAccessRole === "ADMIN" || calendarAccessRole === "WORKER");
  const quickAddButtonLabel = internalUser
    ? t("buttons.addLeadToWorkspace")
    : t("buttons.addLead");

  return (
    <NextIntlClientProvider locale={locale} messages={messages}>
      <OfflineSyncBootstrap userId={user.id ?? ""}>
      <MobileModeFlag />
      <PortalActionFeedback />
      <a className="workspace-skip" href="#workspace-content">
        {locale.startsWith("es") ? "Ir al contenido" : "Skip to content"}
      </a>
      <main className="portal-shell" data-workspace-appearance data-endeavor-portal={endeavorBrand ? "" : undefined} lang={endeavorBrand ? locale : undefined}>
        <aside className="portal-sidebar">
          <div className="portal-brand">
            <WorkspaceBrandLink
              defaultOrgId={defaultOrgId}
              staffBrand={endeavorBrand}
              preview={previewBrand}
              title={brandTitle}
              subtitle={brandSubtitle}
              description={brandDescription}
            />
          </div>

          <ClientPortalNav
            calendarAccessRole={calendarAccessRole}
            defaultOrgId={defaultOrgId}
            internalUser={internalUser}
            portalVertical={portalVertical}
            endeavorWorkspace={Boolean(endeavorBrand)}
            endeavorOrgId={endeavorOrgId}
          />

          <section className="portal-profile">
            <p className="portal-profile-label">
              {t("portalLayout.signedInAs")}
            </p>
            <p className="portal-profile-name">{displayName}</p>
            <p className="portal-profile-email">{user.email || ""}</p>
          </section>

          {internalUser ? (
            <section className="portal-profile">
              <p className="portal-profile-label">
                {t("portalLayout.internalPreview")}
              </p>
              <Link className="portal-side-link" href="/hq" prefetch={false}>
                {t("portalLayout.openHq")}
              </Link>
            </section>
          ) : null}

          <section className="portal-profile">
            <WorkspaceLink
              className="portal-side-link"
              href="/app/settings"
              defaultOrgId={defaultOrgId}
              prefetch={false}
            >
              {workspaceSettingsLabel}
            </WorkspaceLink>
            <LogoutButton label={locale === "es" ? "Cerrar sesión" : "Log Out"} returnTo={endeavorBrand ? "/login?workspace=endeavor" : undefined} />
          </section>
        </aside>

        <section className="portal-content">
          <MobilePortalMenu
            calendarAccessRole={calendarAccessRole}
            defaultOrgId={defaultOrgId}
            displayName={displayName}
            email={user.email || ""}
            internalUser={internalUser}
            portalVertical={portalVertical}
            endeavorBrand={endeavorBrand}
            previewBrand={previewBrand}
            endeavorOrgId={endeavorOrgId}
          />
          <header className="portal-topbar">
            <div className="portal-topbar-copy">
              <p>{endeavorBrand ? (locale.startsWith("es") ? "Entregas de viviendas" : "Home deliveries") : workspaceLabel}</p>
              {!endeavorBrand && <span>{workspaceDescription}</span>}
            </div>
            <div className="portal-topbar-actions">
              {endeavorBrand && <div className="endeavor-desktop-language"><LocaleToggle fullNames /></div>}
              {!endeavorBrand && <WorkspaceToolSearch
                endeavorOrgId={endeavorOrgId}
                defaultOrgId={defaultOrgId}
                internalUser={internalUser}
                portalVertical={portalVertical}
                calendarAccessRole={calendarAccessRole}
              />}
              <WorkspacePreferences accountId={user.id} />
              <QuickAddLeadButton
                defaultOrgId={defaultOrgId}
                internalUser={internalUser}
                calendarAccessRole={calendarAccessRole}
                label={endeavorBrand ? (locale.startsWith("es") ? "Añadir consulta" : "Add inquiry") : quickAddButtonLabel}
                compactLabel={endeavorBrand ? (locale.startsWith("es") ? "Consulta" : "Inquiry") : t("buttons.addLead")}
              />
            </div>
          </header>
          {showOnboardingReminder ? (
            <section className="card portal-onboarding-reminder">
              <div className="stack-cell">
                <strong>{t("portalLayout.onboardingPausedTitle")}</strong>
                <p className="muted">
                  {t("portalLayout.onboardingPausedDescription")}
                </p>
                <Link
                  className="btn primary"
                  href="/app/onboarding"
                  prefetch={false}
                >
                  {t("portalLayout.resumeOnboarding")}
                </Link>
              </div>
            </section>
          ) : null}
          <div
            id="workspace-content"
            className="workspace-content"
            tabIndex={-1}
          >
            {children}
          </div>
          <WorkspaceScrollFade rootId="workspace-content" />
          {canUseQuickActions && !endeavorBrand ? <MobileActionBar defaultOrgId={defaultOrgId} /> : null}
        </section>
      </main>
      </OfflineSyncBootstrap>
    </NextIntlClientProvider>
  );
}
