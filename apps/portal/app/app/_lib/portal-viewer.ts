import type { CalendarAccessRole } from "@prisma/client";
import { canManageAnyOrgJobs } from "@/lib/app-api-permissions";
import { requireAppOrgActor, type AppScope } from "./portal-scope";

export type AppPageViewer = {
  id: string;
  orgId: string;
  internalUser: boolean;
  calendarAccessRole: CalendarAccessRole;
  accessibleOrgCount: number;
};

export function isWorkerScopedPageViewer(viewer: AppPageViewer): boolean {
  return !viewer.internalUser && viewer.calendarAccessRole === "WORKER";
}

export function canShowQuickAdd(viewer: AppPageViewer, scope: Pick<AppScope, "allowWorkerLeadCreate">): boolean {
  return canManageAnyOrgJobs(viewer) || (isWorkerScopedPageViewer(viewer) && scope.allowWorkerLeadCreate);
}

export async function requireAppPageViewer(input: {
  nextPath: string;
  orgId: string;
}): Promise<AppPageViewer> {
  const actor = await requireAppOrgActor(input.nextPath, input.orgId);

  return {
    id: actor.id,
    orgId: actor.orgId,
    internalUser: actor.internalUser,
    calendarAccessRole: actor.calendarAccessRole,
    accessibleOrgCount: actor.accessibleOrgs.length,
  };
}
