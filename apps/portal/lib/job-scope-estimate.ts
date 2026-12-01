import "server-only";

import type { Prisma } from "@prisma/client";
import { AppApiError } from "@/lib/app-api-permissions";
import {
  ESTIMATE_CUSTOMER_NAME_MAX,
  ESTIMATE_PROJECT_TYPE_MAX,
  ESTIMATE_SITE_ADDRESS_MAX,
  ESTIMATE_TITLE_MAX,
} from "@/lib/estimates";
import {
  recomputeLeadEstimateStats,
  reserveNextEstimateNumber,
} from "@/lib/estimates-store";
import { buildJobScopeEstimateItems } from "@/lib/job-scope-estimate-items";
import {
  getSavedJobScopeDraft,
  lockJobScopeRecord,
} from "@/lib/job-scope-store";
import { prisma } from "@/lib/prisma";

type ScopeEstimateRef = { orgId: string; jobId: string; scopeDraftId: string };

export function jobScopeEstimateHref(input: {
  estimateId: string;
  orgId: string;
}) {
  const query = new URLSearchParams({
    orgId: input.orgId,
    focus: "line-items",
  });
  return `/app/estimates/${encodeURIComponent(input.estimateId)}?${query}`;
}

export async function findJobScopeEstimate(
  input: Omit<ScopeEstimateRef, "scopeDraftId"> & { scopeDraftId?: string },
  db: Prisma.TransactionClient = prisma,
) {
  return db.estimate.findFirst({
    where: {
      orgId: input.orgId,
      jobId: input.jobId,
      ...(input.scopeDraftId ? {} : { archivedAt: null }),
      activities: {
        some: {
          type: "CREATED",
          AND: [
            { metadata: { path: ["source"], equals: "job-scope" } },
            ...(input.scopeDraftId
              ? [
                  {
                    metadata: {
                      path: ["scopeDraftId"],
                      equals: input.scopeDraftId,
                    },
                  },
                ]
              : []),
          ],
        },
      },
    },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      estimateNumber: true,
      title: true,
      status: true,
      archivedAt: true,
      total: true,
      validUntil: true,
      shareExpiresAt: true,
      shareLinks: {
        select: { revokedAt: true, approvedAt: true, recipientEmail: true },
        orderBy: { createdAt: "desc" },
        take: 1,
      },
      approvedAt: true,
      customerDecisionAt: true,
      customerDecisionName: true,
      customerDecisionNote: true,
      customerName: true,
      lead: {
        select: { contactName: true, businessName: true, phoneE164: true },
      },
      _count: { select: { lineItems: true } },
    },
  });
}

export async function createJobScopeEstimate(
  input: ScopeEstimateRef & { leadId: string; actorId: string },
) {
  return prisma.$transaction(async (tx) => {
    await lockJobScopeRecord(tx, input);
    const job = await tx.job.findUniqueOrThrow({
      where: { id: input.jobId },
      select: {
        leadId: true,
        customerName: true,
        address: true,
        serviceType: true,
        projectType: true,
        lead: { select: { orgId: true } },
      },
    });
    if (job.leadId !== input.leadId || job.lead?.orgId !== input.orgId) {
      throw new AppApiError(
        "The job's lead changed. Reload the job before creating an estimate.",
        409,
      );
    }
    const existing = await findJobScopeEstimate(input, tx);
    if (existing) return existing;

    const draft = await getSavedJobScopeDraft(input, tx);
    if (!draft || draft.id !== input.scopeDraftId) {
      throw new AppApiError(
        "This job has a different saved scope. Reload and review it before creating an estimate.",
        409,
      );
    }
    const projectType = (
      job.projectType.trim() || job.serviceType.trim()
    ).slice(0, ESTIMATE_PROJECT_TYPE_MAX);
    const measurementNotes = draft.missingMeasurements.length
      ? `Measurements to confirm\n${draft.missingMeasurements.map((item) => `• ${item}`).join("\n")}\n\n`
      : "";
    const estimate = await tx.estimate.create({
      data: {
        orgId: input.orgId,
        jobId: input.jobId,
        leadId: input.leadId,
        createdByUserId: input.actorId,
        status: "DRAFT",
        estimateNumber: await reserveNextEstimateNumber(tx, input.orgId),
        title: (projectType || `Estimate for ${job.customerName}`).slice(
          0,
          ESTIMATE_TITLE_MAX,
        ),
        customerName:
          job.customerName.trim().slice(0, ESTIMATE_CUSTOMER_NAME_MAX) || null,
        siteAddress:
          job.address.trim().slice(0, ESTIMATE_SITE_ADDRESS_MAX) || null,
        projectType: projectType || null,
        description: draft.scope,
        notes: `${measurementNotes}Suggested next step\n${draft.nextStep}`,
        lineItems: { create: buildJobScopeEstimateItems(draft.scope) },
        activities: {
          create: {
            type: "CREATED",
            actorUserId: input.actorId,
            metadata: { source: "job-scope", scopeDraftId: draft.id },
          },
        },
      },
      select: { id: true },
    });
    await recomputeLeadEstimateStats(tx, input.leadId);
    return estimate;
  });
}
