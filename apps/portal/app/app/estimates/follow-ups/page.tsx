import Link from "next/link";
import { getRequestLocale } from "@/lib/i18n";
import { ensureTimeZone } from "@/lib/calendar/dates";
import { loadDueQuotes } from "@/lib/quote-reminders";
import { prisma } from "@/lib/prisma";
import { buildWorkspaceHref } from "@/lib/workspace-tools";
import { getParam, resolveAppScope } from "../../_lib/portal-scope";
import { requireAppPageViewer } from "../../_lib/portal-viewer";
import { TaskRow } from "../../owner-today-view";
import { quoteTasks } from "../../quote-tasks";
import TodayRefresh from "../../today-refresh";

export default async function EstimateFollowUps({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const mobile = getParam(params.mobile) === "1";
  const nextPath = "/app/estimates/follow-ups";
  const { orgId } = await resolveAppScope({ nextPath, requestedOrgId: getParam(params.orgId) });
  const viewer = await requireAppPageViewer({ nextPath, orgId });
  const workerId = viewer.internalUser || ["OWNER", "ADMIN"].includes(viewer.calendarAccessRole) ? null : viewer.id;
  const at = new Date(getParam(params.after));
  const id = getParam(params.id);
  const cursor = Number.isFinite(at.getTime()) && id && id.length < 150 ? { at, id } : undefined;
  const [page, locale, config] = await Promise.all([
    loadDueQuotes({ orgId, workerId }, new Date(), 20, cursor),
    getRequestLocale(),
    prisma.orgDashboardConfig.findUnique({ where: { orgId }, select: { calendarTimezone: true } }),
  ]);
  const es = locale.startsWith("es");
  const context = { orgId, mobile, locale, timeZone: ensureTimeZone(config?.calendarTimezone),
    canEdit: viewer.internalUser || viewer.calendarAccessRole !== "READ_ONLY" };
  const tasks = quoteTasks(page, context);
  const last = page.rows.at(-1);
  const after = last && new URLSearchParams({ after: last.dueAt.toISOString(), id: last.id });
  return (
    <div className="daily-today">
      <TodayRefresh />
      <header className="day-heading">
        <h1>{es ? "Seguimientos de presupuestos" : "Estimate follow-ups"}</h1>
      </header>
      <div className="day-columns">
        <section>
          <Link href={buildWorkspaceHref("/app", context)}>{es ? "Volver a Hoy" : "Back to Today"}</Link>
          {tasks.rows.map(task => <TaskRow key={task.id} task={task} primary={false} orgId={orgId} spanish={es} />)}
          {!tasks.count && <div className="day-empty">{es ? "No hay más seguimientos pendientes." : "No more estimate follow-ups due."}</div>}
          {cursor && <Link href={tasks.href}>{es ? "Volver al inicio" : "Back to first page"}</Link>}
          {after && tasks.count > tasks.rows.length && (
            <Link className="day-more" href={buildWorkspaceHref(nextPath + "?" + after, context)}>
              {es ? "Siguientes presupuestos" : "Next estimates"}
            </Link>
          )}
        </section>
      </div>
    </div>
  );
}
