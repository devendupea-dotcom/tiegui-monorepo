import { AppApiError, assertOrgWriteAccess, canManageAnyOrgJobs, requireAppApiActor } from "@/lib/app-api-permissions";
import { prisma } from "@/lib/prisma";
import { matchingQuoteReminder } from "@/lib/quote-reminders";

function timestamp(value: unknown) {
  if (typeof value !== "string") return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString() === value ? date : null;
}

export async function POST(req: Request, context: { params: Promise<{ estimateId: string }> }) {
  try {
    const actor = await requireAppApiActor();
    const { estimateId } = await context.params;
    const input = await req.json().catch(() => null);
    const orgId = typeof input?.orgId === "string" ? input.orgId.trim() : "";
    const expected = timestamp(input?.expectedAt);
    const now = new Date();
    const until = input?.action === "snooze" ? timestamp(input.until) : null;
    if (!orgId || !expected || expected > now ||
        !(input.action === "done" || (until && until > now))) {
      throw new AppApiError("Invalid reminder change.", 400);
    }
    assertOrgWriteAccess(actor, orgId);
    const workerId = canManageAnyOrgJobs(actor) ? null : actor.id;
    // Conditional update protects against a stale tab completing a newer reminder.
    const updated = await prisma.estimate.updateMany({
      where: matchingQuoteReminder({ orgId, workerId }, estimateId, expected),
      data: { followUpCompletedAt: until ? null : now, followUpSnoozedUntil: until },
    });
    if (!updated.count) throw new AppApiError("Reminder changed. Refresh and review it.", 409);
    return Response.json({ ok: true });
  } catch (error) {
    if (error instanceof AppApiError) return Response.json({ ok: false, error: error.message }, { status: error.status });
    return Response.json({ ok: false, error: "Could not update the reminder." }, { status: 500 });
  }
}
