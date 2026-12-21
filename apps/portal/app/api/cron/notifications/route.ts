import { isValidCronSecret } from "@/lib/cron-auth";
import { drainNotificationQueue } from "@/lib/notification-delivery";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function sweep(request: Request) {
  const headers = { "Cache-Control": "no-store" };
  if (!isValidCronSecret(request, process.env.CRON_SECRET)) {
    return Response.json({ ok: false }, { status: 401, headers });
  }
  try {
    const result = await drainNotificationQueue();
    return Response.json({ ok: true, ...result }, { headers });
  } catch {
    return Response.json({ ok: false, error: "Notification sweep failed." }, { status: 500, headers });
  }
}

export { sweep as GET, sweep as POST };
