"use server";

import { leadQueueReturnHref } from "@/lib/lead-queue-navigation";
import { buildWorkspaceHref } from "@/lib/workspace-tools";
import { revalidatePath } from "next/cache";
import { notFound, redirect } from "next/navigation";
import { requireAppOrgActor } from "../../_lib/portal-scope";
import { isEndeavorPortal } from "@/lib/endeavor-portal";
import { prisma } from "@/lib/prisma";
import { contactMethod, currentStaffStep, handoffMembers, latestStaffContact } from "@/lib/staff-contact";

class StaleContact extends Error {}

// The workboard and this form share the lead owner and the project's private next step.
export async function saveStaffContact(orgId: string, leadId: string, mobile: boolean, fromLeads: string, form: FormData) {
  const path = `/app/jobs/${encodeURIComponent(leadId)}`;
  const origin = encodeURIComponent(leadQueueReturnHref(fromLeads, { orgId, mobile }));
  const back = (result: string) => buildWorkspaceHref(`${path}?${result}&fromLeads=${origin}`, { orgId, mobile });
  const actor = await requireAppOrgActor(path, orgId);
  if (!isEndeavorPortal(orgId) || actor.internalUser || actor.accessSource !== "organization_membership" ||
      !["OWNER", "ADMIN"].includes(actor.calendarAccessRole)) notFound();

  const field = (key: string) => String(form.get(key) ?? "").trim();
  const method = contactMethod(form.get("method"));
  const body = field("outcome");
  const selection = field("owner");
  const clearingStep = selection === "no-follow-up";
  const owner = clearingStep ? "" : selection;
  const instruction = field("instruction");
  const expected = new Date(field("leadVersion"));
  const projectVersion = field("projectVersion");
  if (!method || !body || body.length > 1000 || instruction.length > 600 ||
      Boolean(owner) !== Boolean(instruction) || !Number.isFinite(expected.getTime())) {
    redirect(back("error=contact-fields"));
  }

  try {
    await prisma.$transaction(async tx => {
      const lead = await tx.lead.findFirst({
        where: { orgId, id: leadId, deletedAt: null, updatedAt: expected },
        select: {
          firstContactedAt: true,
          assignedToUserId: true,
          leadNotes: latestStaffContact(orgId),
          buyerProject: {
            select: { id: true, orgId: true, updatedAt: true, journeyCompletedAt: true, internalNextStep: true },
          },
        },
      });
      if (!lead) throw new StaleContact();
      const nextOwnerId = owner || lead.assignedToUserId;
      const recipient = nextOwnerId ? await tx.organizationMembership.findFirst({
        where: { ...handoffMembers(orgId), userId: nextOwnerId },
        select: { user: { select: { name: true, email: true } } },
      }) : null;
      if (owner && !recipient) throw new StaleContact();

      const project = lead.buyerProject;
      if (project && project.orgId !== orgId) throw new StaleContact();
      if ((project?.updatedAt.toISOString() ?? "") !== projectVersion) throw new StaleContact();
      const activeProject = project && !project.journeyCompletedAt ? project : null;
      const currentStep = currentStaffStep(activeProject, lead.leadNotes[0]);
      let nextStep = currentStep;
      if (owner) nextStep = instruction;
      if (clearingStep) nextStep = null;
      const now = new Date();
      const updated = await tx.lead.updateMany({
        where: { orgId, id: leadId, deletedAt: null, updatedAt: expected },
        data: {
          firstContactedAt: lead.firstContactedAt ?? now, lastContactedAt: now,
          ...(owner && { assignedToUserId: owner }),
        },
      });
      if (!updated.count) throw new StaleContact();
      if (activeProject && nextStep !== activeProject.internalNextStep) {
        const changed = await tx.buyerProject.updateMany({
          where: { orgId, id: activeProject.id, leadId, updatedAt: activeProject.updatedAt, journeyCompletedAt: null },
          data: { internalNextStep: nextStep },
        });
        if (!changed.count) throw new StaleContact();
      }
      await tx.leadNote.create({ data: {
        leadId, orgId, body, createdByUserId: actor.id, createdAt: now, contactMethod: method,
        nextOwnerName: nextStep && recipient ? recipient.user.name || recipient.user.email : null,
        nextInstruction: nextStep || null,
      } });
    });
  } catch (error) {
    if (error instanceof StaleContact) redirect(back("error=contact-changed"));
    throw error;
  }

  revalidatePath(path);
  revalidatePath("/app/jobs");
  revalidatePath("/app/builder");
  revalidatePath("/app/builder/workboard");
  redirect(back("saved=contact"));
}
