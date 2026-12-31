import type { Prisma } from "@prisma/client";
import { metaWebhookReady, type MetaInbound } from "./meta-inbox-webhook";
import { prisma } from "./prisma";
import { metaConversationGuide } from "./meta-conversation-guide";
import { isManager, lockAccount, type Actor, type Tx, type Channel } from "./meta-inbox-access";
import { checkedAccountMode, replyEligibility, replyPreference } from "./meta-reply-policy";

export const metaInboxConfigured = metaWebhookReady;

function isChannel(value: unknown): value is Channel {
  return value === "FACEBOOK" || value === "INSTAGRAM";
}

async function isInternal(tx: Tx, actor: Actor) {
  return (
    !!actor.id &&
    !!actor.orgId &&
    !!(await tx.user.findFirst({
      where: { id: actor.id, role: "INTERNAL" },
      select: { id: true },
    }))
  );
}

export async function listMetaAccounts(actor: Actor) {
  return prisma.$transaction(async (tx) => {
    if (!(await isInternal(tx, actor)) && !(await isManager(tx, actor))) return null;
    const rows = await tx.metaInboxAccount.findMany({
      where: { orgId: actor.orgId },
      orderBy: { linkedAt: "desc" },
      select: {
        id: true,
        channel: true,
        accountId: true,
        label: true,
        active: true,
        linkedAt: true,
        lastReceivedAt: true,
      },
    });
    if (!rows.length) return [];
    const business = await tx.organization.findUniqueOrThrow({
      where: { id: actor.orgId },
      select: { id: true, name: true, legalName: true },
    });
    return Promise.all(
      rows.map(async (row) => ({
        ...row,
        channel: row.channel as Channel,
        replyMode: await checkedAccountMode(tx, business, row),
      })),
    );
  });
}

export async function configureMetaAccount(
  actor: Actor,
  input: {
    action: "link" | "disconnect";
    channel: Channel;
    accountId: string;
    label: string;
    authorized: boolean;
    expectedLinkedAt: string | null;
  },
) {
  const { channel, accountId, action, expectedLinkedAt } = input;
  const label = input.label.trim();
  if (
    input.authorized !== true ||
    !isChannel(channel) ||
    !/^[1-9][0-9]{0,31}$/.test(accountId) ||
    (action !== "link" && action !== "disconnect") ||
    (action === "link" && (!metaInboxConfigured() || !label || label.length > 80))
  )
    return false;
  return prisma.$transaction(async (tx) => {
    if (!(await isInternal(tx, actor)) || !(await tx.organization.count({ where: { id: actor.orgId } })))
      return false;
    const old = await lockAccount(tx, channel, accountId);
    const active = action === "link";
    if (
      (old?.linkedAt.toISOString() ?? null) !== expectedLinkedAt ||
      (old && (old.orgId !== actor.orgId || old.active === active)) ||
      (!old && !active)
    )
      return false;
    const account = old
      ? await tx.metaInboxAccount.update({
          where: { id: old.id, orgId: actor.orgId },
          data: active
            ? {
                label,
                active,
                linkedAt: new Date(Math.max(Date.now(), +old.linkedAt + 1)),
                lastReceivedAt: null,
              }
            : { active },
        })
      : await tx.metaInboxAccount.create({
          data: { orgId: actor.orgId, channel, accountId, label },
        });
    await tx.metaInboxAccountAction.create({
      data: {
        orgId: actor.orgId,
        accountKey: account.id,
        actorId: actor.id,
        action: active ? "LINK" : "DISCONNECT",
      },
    });
    return true;
  });
}

// Call only after raw webhook signature validation. Organization identity always
// comes from the approved account mapping, never the request or sender profile.
export async function ingestMetaMessages(messages: MetaInbound[]) {
  const counts = { saved: 0, duplicates: 0, ignored: 0 };
  if (!metaInboxConfigured()) return { ...counts, ignored: messages.length };
  const batches = new Map<string, MetaInbound[]>();
  for (const msg of messages) {
    const key = msg.channel + ":" + msg.accountId;
    const batch = batches.get(key) || [];
    batch.push(msg);
    batches.set(key, batch);
  }
  for (const batch of batches.values()) {
    const { channel, accountId } = batch[0]!;
    await prisma.$transaction(async (tx) => {
      const account = await lockAccount(tx, channel, accountId);
      if (!account) {
        counts.ignored += batch.length;
        return;
      }
      const orgId = account.orgId,
        accountKey = account.id;
      let changed = false;
      for (const msg of batch) {
        const { participantId, providerId, occurredAt, kind, echo } = msg;
        const deleted = kind === "DELETED";
        // A delayed deletion may redact an existing record even while disconnected.
        if (!deleted && (!account.active || occurredAt < account.linkedAt)) {
          counts.ignored++;
          continue;
        }
        const prior = await tx.metaInboxMessage.findUnique({
          where: { accountKey_providerId: { accountKey, providerId } },
          select: {
            id: true,
            kind: true,
            threadId: true,
            thread: { select: { participantId: true } },
          },
        });
        if (prior) {
          if (!deleted || prior.kind === "DELETED") {
            counts.duplicates++;
            continue;
          }
          if (prior.thread.participantId !== participantId) {
            counts.ignored++;
            continue;
          }
          await tx.metaInboxThread.update({
            where: { id: prior.threadId, orgId },
            data: { version: { increment: 1 } },
          });
          const before = await tx.metaInboxMessage.findUniqueOrThrow({
            where: { id: prior.id },
            select: { unread: true },
          });
          await tx.metaInboxMessage.update({
            where: { id: prior.id, orgId },
            data: { kind: "DELETED", body: "", unread: false },
          });
          if (before.unread)
            await tx.metaInboxThread.update({
              where: { id: prior.threadId, orgId },
              data: { unread: { decrement: 1 } },
            });
        } else {
          if (!account.active || (!deleted && occurredAt < account.linkedAt)) {
            counts.ignored++;
            continue;
          }
          const thread = await tx.metaInboxThread.findUnique({
            where: { orgId_accountKey_participantId: { orgId, accountKey, participantId } },
            select: { id: true, lastAt: true, replyStoppedAt: true, replyResumedAt: true },
          });
          const preference = replyPreference(msg, thread);
          const unread = !echo && !deleted;
          const record = {
            providerId,
            body: deleted ? "" : msg.body,
            eventTimeVerified: msg.eventTimeVerified,
            kind,
            echo,
            occurredAt,
            unread,
          };
          if (thread) {
            await tx.metaInboxThread.update({
              where: { id: thread.id, orgId },
              data: {
                version: { increment: 1 },
                unread: { increment: unread ? 1 : 0 },
                lastAt: occurredAt > thread.lastAt ? occurredAt : thread.lastAt,
                ...preference,
                messages: { create: record },
              },
            });
          } else {
            await tx.metaInboxThread.create({
              data: {
                orgId,
                accountKey,
                participantId,
                lastAt: occurredAt,
                version: 1,
                unread: unread ? 1 : 0,
                ...preference,
                messages: { create: record },
              },
            });
          }
        }
        counts.saved++;
        changed = true;
      }
      if (changed && account.active)
        await tx.metaInboxAccount.update({
          where: { id: accountKey, orgId },
          data: { lastReceivedAt: new Date() },
        });
    });
  }
  return counts;
}

const visible = (actor: Actor, channel?: Channel) => ({
  orgId: actor.orgId,
  account: { active: true, orgId: actor.orgId, channel },
});
async function summary(tx: Tx, actor: Actor) {
  if (!(await isManager(tx, actor))) return null;
  const connected = !!(await tx.metaInboxAccount.count({
    where: { orgId: actor.orgId, active: true },
  }));
  const result = connected
    ? await tx.metaInboxThread.aggregate({ where: visible(actor), _sum: { unread: true } })
    : null;
  return { connected, unread: result?._sum.unread ?? 0 };
}
export function metaInboxSummary(actor: Actor) {
  return prisma.$transaction((tx) => summary(tx, actor));
}

const messageFields = { id: true, body: true, kind: true, echo: true, occurredAt: true } as const;
const order = [{ occurredAt: "desc" as const }, { id: "desc" as const }];
const threadFields = {
  id: true,
  participantId: true,
  lastAt: true,
  unread: true,
  version: true,
  account: { select: { channel: true, label: true } },
  messages: { select: messageFields, orderBy: order, take: 1 },
} satisfies Prisma.MetaInboxThreadSelect;
export type MetaMessage = Prisma.MetaInboxMessageGetPayload<{ select: typeof messageFields }> & {
  status?: "simulated" | "accepted";
};
function showThread(row: Prisma.MetaInboxThreadGetPayload<{ select: typeof threadFields }>) {
  const { account, participantId, messages, id, lastAt, unread, version } = row;
  const latest = messages[0];
  const placeholder =
    latest?.kind === "DELETED"
      ? "Message removed"
      : latest?.kind === "SHARE"
        ? "Shared post"
        : latest?.kind === "ATTACHMENT"
          ? "Attachment"
          : "Open in Meta";
  return {
    id,
    lastAt,
    unread,
    version,
    channel: account.channel as Channel,
    accountLabel: account.label,
    participantLabel:
      (account.channel === "FACEBOOK" ? "Messenger" : "Instagram") + " · " + participantId.slice(-4),
    preview: (latest?.body || placeholder).slice(0, 180),
  };
}
export type MetaThread = ReturnType<typeof showThread>;

export async function readMetaInbox(
  actor: Actor,
  opts: { threadId?: string; channel?: Channel; page?: number } = {},
) {
  return prisma.$transaction(
    async (tx) => {
      const state = await summary(tx, actor);
      if (!state) return null;
      const page = Number.isSafeInteger(opts.page) && opts.page! > 0 ? Math.min(opts.page!, 100000) : 1;
      const where = visible(actor, opts.channel);
      const rows = await tx.metaInboxThread.findMany({
        where,
        select: threadFields,
        orderBy: [{ lastAt: "desc" }, { id: "desc" }],
        take: 31,
        skip: (page - 1) * 30,
      });
      const selected = opts.threadId
        ? await tx.metaInboxThread.findFirst({
            where: { ...where, id: opts.threadId },
            select: {
              ...threadFields,
              accountKey: true,
              replyStoppedAt: true,
              replyResumedAt: true,
              account: {
                select: { channel: true, label: true, accountId: true, active: true, linkedAt: true },
              },
              messages: { select: { ...messageFields, providerId: true }, orderBy: order, take: 100 },
            },
          })
        : null;
      const business = await tx.organization.findUniqueOrThrow({
        where: { id: actor.orgId },
        select: {
          id: true,
          name: true,
          legalName: true,
          package: true,
          messagingSettings: { select: { aiIntakeProfile: true } },
        },
      });
      const reply = selected ? await replyEligibility(tx, business, selected) : null;
      const sentIds =
        selected?.messages.filter((row) => row.echo && row.kind === "TEXT").map((row) => row.providerId) ??
        [];
      const receipts =
        selected && sentIds.length
          ? await tx.metaInboxReply.findMany({
              where: {
                orgId: actor.orgId,
                accountKey: selected.accountKey,
                threadId: selected.id,
                providerId: { in: sentIds },
              },
              select: { providerId: true, status: true },
            })
          : [];
      const statuses = new Map(receipts.map((row) => [row.providerId, row.status]));
      // Provider IDs and participant IDs never enter the browser payload.
      const messages: MetaMessage[] = (selected?.messages ?? []).map(({ providerId, ...message }) => {
        const status = statuses.get(providerId);
        if (status === "ACCEPTED") return { ...message, status: "accepted" };
        if (status === "SIMULATED") return { ...message, status: "simulated" };
        return message;
      });
      messages.reverse();
      return {
        ...state,
        reply,
        guide: metaConversationGuide(
          business,
          selected?.messages.find((message) => !message.echo),
          reply?.mode,
        ),
        threads: rows.slice(0, 30).map(showThread),
        hasMore: rows.length > 30,
        selected: selected ? showThread(selected) : null,
        messages,
      };
    },
    { isolationLevel: "RepeatableRead" },
  );
}

export async function markMetaRead(actor: Actor, threadId: string, version: number) {
  if (!threadId || !Number.isSafeInteger(version) || version < 1 || version > 2147483647) return false;
  return prisma.$transaction(async (tx) => {
    if (!(await isManager(tx, actor))) return false;
    const result = await tx.metaInboxThread.updateMany({
      where: { ...visible(actor), id: threadId, version },
      data: { unread: 0 },
    });
    if (result.count !== 1) return false;
    await tx.metaInboxMessage.updateMany({
      where: { orgId: actor.orgId, threadId, unread: true },
      data: { unread: false },
    });
    return true;
  });
}
