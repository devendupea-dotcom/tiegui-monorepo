import { isEndeavorPortal } from "@/lib/endeavor-portal";
import Link from "next/link";
import { buildWorkspaceHref } from "@/lib/workspace-tools";
import { redirect } from "next/navigation";
import { getRequestTranslator } from "@/lib/i18n";
import { isNextNavigationSignal } from "@/lib/next-navigation-signal";
import OwnerCommandCenter from "./owner-command-center";
import WorkerOpsDashboard from "./worker-ops-dashboard";
import { getParam, resolveAppScope, withOrgQuery } from "./_lib/portal-scope";
import { requireAppPageViewer } from "./_lib/portal-viewer";

export const dynamic = "force-dynamic";

export default async function AppHomePage(
  props: {
    searchParams?: Promise<Record<string, string | string[] | undefined>>;
  }
) {
  const searchParams = await props.searchParams;
  const t = await getRequestTranslator();

  try {
    const requestedOrgId = getParam(searchParams?.orgId);
    const scope = await resolveAppScope({ nextPath: "/app", requestedOrgId });

    const endeavor = isEndeavorPortal(scope.orgId);
    const previewingEndeavor = endeavor && requestedOrgId === scope.orgId;
    if (scope.internalUser && !previewingEndeavor) {
      redirect(withOrgQuery("/app/calendar", scope.orgId, true));
    }

    const viewer = await requireAppPageViewer({
      nextPath: "/app",
      orgId: scope.orgId,
    });

    if (viewer.calendarAccessRole === "OWNER" || viewer.calendarAccessRole === "ADMIN") {
      if (endeavor && !scope.internalUser) {
        const destination = getParam(searchParams?.quickAdd) === "1" ? "/app/builder?quickAdd=1" : "/app/builder";
        redirect(buildWorkspaceHref(destination, { orgId: scope.orgId, mobile: getParam(searchParams?.mobile) === "1" }));
      }
      return <OwnerCommandCenter scope={scope} mobile={getParam(searchParams?.mobile) === "1"} />;
    }

    return <WorkerOpsDashboard scope={scope} viewer={viewer} />;
  } catch (error) {
    if (isNextNavigationSignal(error)) {
      throw error;
    }
    console.error("AppHomePage hard failure.", error);
    return (
      <section className="card">
        <h1>{t("dashboard.error.title")}</h1>
        <p className="muted">{t("dashboard.error.body")}</p>
        <div className="quick-actions" style={{ marginTop: 12 }}>
          <Link className="btn secondary" href="/app/calendar">
            {t("dashboard.error.openCalendar")}
          </Link>
          <Link className="btn secondary" href="/app/inbox">
            {t("dashboard.error.openInbox")}
          </Link>
        </div>
      </section>
    );
  }
}
