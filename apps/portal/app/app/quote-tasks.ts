import { formatDateTimeForDisplay } from "@/lib/calendar/dates";
import type { loadDueQuotes } from "@/lib/quote-reminders";
import { buildWorkspaceHref } from "@/lib/workspace-tools";
import type { Task } from "./owner-today-view";

export function quoteTasks(quotes: Awaited<ReturnType<typeof loadDueQuotes>>, context: {
  orgId: string; mobile: boolean; locale: string; timeZone: string; canEdit: boolean;
}) {
  const es = context.locale.startsWith("es");
  const rows: Task[] = quotes.rows.map(quote => {
    const href = buildWorkspaceHref("/app/estimates/" + encodeURIComponent(quote.id), context);
    const date = formatDateTimeForDisplay(quote.dueAt, {
      month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
    }, context);
    return {
      id: quote.id, name: quote.customerName || quote.title,
      preview: (es ? "Seguimiento de presupuesto" : "Estimate follow-up") + " · " + quote.estimateNumber,
      activityLabel: date,
      actionLabel: es ? "Ver presupuesto" : "Open estimate",
      href, actionHref: href,
      reminder: { kind: "estimate", dueAt: quote.dueAt.toISOString(), canEdit: context.canEdit },
    };
  });
  return { rows, count: quotes.count, href: buildWorkspaceHref("/app/estimates/follow-ups", context) };
}
