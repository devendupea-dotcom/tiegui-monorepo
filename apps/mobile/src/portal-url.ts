const DEFAULT_ORIGIN = "https://app.tieguisolutions.com";

export function portalBaseUrl(configured: string | undefined, development: boolean): string {
  if (!configured) return DEFAULT_ORIGIN;
  try {
    const url = new URL(configured);
    if (url.username || url.password) return DEFAULT_ORIGIN;
    if (url.protocol === "https:" || (development && url.protocol === "http:")) return url.origin;
  } catch {
    return DEFAULT_ORIGIN;
  }
  return DEFAULT_ORIGIN;
}

export function isPortalUrl(value: string, origin: string): boolean {
  try {
    const url = new URL(value);
    return (url.protocol === "https:" || url.protocol === "http:") &&
      !url.username && !url.password && url.origin === origin;
  } catch {
    return false;
  }
}

export function portalPageUrl(path: string, origin: string): string {
  try {
    const url = new URL(path, origin);
    if (isPortalUrl(url.href, origin)) return url.href;
  } catch {
    // A malformed deep link opens the authenticated home screen.
  }
  return origin + "/app";
}
