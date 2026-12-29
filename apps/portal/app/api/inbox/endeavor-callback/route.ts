import { AppApiError, assertCanMutateLeadJob, requireAppApiActor } from "@/lib/app-api-permissions";
import { sendEndeavorCallbackReply } from "@/lib/endeavor-callback";
import { allowsEndeavorCallback, ENDEAVOR_CALLBACK_ORG, ENDEAVOR_CALLBACK_SENDER } from "@/lib/endeavor-callback-policy";
import { normalizeE164 } from "@/lib/phone";
import { prisma } from "@/lib/prisma";

export async function POST(req: Request) {
  if (!allowsEndeavorCallback(ENDEAVOR_CALLBACK_ORG, ENDEAVOR_CALLBACK_SENDER)) {
    return Response.json({ error: "Callback texting is paused." }, { status: 404 });
  }
  try {
    const actor = await requireAppApiActor();
    const payload = await req.json().catch(() => null);
    const lead = typeof payload?.leadId === "string" && await prisma.lead.findFirst({
      where: { id: payload.leadId, orgId: ENDEAVOR_CALLBACK_ORG, deletedAt: null },
      select: { id: true, phoneE164: true },
    });
    if (!lead) throw new AppApiError("Callback conversation not found.", 404);
    await assertCanMutateLeadJob({ actor, orgId: ENDEAVOR_CALLBACK_ORG, leadId: lead.id });
    const recipient = normalizeE164(lead.phoneE164);
    if (!recipient) throw new AppApiError("Callback phone number is unavailable.", 422);
    const message = await sendEndeavorCallbackReply({
      orgId: ENDEAVOR_CALLBACK_ORG, leadId: lead.id, recipient, actorId: actor.id,
      staff: payload.staff, scheduledAt: payload.scheduledAt,
    });
    if (!message) {
      return Response.json({
        error: "A recent press-1 callback and a customer reply are required. Check the requested time and whether a confirmation already exists.",
      }, { status: 409 });
    }
    if (!message.providerMessageSid || message.status === "FAILED") {
      return Response.json({ error: "Delivery could not be confirmed. Check the thread and call the customer if needed." }, { status: 502 });
    }
    return Response.json({ ok: true });
  } catch (error) {
    if (error instanceof AppApiError) return Response.json({ error: error.message }, { status: error.status });
    return Response.json({ error: "The callback text could not be confirmed. Check the thread." }, { status: 500 });
  }
}
