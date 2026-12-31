export type MetaReplyInput = {
  actorId: string;
  orgId: string;
  threadId: string;
  version: number;
  clientKey: string;
  body: string;
  mode: "live" | "practice";
};
const keys = ["actorId", "orgId", "threadId", "version", "clientKey", "body", "mode"];
const id = (input: unknown) => typeof input === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(input);

export function validMetaReply(input: unknown): input is MetaReplyInput {
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input) ||
    Object.keys(input).length !== keys.length ||
    !keys.every((key) => Object.hasOwn(input, key))
  )
    return false;
  const { actorId, orgId, threadId, version, clientKey, body, mode } = input as MetaReplyInput;
  return (
    id(actorId) &&
    id(orgId) &&
    id(threadId) &&
    Number.isSafeInteger(version) &&
    version >= 1 &&
    version <= 2147483647 &&
    typeof clientKey === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(clientKey) &&
    (mode === "live" || mode === "practice") &&
    typeof body === "string" &&
    !!body.trim() &&
    Buffer.byteLength(body) <= 2000 &&
    Buffer.from(body).toString("utf8") === body &&
    !Array.from(body).some((char) => char.charCodeAt(0) < 32 && !"\r\n\t".includes(char))
  );
}

export function replyOriginAllowed(req: Request) {
  const origin = req.headers.get("origin");
  const fetchSite = req.headers.get("sec-fetch-site");
  if (!origin || (fetchSite && fetchSite !== "same-origin")) return false;
  return [process.env.NEXTAUTH_URL, process.env.PORTAL_BASE_URL].some((base) => {
    if (!base) return false;
    try {
      const url = new URL(base);
      return (
        url.origin === origin &&
        (url.protocol === "https:" ||
          (process.env.NODE_ENV !== "production" && ["localhost", "127.0.0.1"].includes(url.hostname)))
      );
    } catch {
      return false;
    }
  });
}
