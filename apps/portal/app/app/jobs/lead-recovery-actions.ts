"use server";

import { revalidatePath } from "next/cache";
import { notFound, redirect } from "next/navigation";
import { canManageAnyOrgJobs } from "@/lib/app-api-permissions";
import { deleteLead, restoreLead } from "@/lib/lead-recovery";
import { requireAppOrgActor } from "../_lib/portal-scope";

async function getLeadManager(path: string, orgId: string) {
  if (!orgId) notFound();
  const actor = await requireAppOrgActor(path, orgId);
  if (!canManageAnyOrgJobs(actor)) notFound();
  return actor;
}

export async function deleteLeadAction(orgId: string, leadId: string) {
  const actor = await getLeadManager("/app/jobs", orgId);
  const deleted = await deleteLead(actor.orgId, leadId);
  revalidatePath("/app", "layout");
  const params = new URLSearchParams({ orgId: actor.orgId, saved: deleted ? "lead-deleted" : "lead-unavailable" });
  redirect(`/app/jobs?${params}`);
}

export async function restoreLeadAction(orgId: string, leadId: string, deletionTimestamp: string) {
  const actor = await getLeadManager("/app/jobs/deleted", orgId);
  const deletedAt = new Date(deletionTimestamp);
  const restored = Number.isFinite(deletedAt.getTime()) && await restoreLead(actor.orgId, leadId, deletedAt);
  revalidatePath("/app", "layout");
  const params = new URLSearchParams({ orgId: actor.orgId, result: restored ? "restored" : "unavailable" });
  redirect(`/app/jobs/deleted?${params}`);
}
