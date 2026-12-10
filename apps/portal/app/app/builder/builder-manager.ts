import "server-only";

import { AppApiError, canManageAnyOrgJobs } from "@/lib/app-api-permissions";
import { prisma } from "@/lib/prisma";
import { requireAppOrgActor } from "../_lib/portal-scope";

export async function requireBuilderManager(nextPath: string, orgId: string) {
  // Resolve current membership and its role for the requested workspace on every
  // page read and action call. A role in another workspace does not grant access.
  const actor = await requireAppOrgActor(nextPath, orgId);
  if (!canManageAnyOrgJobs(actor)) {
    throw new AppApiError(
      "Only workspace owners and admins can manage buyer projects.",
      403,
    );
  }

  const organization = await prisma.organization.findUnique({
    where: { id: actor.orgId },
    select: {
      id: true,
      name: true,
      portalVertical: true,
      website: true,
      phone: true,
      email: true,
    },
  });
  if (!organization || organization.portalVertical !== "HOMEBUILDER") {
    throw new AppApiError("Builder workspace not found.", 404);
  }

  return { actor, organization };
}
