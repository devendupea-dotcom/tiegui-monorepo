import { AppApiError } from "@/lib/app-api-permissions";
import { prisma } from "@/lib/prisma";
import { maybeSendAiQuotaAlerts } from "@/lib/usage-alerts";
import { startOfUtcDay, startOfUtcMonth } from "@/lib/usage";

export async function reserveAiQuota(input: {
  orgId: string;
  actorId: string;
  estimatedCostCents: number;
}) {
  const organization = await prisma.organization.findUnique({
    where: { id: input.orgId },
    select: {
      aiMonthlyBudgetCents: true,
      aiHardStop: true,
      aiUserDailyRequestLimit: true,
    },
  });

  if (!organization) {
    throw new AppApiError("Organization not found.", 404);
  }

  const now = new Date();
  const periodStart = startOfUtcMonth(now);
  const dayStart = startOfUtcDay(now);

  const quotaSnapshot = await prisma.$transaction(async (tx) => {
    if (organization.aiUserDailyRequestLimit > 0) {
      await tx.aiUserDayUsage.upsert({
        where: {
          orgId_userId_dayStart: {
            orgId: input.orgId,
            userId: input.actorId,
            dayStart,
          },
        },
        create: {
          orgId: input.orgId,
          userId: input.actorId,
          dayStart,
        },
        update: {},
      });

      const updatedDaily = await tx.aiUserDayUsage.updateMany({
        where: {
          orgId: input.orgId,
          userId: input.actorId,
          dayStart,
          requestsCount: { lt: organization.aiUserDailyRequestLimit },
        },
        data: {
          requestsCount: { increment: 1 },
          estimatedCostCents: { increment: input.estimatedCostCents },
        },
      });

      if (updatedDaily.count === 0) {
        throw new AppApiError(
          "Daily AI request limit reached. Try again tomorrow.",
          429,
        );
      }
    }

    await tx.aiUsage.upsert({
      where: { orgId_periodStart: { orgId: input.orgId, periodStart } },
      create: { orgId: input.orgId, periodStart },
      update: {},
    });

    const monthlyBudget = organization.aiMonthlyBudgetCents || 0;
    const hardStop = organization.aiHardStop ?? true;

    if (monthlyBudget > 0 && hardStop) {
      const updatedMonthly = await tx.aiUsage.updateMany({
        where: {
          orgId: input.orgId,
          periodStart,
          estimatedCostCents: { lte: monthlyBudget - input.estimatedCostCents },
        },
        data: {
          requestsCount: { increment: 1 },
          estimatedCostCents: { increment: input.estimatedCostCents },
        },
      });

      if (!updatedMonthly.count) {
        throw new AppApiError(
          "AI budget limit reached for this month. Contact TieGui to raise the cap.",
          429,
        );
      }
    } else {
      await tx.aiUsage.updateMany({
        where: { orgId: input.orgId, periodStart },
        data: {
          requestsCount: { increment: 1 },
          estimatedCostCents: { increment: input.estimatedCostCents },
        },
      });
    }

    const updated = await tx.aiUsage.findUnique({
      where: { orgId_periodStart: { orgId: input.orgId, periodStart } },
      select: { estimatedCostCents: true },
    });

    return {
      usedCents: updated?.estimatedCostCents ?? 0,
      limitCents: monthlyBudget,
      periodStart,
    };
  });

  if (quotaSnapshot.limitCents > 0) {
    try {
      await maybeSendAiQuotaAlerts({
        orgId: input.orgId,
        periodStart: quotaSnapshot.periodStart,
        usedCents: quotaSnapshot.usedCents,
        limitCents: quotaSnapshot.limitCents,
      });
    } catch (error) {
      console.warn("Failed to send AI quota alert email.", error);
    }
  }
}
