import Link from "next/link";
import { getRequestLocale } from "@/lib/i18n";
import { metaInboxSummary } from "@/lib/meta-inbox-store";
import { buildWorkspaceHref } from "@/lib/workspace-tools";
import type { AppPageViewer } from "../../_lib/portal-viewer";
import { canRequestMeta, metaPath, metaSettings } from "./context";
import styles from "./meta.module.css";

export function InboxChannels({
  orgId,
  mobile,
  es,
  meta,
  unread,
}: {
  orgId: string;
  mobile: boolean;
  es: boolean;
  meta: boolean;
  unread: number;
}) {
  const context = { orgId, mobile };
  return (
    <nav className={styles.channels} aria-label={es ? "Bandejas" : "Inboxes"}>
      <Link
        href={buildWorkspaceHref("/app/inbox", context)}
        aria-current={!meta ? "page" : undefined}
        prefetch={false}
      >
        {es ? "SMS y llamadas" : "Texts & calls"}
      </Link>
      <Link
        href={buildWorkspaceHref(metaPath, context)}
        aria-current={meta ? "page" : undefined}
        prefetch={false}
      >
        Meta
        {unread > 0 && (
          <span className={styles.badge} aria-label={es ? `${unread} sin leer` : `${unread} unread`}>
            {unread}
          </span>
        )}
      </Link>
    </nav>
  );
}

export default async function MetaInboxEntry({ viewer, mobile }: { viewer: AppPageViewer; mobile: boolean }) {
  if (!canRequestMeta(viewer)) return null;
  // A Meta outage must not disable the established SMS inbox.
  const [summary, locale] = await Promise.all([
    metaInboxSummary({ id: viewer.id, orgId: viewer.orgId }).catch(() => null),
    getRequestLocale(),
  ]);
  if (!summary) return null;
  const es = locale === "es";
  const context = { orgId: viewer.orgId, mobile };
  if (!summary.connected)
    return viewer.calendarAccessRole === "OWNER" ? (
      <Link className={styles.setup} href={buildWorkspaceHref(metaSettings, context)} prefetch={false}>
        {es ? "Configurar bandeja de Meta" : "Set up Meta inbox"}
        <span aria-hidden="true">→</span>
      </Link>
    ) : null;
  return <InboxChannels {...context} es={es} meta={false} unread={summary.unread} />;
}
