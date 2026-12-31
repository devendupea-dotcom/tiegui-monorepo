import { messagingPausedForReview } from "./messaging-pause";
import { metaWebhookReady, type MetaInbound } from "./meta-inbox-webhook";
import { metaReplyProviderReady, metaReplyPageId } from "./meta-reply-provider";
import type { Tx } from "./meta-inbox-access";

type Business = { id: string; name: string; legalName: string | null };
type Account = { channel: string; accountId: string; active: boolean };
type AccountMode = "practice" | "live" | "disabled" | "paused";
type Eligibility = {
  mode: AccountMode | "unavailable" | "expired" | "uncertain";
  maxBytes: number;
  expiresAt: Date | null;
};

// Only the four review assets seeded locally can simulate a reply. Synthetic
// workspaces and assets cannot be turned into real senders with a token.
const samples = [
  ["local-review-endeavor", "Endeavor Homes NW · Practice", "9910000000000101", "9910000000000102"],
  ["local-review-velocity", "Velocity Landscapes · Practice", "9920000000000201", "9920000000000202"],
] as const;

function practiceDatabase() {
  if (
    process.env.NODE_ENV !== "development" ||
    process.env.TIEGUI_LOCAL_REVIEW !== "1" ||
    process.env.VERCEL_ENV
  )
    return false;
  try {
    const url = new URL(process.env.DATABASE_URL ?? "");
    return (
      url.protocol === "postgresql:" &&
      url.username === "review" &&
      url.host === "127.0.0.1:55349" &&
      url.pathname === "/review" &&
      [...url.searchParams.keys()].every((key) => ["pool_timeout", "connection_limit"].includes(key))
    );
  } catch {
    return false;
  }
}

export function accountReplyMode(org: Business, account: Account): AccountMode {
  const { accountId, channel, active } = account;
  if (!active || (channel !== "FACEBOOK" && channel !== "INSTAGRAM")) return "disabled";
  const sample = samples.find(([id]) => id === org.id);
  if (
    sample &&
    sample[1] === org.name &&
    sample[channel === "FACEBOOK" ? 2 : 3] === accountId &&
    practiceDatabase() &&
    metaWebhookReady()
  )
    return "practice";
  // Only human-written Meta replies may be approved separately from the
  // workspace messaging hold. Never infer authorization from a company name.
  const held = messagingPausedForReview(org);
  const unavailable = held ? "paused" : "disabled";
  if (
    held &&
    (process.env.TIEGUI_META_ENDEAVOR_MANUAL_REPLIES !== "true" ||
      !org.id ||
      org.id !== process.env.ENDEAVOR_ORG_ID?.trim())
  )
    return "paused";
  if (
    !metaWebhookReady() ||
    org.id.startsWith("local-review-") ||
    samples.some((row) => row[2] === accountId || row[3] === accountId)
  )
    return unavailable;
  return metaReplyProviderReady({ orgId: org.id, channel, accountId }) ? "live" : unavailable;
}

// Cross-check even a Page missing from the sender allowlist. A disconnected
// or foreign Page cannot be reused to dispatch from an Instagram profile.
export async function checkedAccountMode(tx: Tx, org: Business, account: Account): Promise<AccountMode> {
  const mode = accountReplyMode(org, account);
  if (mode !== "live" || account.channel !== "INSTAGRAM") return mode;
  const pageId = metaReplyPageId({ orgId: org.id, accountId: account.accountId, channel: "INSTAGRAM" });
  const held = messagingPausedForReview(org);
  if (!pageId) return held ? "paused" : "disabled";
  const page = await tx.metaInboxAccount.findUnique({
    where: { channel_accountId: { channel: "FACEBOOK", accountId: pageId } },
    select: { orgId: true, active: true },
  });
  // An exception to a hold requires a verified active backing Page in this
  // same workspace, even for a separately authorized Instagram account.
  if (held && (!page || !page.active || page.orgId !== org.id)) return "paused";
  return page && (!page.active || page.orgId !== org.id) ? "disabled" : mode;
}

type Preferences = { replyStoppedAt: Date | null; replyResumedAt: Date | null };
function stopRequest(text: string) {
  return /^(?:please[ ,]+)?(?:stop(?:all)?|unsubscribe|end|cancel|quit|opt[ -]?out|baja|alto)(?:[ ,]+please)?[.!\s]*$|\b(?:stop (?:messaging|contacting|texting|sending)|(?:do not|don['’]t) (?:contact|message|text) me|no me (?:escribas|contactes))\b/i.test(
    text.trim(),
  );
}

// Social preferences apply only to this participant on this channel. Keep
// both latest timestamps so reordered events and tied timestamps fail closed.
// A deletion redacts the message, never the customer's request to stop.
export function replyPreference(msg: MetaInbound, current: Preferences | null): Partial<Preferences> {
  if (msg.echo || msg.kind === "DELETED") return {};
  if (stopRequest(msg.body)) {
    const at = msg.eventTimeVerified ? msg.occurredAt : new Date();
    return !current?.replyStoppedAt || current.replyStoppedAt < at ? { replyStoppedAt: at } : {};
  }
  if (
    msg.kind === "TEXT" &&
    msg.eventTimeVerified &&
    +msg.occurredAt <= Date.now() &&
    /^(?:start|unstop|iniciar)$/i.test(msg.body.trim()) &&
    (!current?.replyResumedAt || current.replyResumedAt < msg.occurredAt)
  )
    return { replyResumedAt: msg.occurredAt };
  return {};
}

export async function replyEligibility(
  tx: Tx,
  org: Business,
  thread: Preferences & {
    id: string;
    accountKey: string;
    participantId: string;
    account: Account & { linkedAt: Date };
  },
  reservationId?: string,
): Promise<Eligibility> {
  const { account, participantId } = thread;
  const mode = await checkedAccountMode(tx, org, account);
  const maxBytes = account.channel === "INSTAGRAM" ? 999 : 2000;
  const state = (mode: Eligibility["mode"], expiresAt: Date | null = null): Eligibility => ({
    mode,
    maxBytes,
    expiresAt,
  });
  if (mode === "paused" || mode === "disabled") return state(mode);
  const scope = { orgId: org.id, accountKey: thread.accountKey, threadId: thread.id };
  if (
    await tx.metaInboxReply.findFirst({
      where: { ...scope, status: "UNCERTAIN", ...(reservationId && { id: { not: reservationId } }) },
      select: { id: true },
    })
  )
    return state("uncertain");
  if (thread.replyStoppedAt && (!thread.replyResumedAt || thread.replyStoppedAt >= thread.replyResumedAt))
    return state("unavailable");
  if (!/^[1-9][0-9]{0,31}$/.test(participantId) || participantId === account.accountId)
    return state("unavailable");

  // Ignore business echoes. Never grant extra time for a delayed batch,
  // removed message, disconnected history or a provider timestamp in the future.
  const last = await tx.metaInboxMessage.findFirst({
    where: { ...scope, echo: false },
    orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
    select: { kind: true, occurredAt: true, eventTimeVerified: true, body: true },
  });
  if (
    !last ||
    !["TEXT", "ATTACHMENT", "SHARE"].includes(last.kind) ||
    last.occurredAt < account.linkedAt ||
    +last.occurredAt > Date.now() ||
    stopRequest(last.body)
  )
    return state("unavailable");
  if (mode === "practice") return state(mode);
  if (!last.eventTimeVerified) return state("unavailable");
  // Leave enough time for the transport timeout before the standard window closes.
  const expiresAt = new Date(+last.occurredAt + 24 * 60 * 60 * 1000 - 10000);
  return state(Date.now() < +expiresAt ? "live" : "expired", expiresAt);
}
