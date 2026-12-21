import type { Prisma } from "@prisma/client";
import { recordWorkspaceNotification } from "./notification-store";
import { after } from "next/server";
import type { WebPushPayload } from "./web-push-display";
import { validPushWorkspace } from "./push-policy";

export type WorkspaceAlert = {
  orgId: string;
  kind: Exclude<WebPushPayload["kind"], "test">;
  eventId: string;
  actorUserId?: string | null;
};

// This is part of the source transaction. Only delivery is best-effort here:
// the callback uses a separate connection and can only see committed jobs.
// The scheduled sweep recovers an interrupted callback. Rollbacks leave no job.
export async function scheduleWorkspacePush(input: WorkspaceAlert, tx: Prisma.TransactionClient) {
  if (!validPushWorkspace(input.orgId) || !input.eventId) return;
  const id = await recordWorkspaceNotification(input, tx);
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
