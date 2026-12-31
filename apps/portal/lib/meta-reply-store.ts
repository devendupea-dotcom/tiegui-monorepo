import { createHash } from "node:crypto";
import { isManager, lockAccount, type Actor, type Tx } from "./meta-inbox-access";
import { validMetaReply, type MetaReplyInput } from "./meta-reply-input";
import { replyEligibility } from "./meta-reply-policy";
import { sendMetaText, type MetaReplyTarget } from "./meta-reply-provider";
import { prisma } from "./prisma";

type Outcome =
  | "simulated"
  | "accepted"
  | "failed"
  | "uncertain"
  | "stale"
  | "disabled"
  | "paused"
  | "limited"
  | "forbidden"
  | "expired"
  | "invalid"
  | "unavailable";
type Attempt = MetaReplyTarget & {
  accountKey: string;
  threadId: string;
  participantId: string;
  linkedAt: Date;
  receiptId: string;
};
type Context = Omit<Attempt, "receiptId">;
function priorStatus(status: string): Outcome {
  if (status === "ACCEPTED") return "accepted";
  if (status === "SIMULATED") return "simulated";
  if (status === "FAILED") return "failed";
  return "uncertain";
}

// Serialize with incoming webhooks and account actions. Fetch the conversation
// again after acquiring the lock. No client-supplied destination is accepted.
async function check(
  tx: Tx,
  actor: Actor,
  input: MetaReplyInput,
  fingerprint: string,
  existing?: Attempt,
): Promise<Outcome | Context> {
  const { orgId, id: actorId } = actor;
  const { threadId, clientKey, mode, version } = input;
  const route = await tx.metaInboxThread.findFirst({
    where: { orgId, id: threadId },
    select: { account: { select: { channel: true, accountId: true } } },
  });
  if (!route) return "forbidden";
  const { channel, accountId } = route.account;
  if (channel !== "FACEBOOK" && channel !== "INSTAGRAM") return "disabled";
  const account = await lockAccount(tx, channel, accountId);
  if (!account || account.orgId !== orgId || !account.active) return "disabled";
  if (!(await isManager(tx, actor))) return "forbidden";
  const accountKey = account.id;
  const thread = await tx.metaInboxThread.findFirst({
    where: { orgId, id: threadId, accountKey },
    select: {
      id: true,
      version: true,
      participantId: true,
      accountKey: true,
      replyStoppedAt: true,
      replyResumedAt: true,
    },
  });
  if (!thread) return "forbidden";
  const { participantId } = thread;
  const prior = await tx.metaInboxReply.findUnique({
    where: { orgId_actorId_clientKey: { orgId, actorId, clientKey } },
  });
  if (prior && (prior.threadId !== threadId || prior.fingerprint !== fingerprint)) return "stale";
  if (!existing && prior) return priorStatus(prior.status);
  if (
    existing &&
    (!prior ||
      existing.receiptId !== prior.id ||
      prior.status !== "UNCERTAIN" ||
      existing.participantId !== participantId ||
      existing.accountKey !== accountKey ||
      +existing.linkedAt !== +account.linkedAt)
  )
    return "uncertain";
  if (thread.version !== version) return "stale";
  const business = await tx.organization.findUniqueOrThrow({
    where: { id: orgId },
    select: { id: true, name: true, legalName: true },
  });
  const eligibility = await replyEligibility(tx, business, { ...thread, account }, existing?.receiptId);
  if (eligibility.mode !== "practice" && eligibility.mode !== "live") return eligibility.mode;
  if (mode !== eligibility.mode) return "disabled";
  if (Buffer.byteLength(input.body) > eligibility.maxBytes) return "invalid";
  if (
    !existing &&
    (await tx.metaInboxReply.count({
      where: { accountKey, createdAt: { gte: new Date(Date.now() - 60000) } },
    })) >= 30
  )
    return "limited";
  return { orgId, accountKey, threadId, channel, accountId, participantId, linkedAt: account.linkedAt };
}

async function recordEcho(
  tx: Tx,
  attempt: Attempt,
  input: MetaReplyInput,
  providerId: string,
  status: "ACCEPTED" | "SIMULATED",
): Promise<Outcome> {
  const { orgId, accountKey, threadId, receiptId } = attempt;
  const scope = { orgId, accountKey, threadId };
  const prior = await tx.metaInboxMessage.findUnique({
    where: { accountKey_providerId: { accountKey, providerId } },
    select: { threadId: true, echo: true },
  });
  // The signed echo (or even its deletion) may have arrived before the
  // response. Never resurrect deleted content or match by text alone.
  if (prior && (prior.threadId !== threadId || !prior.echo)) return "uncertain";
  const thread = await tx.metaInboxThread.findUniqueOrThrow({
    where: { id: threadId, orgId, accountKey },
    select: { version: true, lastAt: true },
  });
  if (!prior) {
    const occurredAt = new Date();
    const markRead = thread.version === input.version;
    await tx.metaInboxThread.update({
      where: { id: threadId, orgId, accountKey },
      data: {
        version: { increment: 1 },
        lastAt: occurredAt > thread.lastAt ? occurredAt : thread.lastAt,
        ...(markRead && { unread: 0 }),
        messages: { create: { providerId, occurredAt, kind: "TEXT", body: input.body.trim(), echo: true } },
      },
    });
    if (markRead)
      await tx.metaInboxMessage.updateMany({ where: { ...scope, unread: true }, data: { unread: false } });
  }
  await tx.metaInboxReply.update({
    where: { id: receiptId, ...scope, status: "UNCERTAIN" },
    data: { status, providerId },
  });
  return priorStatus(status);
}

export async function submitMetaReply(actor: Actor, input: MetaReplyInput): Promise<Outcome> {
  if (!validMetaReply(input)) return "invalid";
  if (actor.orgId !== input.orgId || actor.id !== input.actorId) return "forbidden";
  const { orgId, id: actorId } = actor;
  const { threadId, clientKey, mode, body, version } = input;
  const fingerprint = createHash("sha256")
    .update(JSON.stringify([clientKey, threadId, version, mode, body]))
    .digest("hex");

  // Commit the reservation before any outbound I/O. A timeout, crash or
  // lost acknowledgement leaves the conversation blocked, including on reload.
  const attempt = await prisma.$transaction(async (tx): Promise<Attempt | Outcome> => {
    const context = await check(tx, actor, input, fingerprint);
    if (typeof context === "string") return context;
    const receipt = await tx.metaInboxReply.create({
      data: {
        orgId,
        actorId,
        accountKey: context.accountKey,
        threadId,
        clientKey,
        fingerprint,
        status: "UNCERTAIN",
      },
      select: { id: true },
    });
    const reserved = { ...context, receiptId: receipt.id };
    if (mode === "practice") return recordEcho(tx, reserved, input, "practice:" + receipt.id, "SIMULATED");
    return reserved;
  });
  if (typeof attempt === "string") return attempt;

  try {
    const verified = await prisma.$transaction((tx) => check(tx, actor, input, fingerprint, attempt));
    if (typeof verified === "string" && verified === "uncertain") return "uncertain";
    const result =
      typeof verified === "string"
        ? { status: "disabled" as const }
        : await sendMetaText({
            orgId,
            channel: verified.channel,
            accountId: verified.accountId,
            participantId: verified.participantId,
            body: body.trim(),
          });
    if (result.status === "uncertain") return "uncertain";
    if (result.status !== "accepted") {
      await prisma.metaInboxReply.update({
        where: { id: attempt.receiptId, orgId, threadId, status: "UNCERTAIN" },
        data: { status: "FAILED" },
      });
      return typeof verified === "string" ? verified : result.status;
    }
    return await prisma.$transaction(async (tx) => {
      await lockAccount(tx, attempt.channel, attempt.accountId);
      return recordEcho(tx, attempt, input, result.providerId, "ACCEPTED");
    });
  } catch {
    return "uncertain";
  }
}
