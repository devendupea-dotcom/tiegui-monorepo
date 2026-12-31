import "server-only";

import { displayPhotoUrl } from "@/lib/photo-publication";
import { getPhotoStorageRecord } from "@/lib/photo-storage";
import { upstashRedis } from "@/lib/upstash";

type ResolveOrganizationLogoUrlInput = {
  orgId: string;
  logoPhotoId?: string | null;
  useCache?: boolean;
};

export async function resolveOrganizationLogoUrl(
  input: ResolveOrganizationLogoUrlInput,
): Promise<string | null> {
  if (!input.logoPhotoId) {
    return null;
  }

  const cacheKey = `branding:logo:display-v1:${input.orgId}`;
  if (input.useCache !== false && upstashRedis) {
    const cached = await upstashRedis.get(cacheKey);
    if (typeof cached === "string" && cached.length > 0) {
      return cached;
    }
  }

  const photo = await getPhotoStorageRecord({
    photoId: input.logoPhotoId,
    orgId: input.orgId,
  });

  if (!photo) {
    return null;
  }

  const signedUrl = await displayPhotoUrl(photo);
  if (!signedUrl || photo.imageDataUrl) return signedUrl;

  if (input.useCache !== false && upstashRedis) {
    await upstashRedis.set(cacheKey, signedUrl, { ex: 55 });
  }

  return signedUrl;
}

export async function resolveOrganizationLogoUrlBestEffort(
  input: ResolveOrganizationLogoUrlInput,
): Promise<string | null> {
  try {
    return await resolveOrganizationLogoUrl({
      ...input,
      // Avoid blocking page renders on remote cache round-trips for invoice/detail style pages.
      useCache: input.useCache ?? false,
    });
  } catch (error) {
    console.error("Failed to resolve organization logo URL. Continuing without logo.", {
      orgId: input.orgId,
      logoPhotoId: input.logoPhotoId || null,
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
}
