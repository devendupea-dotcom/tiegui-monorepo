import { AppApiError, requireAppApiActor } from "@/lib/app-api-permissions";
import { findNotification, isNotificationId } from "@/lib/notification-center";
import { notificationDestination } from "@/lib/notification-destination";

// Only route to server-selected, same-origin app pages. Keep GET read-only
// because a browser or link preview can follow the URL without a tap.
function go(path: string) {
  return new Response(null, {
    status: 303,
    headers: { Location: path, "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" },
  });
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isNotificationId(id)) return go("/app");
  try {
    const actor = await requireAppApiActor();
    const { kind, orgId, eventId } = await findNotification(actor, id);
    if (kind !== "lead" && kind !== "message" && kind !== "booking") return go("/app");
    return go(await notificationDestination({ kind, orgId, eventId }));
  } catch (error) {
    if (error instanceof AppApiError && error.status === 401) {
      return go("/login?next=" + encodeURIComponent("/app/notifications/open/" + id));
    }
    if (!(error instanceof AppApiError)) console.warn("Notification destination unavailable.");
    return go("/app");
  }
}
