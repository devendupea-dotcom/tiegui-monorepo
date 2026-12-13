"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { AppApiError } from "@/lib/app-api-permissions";
import {
  createContractProjectFromBuyerProject,
  updateContractProject,
} from "@/lib/contract-projects";
import { prisma } from "@/lib/prisma";
import { withOrgQuery, type AppScopeActor } from "../_lib/portal-scope";
import { requireBuilderManager } from "./builder-manager";

function projectPath(projectId: string) {
  return `/app/builder/projects/${encodeURIComponent(projectId)}`;
}

function returnToProject(
  formData: FormData,
  projectId: string,
  actor: AppScopeActor,
  feedback: string,
) {
  const path = projectPath(projectId);
  // A submitted return URL can only select this project's own detail page.
  if (formData.get("returnTo") === path) {
    redirect(withOrgQuery(`${path}?${feedback}`, actor.orgId, actor.internalUser));
  }
}

function refreshProject(projectId: string) {
  revalidatePath("/app/builder");
  revalidatePath("/app/builder/workboard");
  revalidatePath(projectPath(projectId));
}

export async function startContractProject(formData: FormData) {
  const orgId = String(formData.get("orgId") || "").trim();
  const buyerProjectId = String(formData.get("buyerProjectId") || "").trim();
  const { actor } = await requireBuilderManager("/app/builder", orgId);
  const project = await prisma.buyerProject.findFirst({
    where: { id: buyerProjectId, orgId: actor.orgId },
    select: { id: true, contractProject: { select: { orgId: true } } },
  });
  if (!project || (project.contractProject && project.contractProject.orgId !== actor.orgId)) {
    throw new AppApiError("Buyer project not found.", 404);
  }

  try {
    await createContractProjectFromBuyerProject({
      orgId: actor.orgId,
      buyerProjectId: project.id,
      actorId: actor.id,
    });
  } catch (error) {
    if (error instanceof AppApiError) {
      returnToProject(formData, project.id, actor, "error=contract-start");
    }
    throw error;
  }
  refreshProject(project.id);
  returnToProject(formData, project.id, actor, "saved=contract-started");
}

export async function saveContractProject(formData: FormData) {
  const orgId = String(formData.get("orgId") || "").trim();
  const contractProjectId = String(formData.get("contractProjectId") || "").trim();
  const { actor } = await requireBuilderManager("/app/builder", orgId);
  const contract = await prisma.contractProject.findFirst({
    where: { id: contractProjectId, orgId: actor.orgId },
    select: {
      id: true,
      buyerProjectId: true,
      buyerProject: { select: { orgId: true } },
    },
  });
  if (!contract || contract.buyerProject.orgId !== actor.orgId) {
    throw new AppApiError("Contract project not found.", 404);
  }

  try {
    await updateContractProject({
      orgId: actor.orgId,
      contractProjectId: contract.id,
      contractStatus: String(formData.get("contractStatus") || ""),
      changeOrderStatus: String(formData.get("changeOrderStatus") || ""),
      paymentStatus: String(formData.get("paymentStatus") || ""),
      contractDocumentUrl: String(formData.get("contractDocumentUrl") || ""),
      contractDocumentLabel: String(formData.get("contractDocumentLabel") || ""),
      depositDueDollars: String(formData.get("depositDueDollars") || ""),
    });
  } catch (error) {
    if (error instanceof AppApiError) {
      returnToProject(formData, contract.buyerProjectId, actor, "error=contract-save");
    }
    throw error;
  }
  refreshProject(contract.buyerProjectId);
  returnToProject(formData, contract.buyerProjectId, actor, "saved=contract");
}

export async function saveBuyerProjectCustomerUpdate(formData: FormData) {
  const orgId = String(formData.get("orgId") || "").trim();
  const buyerProjectId = String(formData.get("buyerProjectId") || "").trim();
  const { actor } = await requireBuilderManager("/app/builder", orgId);
  const buyerNextStep = String(formData.get("buyerNextStep") || "").trim();
  const publicNotes = String(formData.get("publicNotes") || "").trim();

  try {
    if (buyerNextStep.length > 700 || publicNotes.length > 1200) {
      throw new AppApiError("The customer update is too long.", 400);
    }
    const updated = await prisma.buyerProject.updateMany({
      where: { id: buyerProjectId, orgId: actor.orgId },
      data: {
        buyerNextStep: buyerNextStep || null,
        publicNotes: publicNotes || null,
      },
    });
    if (updated.count === 0) {
      throw new AppApiError("Buyer project not found.", 404);
    }
  } catch (error) {
    if (error instanceof AppApiError) {
      returnToProject(formData, buyerProjectId, actor, "error=customer-update");
    }
    throw error;
  }
  refreshProject(buyerProjectId);
  returnToProject(formData, buyerProjectId, actor, "saved=customer-update");
}
