import { buildWorkspaceHref } from "@/lib/workspace-tools";
import type { AppPageViewer } from "../../_lib/portal-viewer";

export const metaPath = "/app/inbox/meta";
export const metaSettings = "/app/settings#meta-inbox";

export type InboxChannel = "FACEBOOK" | "INSTAGRAM";
export type MetaView = {
  orgId: string;
  mobile: boolean;
  channel?: InboxChannel;
  page: number;
  threadId?: string;
};

// The store also verifies an active, direct client membership. An effective
// calendar role alone cannot authorize an agency or an internal support user.
export function canRequestMeta(viewer: Pick<AppPageViewer, "internalUser" | "calendarAccessRole">) {
  return (
    !viewer.internalUser && (viewer.calendarAccessRole === "OWNER" || viewer.calendarAccessRole === "ADMIN")
  );
}

export function parseMetaView(orgId: string, query: Record<string, string | string[] | undefined>): MetaView {
  const { threadId, channel, page } = query;
  return {
    orgId,
    mobile: query.mobile === "1",
    channel: channel === "FACEBOOK" || channel === "INSTAGRAM" ? channel : undefined,
    page: typeof page === "string" && /^[1-9]\d{0,5}$/.test(page) ? Math.min(100000, Number(page)) : 1,
    threadId: typeof threadId === "string" && /^[a-z0-9_-]{1,128}$/i.test(threadId) ? threadId : undefined,
  };
}

export function metaHref(view: MetaView, warning = false) {
  const query = new URLSearchParams();
  if (view.channel) query.set("channel", view.channel);
  if (view.page > 1) query.set("page", String(view.page));
  if (view.threadId) query.set("threadId", view.threadId);
  if (warning) query.set("review", "1");
  return buildWorkspaceHref(metaPath + "?" + query, view);
}
