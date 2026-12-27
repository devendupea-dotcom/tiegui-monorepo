import { createHash } from "node:crypto";
import type { Redis } from "@upstash/redis";
import { getAccountOrigin } from "./account-origin";
import { normalizeEnvValue } from "./env";
import { decryptIntegrationToken, encryptIntegrationToken } from "./integrations/crypto";
import { askClaude, errorStatus, failure, isDeveloperKey, OPUS, verifyClaudeKey } from "./claude-provider";

type Identity = { id: string; accountVersion: string };
type Store = Pick<Redis, "get" | "eval">;
type Input =
  | { action: "status" }
  | { action: "connect"; revision: string | null; key: string }
  | { action: "disconnect"; revision: string }
  | { action: "ask"; revision: string; text: string; requestId: string };

const digest = (s: string) => createHash("sha256").update(s).digest("hex");
const revisionOf = (value: string | null) => value === null ? null : digest(value);

// Compare the entire encrypted record, including its fresh random IV. A late
// validation or a 401 for an old key must never overwrite a newer connection.
const updateScript = `
  if (redis.call('GET', KEYS[1]) or '') ~= ARGV[1] then return 0 end
  if ARGV[2] == '' then redis.call('DEL', KEYS[1])
  else redis.call('SET', KEYS[1], ARGV[2]) end
  return 1
`;

// Check the same revision at dispatch, limit validation and paid calls per
// person and reject replays without persisting the draft or a digest of it.
const reserveScript = `
  if (redis.call('GET', KEYS[1]) or '') ~= ARGV[1] then return 0 end
  local count = redis.call('INCR', KEYS[2])
  if count == 1 then redis.call('EXPIRE', KEYS[2], 60) end
  if count > 12 then return -1 end
  if KEYS[3] and not redis.call('SET', KEYS[3], '1', 'NX', 'EX', 600) then return -1 end
  return 1
`;

function status(key: string | null, record: string | null) {
  return {
    ok: true as const,
    model: OPUS,
    connected: key !== null,
    mask: key ? "•••• " + key.slice(-4) : null,
    revision: revisionOf(record),
  };
}

async function execute(store: Store, actor: Identity, input: Input) {
  // The authenticated identity is the only selector, even for internal users.
  const scope = "personal-claude:v1:" + (process.env.VERCEL_ENV || "local") + ":{" + digest(actor.id) + "}";
  const record = await store.get<string>(scope);
  if (record !== null && (typeof record !== "string" || !record)) return failure("unavailable");
  if (input.action !== "status" && input.revision !== revisionOf(record)) {
    return failure(!record && input.action === "ask" ? "not_connected" : "stale");
  }

  const update = async (next: string | null) =>
    await store.eval(updateScript, [scope], [record ?? "", next ?? ""]) === 1;
  if (input.action === "disconnect") {
    return await update(null) ? status(null, null) : failure("stale");
  }

  let key: string | null = null;
  if (record) {
    // A reset or encryption-key rotation invalidates the connection. Keep
    // the opaque revision so the user can reconnect without racing another tab.
    try {
      const saved = JSON.parse(decryptIntegrationToken(record));
      if (saved.scope !== scope || !isDeveloperKey(saved.key)) return failure("unavailable");
      if (saved.accountVersion === actor.accountVersion) key = saved.key;
    } catch {
      key = null;
    }
  }
  if (input.action === "status") return status(key, record);

  const keys = [scope, scope + ":limit"];
  if (input.action === "ask") keys.push(scope + ":ask:" + input.requestId);
  const reserved = await store.eval(reserveScript, keys, [record ?? ""]);
  if (reserved === 0) return failure("stale");
  if (reserved === -1) return failure("rate_limit");
  if (reserved !== 1) return failure("unavailable");

  if (input.action === "connect") {
    const result = await verifyClaudeKey(input.key);
    if (!result.ok) return result;
    const next = encryptIntegrationToken(JSON.stringify({ scope, accountVersion: actor.accountVersion, key: input.key }));
    return await update(next) ? status(input.key, next) : failure("stale");
  }
  if (!key) return failure("not_connected");
  const result = await askClaude(key, input.text);
  if (!result.ok && result.error === "invalid_key") await update(null);
  return result;
}

async function parseInput(req: Request): Promise<Input | ReturnType<typeof failure>> {
  if (req.method === "GET" || req.method === "HEAD") return { action: "status" };
  const limit = req.method === "POST" ? 37_000 : 1024;
  if (req.headers.get("content-type")?.split(";")[0]?.trim() !== "application/json" ||
      Number(req.headers.get("content-length")) > limit || !req.body) return failure("invalid_request");

  const reader = req.body.getReader();
  const bytes = new Uint8Array(limit);
  let size = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    if (size + value.length > limit) {
      await reader.cancel();
      return failure("invalid_request");
    }
    bytes.set(value, size);
    size += value.length;
  }
  const data = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, size)));
  if (!data || typeof data !== "object" || Array.isArray(data)) return failure("invalid_request");
  const { revision, key, text, requestId } = data;
  const fields = Object.keys(data).length;
  const validRevision = typeof revision === "string" && /^[a-f0-9]{64}$/.test(revision);
  if (req.method === "PUT" && fields === 2 && (revision === null || validRevision)) {
    return isDeveloperKey(key) ? { action: "connect", revision, key } : failure("invalid_key");
  }
  if (req.method === "DELETE" && fields === 1 && validRevision) return { action: "disconnect", revision };
  if (req.method === "POST" && fields === 4 && validRevision && data.confirmed === true &&
      typeof requestId === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(requestId)) {
    if (typeof text !== "string" || !text.trim() || text.length > 6000 || /sk-ant-/i.test(text)) {
      return failure("invalid_text");
    }
    return { action: "ask", revision, text, requestId };
  }
  return failure("invalid_request");
}

function respond(result: Awaited<ReturnType<typeof execute>>) {
  return Response.json(result, {
    status: result.ok ? 200 : errorStatus[result.error],
    headers: { "Cache-Control": "private, no-store", Vary: "Cookie, X-TieGui-Actor" },
  });
}

export async function handlePersonalClaude(req: Request, actor: Identity, store: Store | null) {
  try {
    const url = new URL(req.url);
    const site = req.headers.get("sec-fetch-site");
    const origin = req.headers.get("origin");
    const expected = process.env.VERCEL_ENV
      ? getAccountOrigin()
      : new URL(normalizeEnvValue(process.env.NEXTAUTH_URL) || url.origin).origin;
    if (!expected || !actor.id || !actor.accountVersion || actor.id !== req.headers.get("x-tiegui-actor") ||
        (site && site !== "same-origin") ||
        ((origin !== null || !["GET", "HEAD"].includes(req.method)) && origin !== expected)) {
      return respond(failure("forbidden"));
    }
    if (url.search) return respond(failure("invalid_request"));
    if (!store) return respond(failure("unavailable"));
    const input = await parseInput(req).catch(() => failure("invalid_request"));
    if ("error" in input) return respond(input);
    return respond(await execute(store, actor, input));
  } catch {
    // Storage and provider exceptions can contain sensitive material.
    return respond(failure("unavailable"));
  }
}
