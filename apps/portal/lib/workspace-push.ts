import { after } from "next/server";
import type { WebPushPayload } from "./web-push-display";
import { validPushWorkspace } from "./push-policy";

export type WorkspaceAlert = {
  orgId: string;
  kind: Exclude<WebPushPayload["kind"], "test">;
  eventId: string;
  actorUserId?: string | null;
};

// Await persistence after the business transaction commits. An interrupted
// after() callback only delays delivery until the next scheduled sweep.
export async function scheduleWorkspacePush(input: WorkspaceAlert) {
  if (!validPushWorkspace(input.orgId) || !input.eventId) return;
  let id: string | null;
  try {
    const { recordWorkspaceNotification } = await import("./notification-store");
    id = await recordWorkspaceNotification(input);
  } catch {
    // A notification outage must not cause the caller to resubmit a booking,
    // an inbound text, or another already committed operation.
    console.warn("Workspace notification could not be recorded.", input.kind);
    return;
  }
  if (!id) return;
  try {
    after(async () => {
      try {
        const { drainNotificationQueue } = await import("./notification-delivery");
        await drainNotificationQueue(id);
      } catch {
        console.warn("Workspace notification queued for later delivery.", input.kind);
      }
    });
  } catch {
    console.warn("No request context. Workspace notification queued.", input.kind);
  }
}
