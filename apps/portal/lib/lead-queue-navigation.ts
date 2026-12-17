import { buildWorkspaceHref } from "./workspace-tools";

const leadQueuePath = "/app/jobs";
const allowedFilters = ["status", "priority", "openOnly", "lane", "q", "page", "due", "mine"] as const;

export function leadQueueReturnHref(value: unknown, context: { orgId: string; mobile: boolean }) {
  const filters = new URLSearchParams();
  if (typeof value === "string" && value.length <= 1500 && value.startsWith(`${leadQueuePath}?`)) {
    const incoming = new URL(value, "https://app.tieguisolutions.com").searchParams;
    for (const name of allowedFilters) {
      const filter = incoming.get(name);
      if (filter) filters.set(name, filter.slice(0, 100));
    }
  }
  return buildWorkspaceHref(`${leadQueuePath}${filters.size ? `?${filters}` : ""}`, context);
}
