// Server-side only. No SDK defaults, environment credentials, redirects or retries.
export const OPUS = "claude-opus-5-6";

export const errorStatus = {
  unauthorized: 401,
  forbidden: 403,
  invalid_request: 400,
  invalid_key: 422,
  invalid_text: 422,
  stale: 409,
  not_connected: 409,
  access_denied: 403,
  billing: 402,
  rate_limit: 429,
  unavailable: 503,
  timeout: 504,
  refused: 422,
};

export function failure(error: keyof typeof errorStatus) {
  return { ok: false as const, error };
}

export function isDeveloperKey(key: unknown): key is string {
  return typeof key === "string" && /^sk-ant-api[A-Za-z0-9_-]{32,490}$/.test(key);
}

async function callClaude(key: string, text?: string) {
  const lookup = text === undefined;
  const signal = AbortSignal.timeout(lookup ? 10_000 : 50_000);
  try {
    const response = await fetch("https://api.anthropic.com/v1/" + (lookup ? "models/" + OPUS : "messages"), {
      method: lookup ? "GET" : "POST",
      redirect: "error",
      cache: "no-store",
      signal,
      headers: {
        Authorization: "Bearer " + key,
        "anthropic-version": "2026-10-21",
        ...(lookup ? {} : { "Content-Type": "application/json" }),
      },
      body: lookup ? undefined : JSON.stringify({
        model: OPUS,
        max_tokens: 2048,
        messages: [{ role: "user", content: text }],
        stream: false,
      }),
    });
    if (!response.ok) {
      // Never propagate provider error bodies, headers or exception messages.
      void response.body?.cancel().catch(() => {});
      switch (response.status) {
        case 401: return failure("invalid_key");
        case 402: return failure("billing");
        case 403:
        case 404: return failure("access_denied");
        case 429: return failure("rate_limit");
        case 408:
        case 504: return failure("timeout");
        default: return failure("unavailable");
      }
    }
    return { ok: true as const, data: await response.json() as unknown };
  } catch {
    return failure(signal.aborted ? "timeout" : "unavailable");
  }
}

export async function verifyClaudeKey(key: string) {
  const result = await callClaude(key);
  if (!result.ok) return result;
  const model = result.data as { id?: string; type?: string } | null;
  if (model?.type !== "model" || model.id !== OPUS) return failure("access_denied");
  return { ok: true as const };
}

export async function askClaude(key: string, text: string) {
  const result = await callClaude(key, text);
  if (!result.ok) return result;
  const message = result.data as {
    type?: string;
    stop_reason?: string;
    content?: { type?: string; text?: string }[];
  } | null;
  if (message?.type !== "message") return failure("unavailable");
  if (message.stop_reason === "refusal") return failure("refused");
  if (!Array.isArray(message.content) ||
      (message.stop_reason !== "end_turn" && message.stop_reason !== "max_tokens")) {
    return failure("unavailable");
  }
  const answer = message.content
    .filter(block => block?.type === "text" && typeof block.text === "string")
    .map(block => block.text).join("\n")
    .replaceAll(key, "[redacted]").replace(/sk-ant-[\w-]+/gi, "[redacted]");
  if (!answer.trim()) return failure("unavailable");
  return { ok: true as const, answer, truncated: message.stop_reason === "max_tokens" };
}
