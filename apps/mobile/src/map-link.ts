type MapLink = {
  original: string;
  candidates: string[];
};

type MapLinking = {
  canOpenURL(url: string): Promise<boolean>;
  openURL(url: string): Promise<unknown>;
};

function destination(url: URL): string | null {
  for (const key of ["q", "query", "destination", "daddr", "address"]) {
    const value = url.searchParams.get(key)?.trim();
    if (value) return value;
  }

  const place = url.pathname.split("/place/")[1]?.split("/")[0];
  if (!place) return null;
  try {
    return decodeURIComponent(place.replace(/\+/g, " ")).trim() || null;
  } catch {
    return null;
  }
}

// The WebView needs a synchronous decision before it can hand a link to the OS.
export function resolveMapLink(original: string, platform: string): MapLink | null {
  if (/^(maps:|geo:)/i.test(original)) return { original, candidates: [] };

  let url: URL;
  try {
    url = new URL(original);
  } catch {
    return null;
  }
  if ((url.protocol !== "https:" && url.protocol !== "http:") || url.username || url.password) return null;

  const host = url.hostname.toLowerCase();
  // A short link is opaque. Let its provider resolve the full destination.
  if (host === "maps.app.goo.gl") return { original, candidates: [] };
  const googleMapsPath = (host === "google.com" || host.endsWith(".google.com")) && /^\/maps(?:\/|$)/i.test(url.pathname);
  if (host !== "maps.apple.com" && host !== "maps.google.com" && !googleMapsPath) return null;

  const candidates: string[] = [];
  const query = destination(url);
  const point = url.searchParams.get("ll")?.trim();
  if (query) {
    const encoded = encodeURIComponent(query);
    if (platform === "android") candidates.push("geo:0,0?q=" + encoded);
    if (platform === "ios") candidates.push("comgooglemaps://?q=" + encoded, "maps://?q=" + encoded);
  } else if (point && /^-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?$/.test(point)) {
    if (platform === "android") candidates.push("geo:" + point);
    if (platform === "ios") candidates.push("maps://?ll=" + encodeURIComponent(point));
  }

  return { original, candidates };
}

export async function openMapLink(link: MapLink, linking: MapLinking): Promise<boolean> {
  for (const url of link.candidates) {
    try {
      if (!(await linking.canOpenURL(url))) continue;
      await linking.openURL(url);
      return true;
    } catch {
      // Both a scheme query and launching an installed app can fail.
    }
  }

  // A rejected availability check must not prevent opening the original link.
  try {
    await linking.openURL(link.original);
    return true;
  } catch {
    return false;
  }
}
