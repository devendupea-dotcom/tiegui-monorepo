import { tourCookieName } from "@/lib/tour-invitation";
import AppTour from "../app/app-tour";
import { homeScreenMetadata } from "../home-screen-metadata";
import TieGuiBrand from "@/components/tiegui-brand";
import Link from "next/link";
import { NextIntlClientProvider } from "next-intl";
import { getGoogleSyncAlertState } from "@/lib/integrations/google-sync";
import { checkRequiredTables } from "@/lib/internal-health";
import { getRequestI18nContext } from "@/lib/i18n";
import { requireInternalUser } from "@/lib/session";
import HqNav from "./hq-nav";
import HealthLink from "./health/health-link";
import LocaleToggle from "../app/locale-toggle";
import WorkspacePreferences from "../app/workspace-preferences";
import NotificationCenter from "../app/notification-center";
import { initialNotificationCount } from "@/lib/notification-center";
import styles from "./hq.module.css";
import PortalActionFeedback from "../_components/portal-action-feedback";
import WorkspaceScrollFade from "../_components/workspace-scroll-fade";

export const metadata = homeScreenMetadata;

export default async function HqLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const { locale, messages } = await getRequestI18nContext();
  const user = await requireInternalUser("/hq");
  const unread = user.id && initialNotificationCount({ id: user.id, internalUser: true, accessibleOrgs: [] });
  const dbTables = await checkRequiredTables({ ttlMs: 60_000 }).catch(
    () => null,
  );
  const syncAlert = await getGoogleSyncAlertState({
    cronStaleMinutes: 15,
    queueDepthThreshold: 80,
    errorRateThreshold: 0.25,
    errorRateWindowMinutes: 60,
  }).catch(() => null);

  const alertReasons: string[] = [];
  if (syncAlert?.flags.staleCron) {
    if (syncAlert.lastCronMinutesAgo === null) {
      alertReasons.push("No cron run has been recorded yet");
    } else {
      alertReasons.push(
        `Last cron run ${syncAlert.lastCronMinutesAgo}m ago (threshold ${syncAlert.thresholds.cronStaleMinutes}m)`,
      );
    }
  }
  if (syncAlert?.flags.queueDepthExceeded) {
    alertReasons.push(
      `Queue depth ${syncAlert.queueDepth.totalOpen} (threshold ${syncAlert.thresholds.queueDepthThreshold})`,
    );
  }
  if (syncAlert?.flags.errorRateExceeded) {
    alertReasons.push(
      `Recent error rate ${(syncAlert.recent.errorRate * 100).toFixed(1)}% over ${syncAlert.recent.windowMinutes}m`,
    );
  }

  const missingTables = dbTables?.missing || [];
  const missingPreview = missingTables.slice(0, 4).join(", ");
  const missingSuffix =
    missingTables.length > 4 ? `, and ${missingTables.length - 4} more` : "";

  return (
    <NextIntlClientProvider locale={locale} messages={messages}>
      <main className={`page ${styles.shell}`} id="hq-workspace-content" data-workspace-appearance>
        <WorkspaceScrollFade rootId="hq-workspace-content" />
        <a className={styles.skipLink} href="#hq-main">Skip to page content</a>
        <PortalActionFeedback />
        <header className={styles.header} data-workspace-no-fade>
          <div className={styles.bar}>
            <div className={styles.brand}><TieGuiBrand compact /><span>HQ</span></div>
            <div className={styles.actions}>
              {user.id && unread && <NotificationCenter key={user.id} viewerId={user.id} initialCount={await unread} />}
              <LocaleToggle quickSwitch />
              <WorkspacePreferences accountId={user.id} />
              {/* NextAuth serves a standalone confirmation document at this API endpoint. */}
              {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
              <a className={styles.action} href="/api/auth/signout?callbackUrl=%2Flogin">Sign out</a>
            </div>
          </div>
          <HqNav />
          <div className={styles.toolBar}>
            <HealthLink />
            <details className={styles.tools}>
              <summary data-glass="">{locale === "es" ? "Herramientas" : "More tools"}</summary>
              <div className={styles.actions}>
                <a className={styles.action} href="/contractor-demo">Contractor account · Demo</a>
                <a className={styles.action} href="/hq/messaging">Texting settings</a>
                <a className={styles.action} href="/hq/integrations/google/health">Google Calendar connection</a>
              </div>
            </details>
          </div>
        </header>
        <div className={styles.content} id="hq-main" tabIndex={-1}>{children}</div>
        {!dbTables ? (
          <section className="card tone-panel danger">
            <p className="muted" style={{ margin: 0 }}>
              DB health check failed. Some features may be broken until
              migrations are applied.{" "}
              <a
                href="/api/internal/health"
                className="link"
                target="_blank"
                rel="noreferrer"
              >
                View internal health
              </a>
              .
            </p>
          </section>
        ) : missingTables.length > 0 ? (
          <section className="card tone-panel danger">
            <p className="muted" style={{ margin: 0 }}>
              DB schema incomplete: missing {missingPreview}
              {missingSuffix}. Run migrations before treating prod as live.{" "}
              <a
                href="/api/internal/health"
                className="link"
                target="_blank"
                rel="noreferrer"
              >
                View internal health
              </a>
              .
            </p>
          </section>
        ) : null}
        {syncAlert?.showBanner ? (
          <section className="card tone-panel danger">
            <h2 style={{ marginBottom: 8 }}>Google Sync Warning</h2>
            <p className="muted">
              {alertReasons.join(" • ")}. Review sync health to run recovery
              actions.
            </p>
            <div className="quick-links" style={{ marginTop: 12 }}>
              <Link
                className="btn secondary"
                href="/hq/integrations/google/health"
              >
                Open Sync Health
              </Link>
            </div>
          </section>
        ) : null}
        <AppTour marker={user.id && tourCookieName(user.id)} hq internalUser />
      </main>
    </NextIntlClientProvider>
  );
}
