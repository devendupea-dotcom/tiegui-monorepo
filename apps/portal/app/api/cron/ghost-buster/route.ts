import { normalizeE164 } from "@/lib/phone";
import { NextResponse } from "next/server";
import type { LeadStatus } from "@prisma/client";
import { ensureTimeZone, getLocalMinutesInDay } from "@/lib/calendar/dates";
import { isValidCronSecret } from "@/lib/cron-auth";
import { normalizeEnvValue } from "@/lib/env";
import { containsLegacyTemplatePollution } from "@/lib/inbox-message-display";
import { resolveMessageLocale } from "@/lib/message-language";
import { maybeSendOwnerLeadReviewNotification } from "@/lib/org-owner-notifications";
import { prisma } from "@/lib/prisma";
import { sendOutboundSms } from "@/lib/sms";
import { ensureAutomatedSmsCompliance } from "@/lib/sms-compliance";
import { getGhostBusterSkipReason } from "@/lib/sms-automation-guards";
import { getSmsSendBlockState } from "@/lib/sms-consent";

export const dynamic = "force-dynamic";

const DEFAULT_NUDGE_TEMPLATE =
  "Hey {{name}}, just checking in. We can still help with your project whenever you're ready. Reply here and we can lock in next steps.";

const STALE_WINDOW_MS = 48 * 60 * 60 * 1000;
const CONTACTED_BUCKET_STATUSES: LeadStatus[] = ["NEW", "CALLED_NO_ANSWER", "VOICEMAIL", "INTERESTED", "FOLLOW_UP"];

function isCronAuthorized(req: Request): boolean {
  const expected = normalizeEnvValue(process.env.CRON_SECRET);
  if (!expected) {
    return false;
  }
  return isValidCronSecret(req, expected);
}

function clampNudges(value: number | null | undefined): number {
  const normalized = Number(value ?? 2);
  if (!Number.isFinite(normalized)) return 2;
  return Math.min(10, Math.max(1, Math.floor(normalized)));
}

function minuteOfDayInTimeZone(value: Date, timeZone: string): number {
  return getLocalMinutesInDay(value, ensureTimeZone(timeZone));
}

function isInsideQuietHours(input: {
  nowUtc: Date;
  startMinute: number;
  endMinute: number;
  timeZone: string;
}): boolean {
  const localMinute = minuteOfDayInTimeZone(input.nowUtc, input.timeZone);
  const start = Math.min(1439, Math.max(0, Math.floor(input.startMinute)));
  const end = Math.min(1439, Math.max(0, Math.floor(input.endMinute)));

  if (start === end) return false;
  if (start < end) {
    return localMinute >= start && localMinute < end;
  }
  return localMinute >= start || localMinute < end;
}

function buildNudgeMessage(template: string | null | undefined, leadName: string | null): string {
  const candidate = (template || "").trim();
  const base = candidate && !containsLegacyTemplatePollution(candidate) ? candidate : DEFAULT_NUDGE_TEMPLATE;
  const safeName = (leadName || "").trim() || "there";
  return base
    .replaceAll("{{name}}", safeName)
    .replaceAll("{name}", safeName);
}

async function handleGhostBusterCron(req: Request) {
  if (!isCronAuthorized(req)) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const startedAt = new Date();
  const cronLog = await prisma.internalCronRunLog.create({
    data: {
      route: "/api/cron/ghost-buster",
      status: "OK",
      startedAt,
      metricsJson: {
        staleWindowHours: 48,
      },
    },
    select: { id: true },
  });

  const staleBefore = new Date(Date.now() - STALE_WINDOW_MS);

  let totalProcessed = 0;
  let totalSent = 0;
  let totalFailures = 0;
  let totalSkippedQuietHours = 0;
  let totalSkippedNoNumber = 0;
  let totalSkippedNeedsHumanReply = 0;

  try {
    const organizations = await prisma.organization.findMany({
      where: {
        ghostBustingEnabled: true,
        messagingLaunchMode: "LIVE_SMS",
        twilioConfig: { is: { status: "ACTIVE" } },
      },
      select: {
        id: true,
        name: true,
        messageLanguage: true,
        smsFromNumberE164: true,
        ghostBustingQuietHoursStart: true,
        ghostBustingQuietHoursEnd: true,
        ghostBustingMaxNudges: true,
        ghostBustingTemplateText: true,
        dashboardConfig: {
          select: {
            calendarTimezone: true,
          },
        },
        twilioConfig: {
          select: {
            phoneNumber: true,
            status: true,
          },
        },
      },
      orderBy: { createdAt: "asc" },
    });

    const orgResults: Array<{
      orgId: string;
      orgName: string;
      sent: number;
      failures: number;
      skippedQuietHours: number;
      skippedNoNumber: number;
      skippedNeedsHumanReply: number;
      candidates: number;
    }> = [];

    for (const org of organizations) {
      const orgTimeZone = org.dashboardConfig?.calendarTimezone || "America/Los_Angeles";
      const maxNudges = clampNudges(org.ghostBustingMaxNudges);

      let sent = 0;
      let failures = 0;
      let skippedQuietHours = 0;
      let skippedNoNumber = 0;
      let skippedNeedsHumanReply = 0;

      const senderNumber = org.twilioConfig?.phoneNumber || org.smsFromNumberE164;

      if (!senderNumber) {
        skippedNoNumber += 1;
        orgResults.push({
          orgId: org.id,
          orgName: org.name,
          sent,
          failures,
          skippedQuietHours,
          skippedNoNumber,
          skippedNeedsHumanReply,
          candidates: 0,
        });
        totalSkippedNoNumber += skippedNoNumber;
        continue;
      }

      if (
        isInsideQuietHours({
          nowUtc: new Date(),
          startMinute: org.ghostBustingQuietHoursStart,
          endMinute: org.ghostBustingQuietHoursEnd,
          timeZone: orgTimeZone,
        })
      ) {
        skippedQuietHours += 1;
        orgResults.push({
          orgId: org.id,
          orgName: org.name,
          sent,
          failures,
          skippedQuietHours,
          skippedNoNumber,
          skippedNeedsHumanReply,
          candidates: 0,
        });
        totalSkippedQuietHours += skippedQuietHours;
        continue;
      }

      const leads = await prisma.lead.findMany({
        where: {
          orgId: org.id,
          phoneE164: { not: null },
          status: { in: CONTACTED_BUCKET_STATUSES },
          lastInboundAt: { not: null, lte: staleBefore },
          lastOutboundAt: { not: null, lte: staleBefore },
          ghostNudgeCount: { lt: maxNudges },
          NOT: {
            messages: {
              some: {
                type: "SYSTEM_NUDGE",
                createdAt: { gte: staleBefore },
              },
            },
          },
          OR: [{ lastGhostNudgeAt: null }, { lastGhostNudgeAt: { lte: staleBefore } }],
        },
        select: {
          id: true,
          orgId: true,
          contactName: true,
          businessName: true,
          phoneE164: true,
          preferredLanguage: true,
          status: true,
          ghostNudgeCount: true,
          lastGhostNudgeAt: true,
          lastInboundAt: true,
          messages: {
            orderBy: { createdAt: "desc" },
            take: 10,
            select: {
              direction: true,
              type: true,
              createdAt: true,
              body: true,
            },
          },
          conversationState: {
            select: {
              id: true,
              stage: true,
              pausedUntil: true,
              stoppedAt: true,
            },
          },
        },
        orderBy: [{ lastInboundAt: "asc" }, { updatedAt: "asc" }],
        take: 200,
      });

      totalProcessed += leads.length;

      for (const lead of leads) {
        const recipient = normalizeE164(lead.phoneE164);
        if (!recipient) {
          skippedNoNumber += 1;
          continue;
        }
        const smsBlock = await getSmsSendBlockState({
          orgId: org.id,
          phoneE164: recipient,
          legacyLeadStatus: lead.status,
        });
        if (smsBlock.blocked) {
          continue;
        }

        const ghostSkipReason = getGhostBusterSkipReason({
          leadStatus: lead.status,
          lastInboundAt: lead.lastInboundAt,
          messages: lead.messages,
          conversationState: lead.conversationState,
          now: new Date(),
        });
        if (ghostSkipReason) {
          skippedNeedsHumanReply += 1;
          if (/automated replies|human reply/i.test(ghostSkipReason)) {
            await maybeSendOwnerLeadReviewNotification({
              orgId: org.id,
              leadId: lead.id,
              conversationStateId: lead.conversationState?.id || null,
              reason: "Customer waiting on reply",
            });
          }
          continue;
        }

        const nudgeBody = ensureAutomatedSmsCompliance({
          body: buildNudgeMessage(
            org.ghostBustingTemplateText,
            lead.contactName || lead.businessName || null,
          ),
          locale: resolveMessageLocale({
            organizationLanguage: org.messageLanguage,
            leadPreferredLanguage: lead.preferredLanguage,
          }),
          messageType: "SYSTEM_NUDGE",
        });
        const now = new Date();
        const providerResult = await sendOutboundSms({
          orgId: org.id,
          fromNumberE164: senderNumber,
          toNumberE164: recipient,
          body: nudgeBody,
          leadId: lead.id,
        });

        if (providerResult.suppressed) {
          continue;
        }

        if (providerResult.status === "FAILED") {
          failures += 1;
          await prisma.internalCronRunLog.create({
            data: {
              route: "/api/cron/ghost-buster",
              orgId: org.id,
              status: "ERROR",
              startedAt: now,
              finishedAt: now,
              processedCount: 1,
              successCount: 0,
              failureCount: 1,
              errorMessage: providerResult.notice || "Ghost buster nudge failed to send.",
              metricsJson: {
                leadId: lead.id,
                toNumberE164: recipient,
              },
            },
          });
          continue;
        }

        await prisma.$transaction([
          prisma.message.create({
            data: {
              orgId: lead.orgId,
              leadId: lead.id,
              direction: "OUTBOUND",
              type: "SYSTEM_NUDGE",
              fromNumberE164: providerResult.resolvedFromNumberE164 || senderNumber,
              toNumberE164: recipient,
              body: nudgeBody,
              provider: "TWILIO",
              providerMessageSid: providerResult.providerMessageSid,
              status: providerResult.status,
            },
          }),
          prisma.lead.update({
            where: { id: lead.id },
            data: {
              lastContactedAt: now,
              lastOutboundAt: now,
              ghostNudgeCount: {
                increment: 1,
              },
              lastGhostNudgeAt: now,
            },
          }),
        ]);

        sent += 1;
      }

      totalSent += sent;
      totalFailures += failures;
      totalSkippedQuietHours += skippedQuietHours;
      totalSkippedNoNumber += skippedNoNumber;
      totalSkippedNeedsHumanReply += skippedNeedsHumanReply;

      orgResults.push({
        orgId: org.id,
        orgName: org.name,
        sent,
        failures,
        skippedQuietHours,
        skippedNoNumber,
        skippedNeedsHumanReply,
        candidates: leads.length,
      });
    }

    await prisma.internalCronRunLog.update({
      where: { id: cronLog.id },
      data: {
        status: totalFailures > 0 ? "ERROR" : "OK",
        finishedAt: new Date(),
        processedCount: totalProcessed,
        successCount: totalSent,
        failureCount: totalFailures,
        metricsJson: {
          processed: totalProcessed,
          sent: totalSent,
          failures: totalFailures,
          skippedQuietHours: totalSkippedQuietHours,
          skippedNoNumber: totalSkippedNoNumber,
          skippedNeedsHumanReply: totalSkippedNeedsHumanReply,
          orgCount: organizations.length,
          orgResults,
        },
      },
    });

    return NextResponse.json({
      ok: true,
      processed: totalProcessed,
      sent: totalSent,
      failures: totalFailures,
      skippedQuietHours: totalSkippedQuietHours,
      skippedNoNumber: totalSkippedNoNumber,
      skippedNeedsHumanReply: totalSkippedNeedsHumanReply,
      orgCount: organizations.length,
      orgResults,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Ghost buster failed.";
    await prisma.internalCronRunLog.update({
      where: { id: cronLog.id },
      data: {
        status: "ERROR",
        finishedAt: new Date(),
        processedCount: totalProcessed,
        successCount: totalSent,
        failureCount: totalFailures + 1,
        errorMessage: message,
        metricsJson: {
          processed: totalProcessed,
          sent: totalSent,
          failures: totalFailures,
          skippedQuietHours: totalSkippedQuietHours,
          skippedNoNumber: totalSkippedNoNumber,
          skippedNeedsHumanReply: totalSkippedNeedsHumanReply,
        },
      },
    });
    return NextResponse.json({ ok: false, error: "Scheduled job failed." }, { status: 500 });
  }
}

export async function GET(req: Request) {
  return handleGhostBusterCron(req);
}

export async function POST(req: Request) {
  return handleGhostBusterCron(req);
}
