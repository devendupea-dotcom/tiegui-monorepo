export const legacyPortalCacheNames = ["app-shell-v1", "calendar-data-v1"] as const;

export function isPublicBuildAsset(url: string, workerOrigin: string): boolean {
  try {
    const asset = new URL(url, workerOrigin);
    return asset.origin === workerOrigin && asset.pathname.startsWith("/_next/static/");
  } catch {
    return false;
  }
}

export async function purgeLegacyPortalCaches(cacheStorage: Pick<CacheStorage, "delete">) {
  await Promise.all(legacyPortalCacheNames.map((name) => cacheStorage.delete(name)));
}
