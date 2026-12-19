import { normalizeEnvValue } from "./env";

// Password links must only point to a deployment we configured. The request
// host and forwarded headers are deliberately absent from this interface.
export function getAccountOrigin(env: NodeJS.ProcessEnv = process.env): string | null {
  const preview = env.VERCEL_ENV === "preview";
  const deployed = Boolean(env.VERCEL_ENV) || env.NODE_ENV === "production";
  const candidates = preview
    ? [env.VERCEL_URL, env.NEXTAUTH_URL]
    : [env.NEXTAUTH_URL, env.VERCEL_PROJECT_PRODUCTION_URL, env.VERCEL_URL];
  for (const candidate of candidates) {
    const raw = normalizeEnvValue(candidate);
    if (!raw) continue;
    try {
      const url = new URL(raw.includes("://") ? raw : `https://${raw}`);
      if (url.username || url.password || url.search || url.hash || url.pathname !== "/") continue;
      const local = ["localhost", "127.0.0.1", "[::1]", "0.0.0.0"].includes(url.hostname);
      if (local && deployed) continue;
      if (url.protocol === "https:" || (local && url.protocol === "http:")) return url.origin;
    } catch {
      continue;
    }
  }
  return deployed ? null : "http://localhost:3001";
}
