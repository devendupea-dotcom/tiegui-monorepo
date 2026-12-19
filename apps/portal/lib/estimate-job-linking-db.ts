// Database diagnostics are imported by the administrative CLI only. UI and
// invoice math must be able to import the pure linkage helpers in a browser.
import { prisma } from "@/lib/prisma";
import {
  analyzeEstimateJobLinkIntegrity,
  buildEstimateAttachmentData,
  estimateJobLinkIntegrityJobSelect,
  type EstimateJobLinkIntegrityDiagnostics,
  type EstimateJobLinkIntegrityIssue,
  type EstimateJobLinkIntegrityIssueKind,
  type EstimateJobLinkRepairResult,
  type EstimateJobLinkRole,
} from "@/lib/estimate-job-linking";

export async function getEstimateJobLinkIntegrityDiagnostics(input?: {
  orgId?: string | null;
  limit?: number;
  sampleLimit?: number;
}): Promise<EstimateJobLinkIntegrityDiagnostics> {
  const limit = Math.max(1, Math.min(5000, input?.limit ?? 500));
  const sampleLimit = Math.max(1, Math.min(100, input?.sampleLimit ?? 25));

  const jobs = await prisma.job.findMany({
    where: {
      ...(input?.orgId ? { orgId: input.orgId } : {}),
      OR: [
        { sourceEstimateId: { not: null } },
        { linkedEstimateId: { not: null } },
      ],
    },
    orderBy: [{ updatedAt: "desc" }],
    take: limit,
    select: estimateJobLinkIntegrityJobSelect,
  });

  const counts = new Map<EstimateJobLinkIntegrityIssueKind, number>();
  const samples: EstimateJobLinkIntegrityIssue[] = [];
  let repairableJobs = 0;

  for (const job of jobs) {
    const analysis = analyzeEstimateJobLinkIntegrity(job);
    if (analysis.repairCandidates.length > 0) {
      repairableJobs += 1;
    }

    for (const issue of analysis.issues) {
      counts.set(issue.kind, (counts.get(issue.kind) || 0) + 1);
      if (samples.length < sampleLimit) {
        samples.push(issue);
      }
    }
  }

  return {
    scannedJobs: jobs.length,
    repairableJobs,
    countsByKind: [...counts.entries()].map(([kind, count]) => ({ kind, count })),
    samples,
  };
}

export async function repairConservativeEstimateJobLinks(input?: {
  orgId?: string | null;
  limit?: number;
  sampleLimit?: number;
  apply?: boolean;
}): Promise<EstimateJobLinkRepairResult> {
  const limit = Math.max(1, Math.min(5000, input?.limit ?? 500));
  const sampleLimit = Math.max(1, Math.min(100, input?.sampleLimit ?? 25));
  const apply = input?.apply === true;

  const jobs = await prisma.job.findMany({
    where: {
      ...(input?.orgId ? { orgId: input.orgId } : {}),
      OR: [
        { sourceEstimateId: { not: null } },
        { linkedEstimateId: { not: null } },
      ],
    },
    orderBy: [{ updatedAt: "desc" }],
    take: limit,
    select: estimateJobLinkIntegrityJobSelect,
  });

  let repairableJobs = 0;
  let repairedLinks = 0;
  const samples: Array<{
    jobId: string;
    estimateId: string;
    estimateRole: EstimateJobLinkRole;
  }> = [];

  for (const job of jobs) {
    const analysis = analyzeEstimateJobLinkIntegrity(job);
    if (analysis.repairCandidates.length === 0) {
      continue;
    }

    repairableJobs += 1;

    for (const candidate of analysis.repairCandidates) {
      if (samples.length < sampleLimit) {
        samples.push({
          jobId: job.id,
          estimateId: candidate.estimateId,
          estimateRole: candidate.estimateRole,
        });
      }

      if (!apply) {
        continue;
      }

      const updated = await prisma.estimate.updateMany({
        where: {
          id: candidate.estimateId,
          orgId: job.orgId,
          jobId: null,
        },
        data: buildEstimateAttachmentData(job.id),
      });
      repairedLinks += updated.count;
    }
  }

  return {
    scannedJobs: jobs.length,
    repairableJobs,
    repairedLinks,
    samples,
  };
}
