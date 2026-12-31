import { boundedRequestBody } from "./bounded-request-body";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { normalizeEnvValue } from "./env";

export type MetaInbound = {
  channel: "FACEBOOK" | "INSTAGRAM";
  accountId: string;
  participantId: string;
  providerId: string;
  body: string;
  kind: "TEXT" | "ATTACHMENT" | "SHARE" | "UNSUPPORTED" | "DELETED";
  occurredAt: Date;
  eventTimeVerified: boolean;
  echo: boolean;
};

const MAX_BYTES = 4 * 1024 * 1024;

function configuration() {
  const env = process.env;
  if (env.TIEGUI_META_INBOX_ENABLED !== "true") return null;
  if (env.VERCEL_ENV && !["production", "development"].includes(env.VERCEL_ENV)) return null;
  const appSecret = normalizeEnvValue(env.TIEGUI_META_INBOX_APP_SECRET);
  const token = normalizeEnvValue(env.TIEGUI_META_INBOX_VERIFY_TOKEN);
  return appSecret && token && token !== appSecret ? { appSecret, token } : null;
}

export function metaWebhookReady(): boolean {
  return !!configuration();
}

function respond(status: number, body = "") {
  return new Response(body, {
    status,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

// https://developers.facebook.com/docs/graph-api/webhooks/getting-started/
export function verifyMetaInboxSubscription(request: Request) {
  const config = configuration();
  if (!config) return respond(404);
  const params = new URL(request.url).searchParams;
  const challenge = params.get("hub.challenge");
  const token = params.get("hub.verify_token");
  const hash = (value: string) => createHash("sha256").update(value).digest();
  if (
    params.get("hub.mode") !== "subscribe" ||
    ["hub.mode", "hub.challenge", "hub.verify_token"].some((key) => params.getAll(key).length !== 1) ||
    !challenge ||
    !/^[a-zA-Z0-9_-]{1,512}$/.test(challenge) ||
    !token ||
    !timingSafeEqual(hash(token), hash(config.token))
  )
    return respond(403);
  return respond(200, challenge);
}

export async function receiveMetaInboxEvent(
  request: Request,
  persist: (messages: MetaInbound[]) => Promise<void>,
) {
  const config = configuration();
  if (!config) return respond(404);
  const signature = request.headers.get("x-hub-signature-256");
  if (!signature || !/^sha256=[a-fA-F0-9]{64}$/.test(signature)) return respond(403);

  let payload: unknown;
  try {
    const bytes = await boundedRequestBody(request, MAX_BYTES);
    if (!bytes) return respond(413);
    const expected = createHmac("sha256", config.appSecret).update(bytes).digest();
    if (!timingSafeEqual(expected, Buffer.from(signature.slice(7), "hex"))) return respond(403);
    payload = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return respond(400);
  }

  const messages = parseMetaMessages(payload);
  if (messages.length) {
    try {
      await persist(messages);
    } catch {
      // Allow provider retries. The durable store deduplicates even a partially
      // committed batch. Never log message content, signatures or database errors here.
      return respond(503);
    }
  }
  return respond(200, "EVENT_RECEIVED");
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function identifier(value: unknown) {
  // Never round a large account or participant ID into another tenant.
  if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) return String(value);
  return typeof value === "string" && /^[a-zA-Z0-9_.-]{1,128}$/.test(value) ? value : null;
}

function timestamp(value: unknown) {
  const n = typeof value === "string" && /^\d{10,13}$/.test(value) ? Number(value) : value;
  if (typeof n !== "number" || !Number.isSafeInteger(n)) return null;
  const milliseconds = n < 10_000_000_000 ? n * 1000 : n;
  return milliseconds >= Date.UTC(2000, 0) && milliseconds < Date.UTC(2100, 0) ? new Date(milliseconds) : null;
}

const shares = new Set(["share", "ig_post", "ig_reel", "reel", "story_mention", "story_share"]);

function content(message: Record<string, unknown>): Pick<MetaInbound, "kind" | "body"> {
  if (message.is_deleted === true) return { kind: "DELETED", body: "" };
  if (message.is_unsupported === true) return { kind: "UNSUPPORTED", body: "" };
  const attachments = Array.isArray(message.attachments) ? message.attachments : [];
  const text = typeof message.text === "string" ? message.text.replaceAll("\u0000", "").trim() : "";
  // Keep typed captions but never copy media, referral details, signed URLs
  // or attachment metadata. Replace isolated surrogate escapes before storage.
  const caption = attachments.length ? text.replace(/https?:\/\/\S+/gi, "").trim() : text;
  const body = Buffer.from(caption).toString("utf8");
  if (attachments.length) {
    const shared = attachments.some((item) => {
      const type = record(item)?.type;
      return typeof type === "string" && shares.has(type);
    });
    return { kind: shared ? "SHARE" : "ATTACHMENT", body };
  }
  return { kind: body ? "TEXT" : "UNSUPPORTED", body };
}

export function parseMetaMessages(payload: unknown): MetaInbound[] {
  const root = record(payload);
  const channel = root?.object === "page" ? "FACEBOOK" : root?.object === "instagram" ? "INSTAGRAM" : null;
  if (!channel || !Array.isArray(root?.entry)) return [];
  const batch = new Map<string, MetaInbound>();
  for (const raw of root.entry) {
    const entry = record(raw);
    const accountId = identifier(entry?.id);
    if (!entry || !accountId) continue;

    function collect(value: unknown, echoField = false) {
      const event = record(value);
      const message = record(event?.message);
      if (!event || !message || !accountId || !channel) return;
      const sender = identifier(record(event.sender)?.id);
      const recipient = identifier(record(event.recipient)?.id);
      if (!sender || !recipient || sender === recipient) return;
      const echo = sender === accountId;
      if (recipient !== accountId && !echo) return;
      if (!echo && (echoField || message.is_echo === true || message.is_self === true)) return;
      const providerId = message.mid;
      if (typeof providerId !== "string" || !/^[!-~]{1,1024}$/.test(providerId)) return;
      const eventTime = timestamp(event.timestamp);
      const occurredAt = eventTime ?? timestamp(entry?.time);
      if (!occurredAt && message.is_deleted !== true) return;
      const key = accountId + ":" + providerId;
      // Tombstones win in either arrival order. The database repeats this
      // check across deliveries and independently verifies connected accounts.
      if (batch.has(key) && message.is_deleted !== true) return;
      batch.set(key, {
        channel,
        accountId,
        participantId: echo ? recipient : sender,
        providerId,
        echo,
        // A tombstone received before its original must survive the link-time
        // filter even when Meta omits both timestamps on the deletion.
        occurredAt: occurredAt ?? new Date(),
        // A batch timestamp can order the inbox, but cannot open a reply window.
        eventTimeVerified: !!eventTime,
        ...content(message),
      });
    }

    if (Array.isArray(entry.messaging)) {
      for (const event of entry.messaging) collect(event);
    }
    if (Array.isArray(entry.changes)) {
      for (const change of entry.changes) {
        const update = record(change);
        if (update?.field === "messages" || update?.field === "message_echoes") {
          collect(update.value, update.field === "message_echoes");
        }
      }
    }
  }
  return [...batch.values()];
}
