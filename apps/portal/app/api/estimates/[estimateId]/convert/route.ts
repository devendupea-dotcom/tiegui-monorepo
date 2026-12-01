import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  AppApiError,
  assertOrgWriteAccess,
  assertCanMutateLeadJob,
  canManageAnyOrgJobs,
  requireAppApiActor,
} from "@/lib/app-api-permissions";
import { convertEstimate } from "@/lib/estimates-store";
import { parseEstimateJobVisit } from "@/lib/estimate-job-visit";
import { resolveWorkspaceUserIds } from "@/lib/workspace-users";
import { capturePortalError } from "@/lib/telemetry";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{
    estimateId: string;
  }>;
};

type ConvertEstimatePayload = {
  createJob?: unknown;
  createInvoice?: unknown;
  dispatchDate?: unknown;
  visit?: unknown;
  visitJobId?: unknown;
  invoiceJobId?: unknown;
};

async function getScopedEstimateOrThrow(estimateId: string) {
  const estimate = await prisma.estimate.findUnique({
    where: { id: estimateId },
    select: {
      id: true,
      orgId: true,
      leadId: true,
    },
  });

  if (!estimate) {
    throw new AppApiError("Estimate not found.", 404);
  }

  return estimate;
}

function parseBoolean(value: unknown): boolean {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    return value.trim().toLowerCase() === "true";
  }
  return false;
}

export async function POST(req: Request, props: RouteContext) {
  const params = await props.params;
  try {
    const actor = await requireAppApiActor();
    const scoped = await getScopedEstimateOrThrow(params.estimateId);
    assertOrgWriteAccess(actor, scoped.orgId);

    const payload = (await req.json().catch(() => null)) as ConvertEstimatePayload | null;
    const visit = payload?.visit === undefined ? undefined : parseEstimateJobVisit(payload.visit);
    if (visit) {
      if (!scoped.leadId) throw new AppApiError("Attach a lead before scheduling this estimate.", 400);
      const orgAccess = actor.accessibleOrgs.find((access) => access.orgId === scoped.orgId);
      const scopedActor = {
        ...actor,
        calendarAccessRole: orgAccess?.effectiveOrgRole ?? actor.calendarAccessRole,
      };
      await assertCanMutateLeadJob({ actor: scopedActor, orgId: scoped.orgId, leadId: scoped.leadId });
      if (visit.workerId !== actor.id && !canManageAnyOrgJobs(scopedActor)) {
        throw new AppApiError("You can only assign this visit to yourself.", 403);
      }
      const workerIds = await resolveWorkspaceUserIds({
        organizationId: scoped.orgId,
        requestedUserIds: [visit.workerId],
        includeInternal: true,
        excludeReadOnly: true,
      });
      if (!workerIds.includes(visit.workerId)) {
        throw new AppApiError("Choose an active assignee in this workspace.", 400);
      }
    }
    const visitJobId = payload?.visitJobId;
    if (visitJobId !== undefined && (typeof visitJobId !== "string" || !visitJobId.trim() || visitJobId.length > 128 || !visit || parseBoolean(payload?.createInvoice))) {
      throw new AppApiError("Choose a valid job for this visit.", 400);
    }
    const invoiceJobId = payload?.invoiceJobId;
    if (invoiceJobId !== undefined) {
      if (typeof invoiceJobId !== "string" || !invoiceJobId.trim() || invoiceJobId.length > 128 ||
          visit || parseBoolean(payload?.createJob) || !parseBoolean(payload?.createInvoice)) {
        throw new AppApiError("Choose a completed job for the invoice draft.", 400);
      }
      const orgAccess = actor.accessibleOrgs.find(({ orgId }) => orgId === scoped.orgId);
      if (!canManageAnyOrgJobs({ ...actor, calendarAccessRole: orgAccess?.effectiveOrgRole ?? actor.calendarAccessRole })) {
        throw new AppApiError("Only workspace owners or admins can create this invoice draft.", 403);
      }
    }
    const result = await convertEstimate({
      orgId: scoped.orgId,
      estimateId: scoped.id,
      actorId: actor.id,
      createJob: Boolean(visit) || parseBoolean(payload?.createJob),
      visit,
      visitJobId,
      invoiceJobId,
      createInvoice: parseBoolean(payload?.createInvoice),
      dispatchDate: typeof payload?.dispatchDate === "string" ? payload.dispatchDate : undefined,
    });

    return NextResponse.json({
      ok: true,
      ...result,
    });
  } catch (error) {
    if (error instanceof AppApiError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    }

    await capturePortalError(error, {
      route: "POST /api/estimates/[estimateId]/convert",
      estimateId: params.estimateId,
    });
    return NextResponse.json({ ok: false, error: "Could not finish converting this estimate. Please try again." }, { status: 500 });
  }
}
