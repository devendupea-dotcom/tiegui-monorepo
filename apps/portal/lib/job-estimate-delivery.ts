import "server-only";

import { createHash, createHmac } from "node:crypto";
import { AppApiError } from "@/lib/app-api-permissions";
import { normalizeEnvValue } from "@/lib/env";
import {
  buildEstimateShareEmailDraft,
  deriveShareExpiry,
  ESTIMATE_SHARE_RECIPIENT_EMAIL_MAX,
} from "@/lib/estimate-share";
import { persistEstimateShareLink } from "@/lib/estimate-share-store";
import { getEstimateCustomerFacingIssues } from "@/lib/estimates";
import { isEmailDeliveryConfigured, sendEmail } from "@/lib/mailer";
import { prisma } from "@/lib/prisma";
import { hashToken } from "@/lib/tokens";

const mailTimeoutMs = 10_000;

async function sendEstimateEmail(input: Parameters<typeof sendEmail>[0]) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      sendEmail(input),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error("Estimate email timed out")),
          mailTimeoutMs,
        );
      }),
    ]);
  } catch {
    throw new AppApiError(
      "Email delivery could not be confirmed. Your estimate is still a draft. Try again.",
      502,
    );
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function sendJobEstimate(input: {
  orgId: string;
  jobId: string;
  leadId: string;
  estimateId: string;
  actorId: string;
  baseUrl: string;
  recipientEmail: unknown;
}) {
  const recipientEmail =
    typeof input.recipientEmail === "string" ? input.recipientEmail.trim() : "";
  if (
    recipientEmail.length > ESTIMATE_SHARE_RECIPIENT_EMAIL_MAX ||
    !/^[^\s,;<>@]+@[^\s,;<>@]+\.[^\s,;<>@]+$/.test(recipientEmail)
  ) {
    throw new AppApiError("Enter one valid customer email address.", 400);
  }
  const secret = normalizeEnvValue(process.env.NEXTAUTH_SECRET);
  if (!secret || !isEmailDeliveryConfigured()) {
    throw new AppApiError(
      "Estimate email is unavailable for this workspace right now.",
      503,
    );
  }

  return prisma.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Estimate" WHERE id = ${input.estimateId} AND "orgId" = ${input.orgId} AND "jobId" = ${input.jobId} FOR UPDATE`;
      const estimate = await tx.estimate.findFirst({
        where: {
          id: input.estimateId,
          orgId: input.orgId,
          jobId: input.jobId,
          leadId: input.leadId,
          archivedAt: null,
        },
        include: {
          lead: {
            select: { contactName: true, businessName: true, phoneE164: true },
          },
          org: {
            select: { name: true, phone: true, email: true, website: true },
          },
          _count: { select: { lineItems: true } },
        },
      });
      if (!estimate) {
        throw new AppApiError("Estimate not found on this job.", 404);
      }
      if (estimate.status !== "DRAFT") {
        const emailed = await tx.estimateActivity.findFirst({
          where: {
            estimateId: estimate.id,
            type: "SENT",
            metadata: { path: ["mode"], equals: "job-email" },
          },
          select: { id: true },
        });
        if (emailed)
          return {
            message:
              "This estimate was already emailed. Its latest status is shown on this job.",
          };
        throw new AppApiError(
          "Open the estimate to review its current status before sending again.",
          409,
        );
      }
      const now = new Date();
      if (
        estimate.validUntil &&
        estimate.validUntil.getTime() <= now.getTime()
      ) {
        throw new AppApiError(
          "Update the estimate's valid-through date before sending.",
          400,
        );
      }
      const issues = getEstimateCustomerFacingIssues({
        title: estimate.title,
        customerName: estimate.customerName,
        leadLabel:
          estimate.lead?.contactName ||
          estimate.lead?.businessName ||
          estimate.lead?.phoneE164 ||
          "",
        lineItemCount: estimate._count.lineItems,
        total: Number(estimate.total),
      });
      if (issues.length) throw new AppApiError(issues.join(" "), 400);

      const recipientName =
        (estimate.customerName || estimate.lead?.contactName || "").trim() ||
        null;
      // A retry of the same draft and recipient reuses the link and provider key if the commit was interrupted.
      const token = createHmac("sha256", secret)
        .update(
          JSON.stringify([
            "job-estimate-email",
            input.orgId,
            estimate.id,
            estimate.updatedAt.toISOString(),
            recipientEmail,
          ]),
        )
        .digest("hex");
      const shareUrl = `${input.baseUrl.replace(/\/$/, "")}/estimate/${token}`;
      const email = buildEstimateShareEmailDraft({
        estimate: {
          estimateNumber: estimate.estimateNumber,
          title: estimate.title,
          customerName: estimate.customerName || "",
          siteAddress: estimate.siteAddress || "",
          projectType: estimate.projectType || "",
          total: Number(estimate.total),
          validUntil: estimate.validUntil?.toISOString() ?? null,
        },
        shareUrl,
        recipientName,
        senderName: estimate.org.name,
        senderPhone: estimate.org.phone,
        senderEmail: estimate.org.email,
        senderWebsite: estimate.org.website,
      });
      const share = await persistEstimateShareLink(tx, {
        orgId: input.orgId,
        estimateId: estimate.id,
        actorId: input.actorId,
        tokenHash: hashToken(token),
        recipientName,
        recipientEmail,
        recipientPhoneE164: null,
        expiresAt: deriveShareExpiry({ validUntil: estimate.validUntil, now }),
        now,
      });
      await tx.estimate.update({
        where: { id: estimate.id },
        data: { status: "SENT", sentAt: now },
      });
      await tx.estimateActivity.create({
        data: {
          estimateId: estimate.id,
          actorUserId: input.actorId,
          type: "SENT",
          metadata: {
            mode: "job-email",
            jobId: input.jobId,
            shareLinkId: share.id,
            recipientEmail,
          },
        },
      });
      const deliveryKey = createHash("sha256")
        .update(JSON.stringify([recipientEmail, email.subject, email.body]))
        .digest("hex");
      await sendEstimateEmail({
        to: recipientEmail,
        subject: email.subject,
        text: email.body,
        idempotencyKey: `job-estimate-${deliveryKey}`,
      });
      return { message: `Estimate emailed to ${recipientEmail}.` };
    },
    { maxWait: 3_000, timeout: 15_000 },
  );
}
