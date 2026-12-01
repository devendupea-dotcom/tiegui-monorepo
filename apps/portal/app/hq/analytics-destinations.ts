import { normalizeEnvValue } from "@/lib/env";

const allowedHosts = {
  ga4: ["analytics.google.com"],
  meta: ["business.facebook.com"],
  facebook: ["facebook.com", "www.facebook.com"],
  instagram: ["instagram.com", "www.instagram.com"],
  tiktok: ["tiktok.com", "www.tiktok.com", "studio.tiktok.com"],
  googleBusiness: ["business.google.com", "www.google.com", "maps.google.com"],
} as const;

export type Destination = keyof typeof allowedHosts;
type Destinations = Partial<Record<Destination, string>>;

function safeProviderUrl(value: unknown, key: Destination) {
  if (typeof value !== "string" || value.length > 500) return undefined;
  try {
    const url = new URL(value);
    const hosts: readonly string[] = allowedHosts[key];
    if (url.protocol !== "https:" || !hosts.includes(url.hostname) || url.username || url.password || url.port) return undefined;
    if (url.hash && (key !== "ga4" || !/^#\/(?:a[0-9]+w[0-9]+p[0-9]+|p[0-9]+)(?:\/[a-z0-9-]+)*$/i.test(url.hash))) return undefined;
    // Store links only, never tokens, callback URLs or secrets.
    const queryKeys: Record<Destination, Set<string>> = {
      ga4: new Set(), meta: new Set(["business_id", "asset_id"]),
      facebook: new Set(["id"]), instagram: new Set(), tiktok: new Set(), googleBusiness: new Set(["cid"]),
    };
    for (const [param, val] of url.searchParams) {
      if (!queryKeys[key].has(param) || !/^\d{1,30}$/.test(val)) return undefined;
    }
    if (/\/(l\.php|redirect|out|oauth|login)(\/|$)/i.test(url.pathname)) return undefined;
    return url.toString();
  } catch { return undefined; }
}

export function getAnalyticsDestinations(orgId: string, env: NodeJS.ProcessEnv = process.env): Destinations {
  const out: Destinations = {};
  // Only this exact existing workspace gets the previously verified shortcuts.
  if (orgId === normalizeEnvValue(env.ENDEAVOR_ORG_ID)) {
    out.meta = "https://business.facebook.com/latest/settings/business_info?business_id=3479592802195888";
    out.facebook = "https://www.facebook.com/profile.php?id=61576094760393";
  }
  const raw = normalizeEnvValue(env.HQ_ANALYTICS_DESTINATIONS);
  if (!raw) return out;
  try {
    const map: unknown = JSON.parse(raw);
    if (!map || typeof map !== "object" || !Object.hasOwn(map, orgId)) return out;
    const config = (map as Record<string, unknown>)[orgId];
    if (!config || typeof config !== "object") return out;
    for (const key of Object.keys(allowedHosts) as Destination[]) {
      if (!Object.hasOwn(config, key)) continue;
      const value = safeProviderUrl((config as Record<string, unknown>)[key], key);
      if (value) out[key] = value;
    }
  } catch { /* Wrong or missing config never becomes an unverified shortcut. */ }
  return out;
}
