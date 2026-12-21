import { Prisma, type SmsConsentCommand } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { lockInboundLeadPhone } from "@/lib/website-intake-dedupe";
import { recordSmsStart, recordSmsStop } from "@/lib/sms-consent";

type Tx = Prisma.TransactionClient;
type Recipient = { orgId: string; phoneE164: string };
const BATCH = 20;

// The message and command are written together. The command has its own phone
// snapshot so editing or deleting the original lead cannot redirect a STOP.
async function applyConsent(tx: Tx, command: SmsConsentCommand) {
  const { id, orgId, phoneE164, keyword, createdAt } = command;
  if (keyword !== "STOP" && keyword !== "START") throw new Error("Invalid consent command");
  const message = await tx.message.findFirst({
    where: { id, orgId, direction: "INBOUND", fromNumberE164: phoneE164, lead: { orgId, phoneE164, deletedAt: null } },
    select: { lead: { select: { id: true, customerId: true } } },
  });
  const lead = message?.lead;
  const input = {
    client: tx, orgId, phoneE164, leadId: lead?.id, customerId: lead?.customerId,
    body: keyword, occurredAt: createdAt,
  };

  if (keyword === "STOP") {
    await recordSmsStop(input);
    if (lead) {
      await tx.lead.updateMany({
        where: { id: lead.id, orgId, phoneE164 },
        data: { status: "DNC", intakeStage: "COMPLETED", nextFollowUpAt: null },
      });
      await tx.leadConversationState.updateMany({
        where: { leadId: lead.id, lead: { orgId, phoneE164, deletedAt: null } },
        data: {
          stage: "CLOSED", stoppedAt: createdAt, pausedUntil: null,
          nextFollowUpAt: null, bookingOptions: Prisma.DbNull, followUpStep: 0,
        },
      });
    }
    // The same phone may be attached to several leads. Do not revive any
    // pre-STOP reminders if the customer later explicitly opts in again.
    await tx.smsDispatchQueue.updateMany({
      where: { orgId, toNumberE164: phoneE164, status: "QUEUED" },
      data: { status: "FAILED", lastError: "Canceled after inbound STOP keyword." },
    });
  } else {
    await recordSmsStart(input);
    if (lead) {
      await tx.leadConversationState.updateMany({
        where: { leadId: lead.id, stoppedAt: { not: null }, lead: { orgId, phoneE164, deletedAt: null } },
        data: { stage: "ASKED_WORK", stoppedAt: null, pausedUntil: null, nextFollowUpAt: null, followUpStep: 0 },
      });
    }
  }
  await tx.smsConsentCommand.delete({ where: { id } });
}

// All workers and inbound writers take the same organization + phone lock.
// A late webhook replay cannot reverse a later preference or confirm twice.
export async function resolveSmsConsent(input: Recipient & { messageId?: string }) {
  const { orgId, phoneE164, messageId } = input;
  return prisma.$transaction(async tx => {
    await lockInboundLeadPhone(tx, orgId, phoneE164);
    const commands = await tx.smsConsentCommand.findMany({
      where: { orgId, phoneE164 }, orderBy: { sequence: "asc" }, take: BATCH + 1,
    });
    const batch = commands.slice(0, BATCH);
    for (const command of batch) await applyConsent(tx, command);
    // Only confirm the last committed decision. Background recovery never
    // sends SMS. An older or concurrent retry must stay silent.
    return {
      processed: batch.length,
      confirmed: Boolean(messageId && commands.length <= BATCH && batch.at(-1)?.id === messageId),
    };
  });
}

// Bounded maintenance. A failure leaves the command and outbound guard intact.
// Partition by phone so one malformed workspace cannot roll back other work.
export async function drainSmsConsentCommands({ orgId }: { orgId?: string } = {}) {
  const phones = await prisma.smsConsentCommand.groupBy({
    by: ["orgId", "phoneE164"],
    where: { orgId },
    _min: { sequence: true },
    orderBy: { _min: { sequence: "asc" } },
    take: BATCH,
  });
  let processed = 0, failed = 0;
  for (const { orgId, phoneE164 } of phones) {
    try {
      processed += (await resolveSmsConsent({ orgId, phoneE164 })).processed;
    } catch {
      failed++;
    }
  }
  return { processed, failed };
}
