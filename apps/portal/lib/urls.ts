import { getAccountOrigin } from "./account-origin";
import { normalizeEnvValue } from "./env";

function firstHeaderValue(value: string | null): string | null {
  if (!value) return null;
  const [first] = value.split(",");
  return first?.trim() || null;
}

function isLocalHostname(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase();
  return normalized === "localhost" || normalized === "127.0.0.1" || normalized === "0.0.0.0";
}

function normalizeConfiguredBaseUrl(value: string | undefined): string | null {
  const configured = normalizeEnvValue(value);
  if (!configured) {
    return null;
  }

  try {
    const parsed = new URL(configured.startsWith("http") ? configured : `https://${configured}`);
    return parsed.toString().replace(/\/$/, "");
  } catch {
    return configured.replace(/\/$/, "");
  }
}

export function getConfiguredBaseUrl(): string | null {
  const candidates = [
    normalizeConfiguredBaseUrl(process.env.NEXTAUTH_URL),
    normalizeConfiguredBaseUrl(process.env.VERCEL_PROJECT_PRODUCTION_URL),
    normalizeConfiguredBaseUrl(process.env.VERCEL_URL),
  ].filter((value): value is string => Boolean(value));

  const firstNonLocal = candidates.find((candidate) => {
    try {
      return !isLocalHostname(new URL(candidate).hostname);
    } catch {
      return true;
    }
  });

  return firstNonLocal || candidates[0] || null;
}

export function getBaseUrlFromRequest(req: Request): string {
  if (process.env.NODE_ENV === "production" || process.env.VERCEL_ENV) {
    const trusted = getAccountOrigin();
    if (!trusted) throw new Error("Portal origin is not configured.");
    return trusted;
  }
  const configured = getConfiguredBaseUrl();
  const forwardedProto = firstHeaderValue(req.headers.get("x-forwarded-proto"));
  const forwardedHost = firstHeaderValue(req.headers.get("x-forwarded-host"));
  const host = forwardedHost || firstHeaderValue(req.headers.get("host"));

  if (configured) {
    try {
      const parsed = new URL(configured);
      if (host && isLocalHostname(parsed.hostname) && !isLocalHostname(host.split(":")[0] || "")) {
        return `${forwardedProto || parsed.protocol.replace(":", "") || "https"}://${host}`;
      }
      return parsed.toString().replace(/\/$/, "");
    } catch {
      return configured.replace(/\/$/, "");
    }
  }

  if (!host) return "http://localhost:3001";

  return `${forwardedProto || "https"}://${host}`;
}
