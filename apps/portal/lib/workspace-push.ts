import { after } from "next/server";
import type { WebPushPayload } from "./web-push-display";
import { validPushWorkspace } from "./push-policy";

export type WorkspaceAlert = {
  orgId: string;
  kind: Exclude<WebPushPayload["kind"], "test">;
  eventId: string;
  actorUserId?: string | null;
};

// Only call after a successful commit. Provider failures must not roll back a
// booking, fail a webhook acknowledgement or retry the original transaction.
export function scheduleWorkspacePush(input: WorkspaceAlert) {
  if (!process.env.WEB_PUSH_VAPID_KEYS || !validPushWorkspace(input.orgId) || !input.eventId) return;
  try {
    after(async () => {
      try {
        const { deliverWorkspacePush } = await import("./push-delivery");
        await deliverWorkspacePush(input);
      } catch {
        console.warn("Workspace push delivery failed.", input.kind);
      }
    });
  } catch {
    console.warn("No request context for workspace push.", input.kind);
  }
}
