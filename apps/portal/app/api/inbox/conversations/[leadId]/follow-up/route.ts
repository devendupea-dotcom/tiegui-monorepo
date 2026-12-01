import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { loadInboxFollowUps } from "@/lib/inbox-follow-up-store";
import { AppApiError, assertOrgWriteAccess, assertCanMutateLeadJob, canManageAnyOrgJobs, requireAppApiActor } from "@/lib/app-api-permissions";

export async function POST(req: Request, context: { params: Promise<{ leadId: string }> }) {
  try {
    const actor = await requireAppApiActor();
    const { leadId } = await context.params;
    const lead = await prisma.lead.findUnique({ where: { id: leadId }, select: { id: true, orgId: true, conversationHandledThroughAt: true } });
    if (!lead) throw new AppApiError("Conversation not found.", 404);
    assertOrgWriteAccess(actor, lead.orgId);
    if (!canManageAnyOrgJobs(actor)) await assertCanMutateLeadJob({ actor, orgId: lead.orgId, leadId });
    const input = await req.json().catch(() => null);
    if (!input || !["handle", "reopen"].includes(input.action)) throw new AppApiError("Invalid action.", 400);
    const current = (await loadInboxFollowUps(lead.orgId, [lead])).get(leadId);
    if (!current?.throughAt || current.throughAt !== input.throughAt) throw new AppApiError("New activity arrived. Refresh and review it first.", 409);
    // Store the reviewed activity time, never the click time: new arrivals remain open.
    const throughAt = input.action === "handle" ? new Date(current.throughAt) : null;
    await prisma.$transaction(async tx => {
      await tx.lead.update({ where: { id: leadId }, data: { conversationHandledThroughAt: throughAt } });
      await tx.leadNote.create({ data: { orgId: lead.orgId, leadId, createdByUserId: actor.id, body: input.action === "handle" ? `Marked conversation handled through ${current.throughAt}.` : "Reopened conversation follow-up." } });
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof AppApiError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    return NextResponse.json({ ok: false, error: "Could not update follow-up status." }, { status: 500 });
  }
}
