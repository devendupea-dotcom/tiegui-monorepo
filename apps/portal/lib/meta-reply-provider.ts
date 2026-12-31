import { Buffer } from "node:buffer";

export type MetaReplyTarget = {
  orgId: string;
  channel: "FACEBOOK" | "INSTAGRAM";
  accountId: string;
};

type Account = MetaReplyTarget & { pageId: string; accessToken: string };
type Outcome = { status: "accepted"; providerId: string } | { status: "failed" | "uncertain" | "disabled" };

function numericId(value: unknown): value is string {
  return typeof value === "string" && /^[1-9][0-9]{0,31}$/.test(value);
}

function validAccount(value: unknown): value is Account {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const item = value as Partial<Account>;
  return (
    typeof item.orgId === "string" &&
    /^[a-zA-Z0-9_-]{1,128}$/.test(item.orgId) &&
    numericId(item.accountId) &&
    numericId(item.pageId) &&
    ((item.channel === "FACEBOOK" && item.accountId === item.pageId) ||
      (item.channel === "INSTAGRAM" && item.accountId !== item.pageId)) &&
    typeof item.accessToken === "string" &&
    /^[A-Za-z0-9._~+/-]{1,8192}={0,2}$/.test(item.accessToken)
  );
}

// Server-side only. Never expose the token, even to the reply action. Resolve
// the complete binding again at submission so disabling an asset takes effect
// even if a user already has a composer open.
function resolveAccount(target: MetaReplyTarget) {
  if (typeof window !== "undefined") return null;
  const env = process.env;
  if (
    env.NODE_ENV !== "production" ||
    env.VERCEL_ENV !== "production" ||
    (env.VERCEL_TARGET_ENV && env.VERCEL_TARGET_ENV !== "production") ||
    env.TIEGUI_META_REPLY_ENABLED !== "true"
  )
    return null;
  const version = env.TIEGUI_META_GRAPH_VERSION;
  const raw = env.TIEGUI_META_REPLY_ACCOUNTS;
  if (!raw || !version || !/^v(?:2[1-9]|[3-9][0-9])\.0$/.test(version)) return null;

  let accounts: unknown;
  try {
    accounts = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!Array.isArray(accounts)) return null;

  // A Facebook Page and its linked Instagram profile may share a Page
  // credential within one organization. Neither asset may be reassigned.
  const pages = new Map<string, string>();
  const tokenPages = new Map<string, string>();
  const assets = new Map<string, MetaReplyTarget["channel"]>();
  const linkedProfiles = new Set<string>();
  let match: Account | null = null;
  for (const item of accounts) {
    if (!validAccount(item)) return null;
    const { accountId, channel, orgId, pageId, accessToken } = item;
    if (assets.has(accountId) || assets.get(pageId) === "INSTAGRAM") return null;
    if (pages.has(pageId) && pages.get(pageId) !== orgId) return null;
    if (tokenPages.has(accessToken) && tokenPages.get(accessToken) !== pageId) return null;
    if (channel === "INSTAGRAM") {
      if (linkedProfiles.has(pageId) || pages.has(accountId)) return null;
      linkedProfiles.add(pageId);
    }
    assets.set(accountId, channel);
    pages.set(pageId, orgId);
    tokenPages.set(accessToken, pageId);
    if (orgId === target.orgId && accountId === target.accountId && channel === target.channel) match = item;
  }
  return match && { pageId: match.pageId, accessToken: match.accessToken, version };
}

export function metaReplyPageId(target: MetaReplyTarget): string | null {
  return resolveAccount(target)?.pageId ?? null;
}

export function metaReplyProviderReady(target: MetaReplyTarget): boolean {
  return !!resolveAccount(target);
}

// The caller authorizes the human, reserves one attempt and checks the
// customer-initiated window. This adapter sends no tags or follow-ups.
// https://developers.facebook.com/documentation/business-messaging/messenger-platform/send-messages
// https://developers.facebook.com/documentation/business-messaging/instagram-messaging/features/send-message
export async function sendMetaText(
  input: MetaReplyTarget & { participantId: string; body: string },
): Promise<Outcome> {
  const binding = resolveAccount(input);
  if (!binding) return { status: "disabled" };
  const { participantId, channel, body, accountId } = input;
  if (
    !numericId(participantId) ||
    participantId === accountId ||
    participantId === binding.pageId ||
    typeof body !== "string" ||
    !body.trim() ||
    body.includes("\u0000") ||
    Buffer.byteLength(body) > (channel === "INSTAGRAM" ? 999 : 2000) ||
    Buffer.from(body).toString("utf8") !== body
  )
    return { status: "failed" };

  const url = `https://graph.facebook.com/${binding.version}/${binding.pageId}/messages`;
  try {
    const response = await fetch(url, {
      method: "POST",
      redirect: "error",
      credentials: "omit",
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
      headers: {
        Authorization: `Bearer ${binding.accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        recipient: { id: participantId },
        message: { text: body },
        ...(channel === "FACEBOOK" && { messaging_type: "RESPONSE" }),
      }),
    });
    const result = await response.json();
    if (
      response.ok &&
      !result?.error &&
      result?.recipient_id === participantId &&
      typeof result.message_id === "string" &&
      result.message_id !== binding.accessToken &&
      /^[!-~]{1,1024}$/.test(result.message_id)
    )
      return { status: "accepted", providerId: result.message_id };

    // Only a definite Graph rejection can be presented as failed. Never
    // assume the service didn't receive a request when a response is lost.
    if (
      response.status >= 400 &&
      response.status < 500 &&
      response.status !== 408 &&
      response.status !== 499 &&
      Number.isInteger(result?.error?.code) &&
      !result.error.is_transient &&
      !result.message_id
    )
      return { status: "failed" };
  } catch {
    // Network errors can contain credentials. Do not log or return details.
  }
  return { status: "uncertain" };
}
