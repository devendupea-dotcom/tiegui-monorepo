import "server-only";

import { createHash } from "node:crypto";
import {
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import sharp from "sharp";
import { checked, format } from "../../../scripts/photo-privacy/guard.cjs";
import { getPhotoStorageRecord } from "@/lib/photo-storage";
import { isR2Configured, requireR2 } from "@/lib/r2";

const maximum = 12 * 1024 * 1024;
const cacheControl = "private, no-store";
const version = "photo-display-v1";
type Source = { key?: string | null; imageDataUrl?: string | null };
type Storage = ReturnType<typeof requireR2>;
const timeout = () => ({ abortSignal: AbortSignal.timeout(12_000) });

// The bytes determine the type. Never trust the extension, browser or object metadata.
export async function displayImage(bytes: Buffer) {
  if (!bytes.length || bytes.length > maximum)
    throw Error("Invalid photo size");
  const kind = format(bytes);
  if (kind !== "jpeg" && kind !== "png" && kind !== "webp" && kind !== "heif") {
    throw Error("Unsupported photo");
  }
  // Sharp must decode the entire image. GPS-bearing or undecodable HEIF is held.
  const body = await checked(bytes);
  const mime =
    kind === "heif"
      ? /avif|avis/.test(body.toString("latin1", 8, 32))
        ? "image/avif"
        : "image/heif"
      : "image/" + kind;
  return { body, mime };
}

async function inlineImage(value: string) {
  if (value.length > 4 * Math.ceil(maximum / 3) + 80)
    throw Error("Oversize inline image");
  const match = /^data:image\/[a-z0-9.+-]+;base64,([a-z0-9+/]+={0,2})$/i.exec(
    value,
  );
  if (!match?.[1]) throw Error("Invalid inline image");
  const bytes = Buffer.from(match[1], "base64");
  if (bytes.toString("base64") !== match[1]) throw Error("Invalid encoding");
  return displayImage(bytes);
}

async function readOriginal(storage: Storage, key: string, etag?: string) {
  // A presigned PUT does not constrain actual length. Read at most limit + 1.
  const object = await storage.r2.send(
    new GetObjectCommand({
      Bucket: storage.bucket,
      Key: key,
      IfMatch: etag,
      Range: "bytes=0-" + maximum,
    }),
    timeout(),
  );
  if (!object.Body) throw Error("Empty photo");
  const bytes = Buffer.from(await object.Body.transformToByteArray());
  if (
    (object.ContentLength != null && object.ContentLength !== bytes.length) ||
    (object.ContentRange && !object.ContentRange.endsWith("/" + bytes.length))
  ) {
    throw Error("Incomplete photo");
  }
  return displayImage(bytes);
}

async function signedDisplayUrl(storage: Storage, key: string) {
  const { r2, bucket: Bucket } = storage;
  const original = await r2.send(
    new HeadObjectCommand({ Bucket, Key: key }),
    timeout(),
  );
  if (
    !original.ETag ||
    !original.ContentLength ||
    original.ContentLength > maximum
  ) {
    throw Error("Invalid stored image");
  }
  // Server-owned namespace. Upload grants can only target random original keys.
  // A repeated or late direct PUT cannot change a previously signed display copy.
  const fingerprint = createHash("sha256")
    .update(JSON.stringify([key, original.ETag]))
    .digest("hex");
  const Key = version + "/" + fingerprint;
  const existing = await r2
    .send(new HeadObjectCommand({ Bucket, Key }), timeout())
    .catch((err: unknown) => {
      if (
        (err as { $metadata?: { httpStatusCode?: number } })?.$metadata
          ?.httpStatusCode === 404
      )
        return null;
      throw err;
    });
  if (!existing) {
    const { body, mime } = await readOriginal(storage, key, original.ETag);
    await r2.send(
      new PutObjectCommand({
        Bucket,
        Key,
        Body: body,
        ContentType: mime,
        CacheControl: cacheControl,
        Metadata: { policy: version },
      }),
      timeout(),
    );
  } else if (existing.Metadata?.policy !== version || !existing.ContentLength) {
    throw Error("Unverified display copy");
  }
  return getSignedUrl(
    r2,
    new GetObjectCommand({ Bucket, Key, ResponseCacheControl: cacheControl }),
    { expiresIn: 60 },
  );
}

// Callers must scope the record first. A held image cannot break an invoice,
// expose an original as a fallback, or send decoder details to a client or log.
export async function displayPhotoUrl(source: Source): Promise<string | null> {
  try {
    if (source.imageDataUrl) {
      const { body, mime } = await inlineImage(source.imageDataUrl);
      return "data:" + mime + ";base64," + body.toString("base64");
    }
    if (!source.key || !isR2Configured()) return null;
    return await signedDisplayUrl(requireR2(), source.key);
  } catch {
    return null;
  }
}

// PDF renderers may copy a JPEG verbatim and ignore orientation. Decode the
// sanitized bytes into oriented, lossless RGB(A) for both email and download.
export async function invoiceLogo(input: {
  orgId: string;
  logoPhotoId?: string | null;
}) {
  if (!input.logoPhotoId) return null;
  try {
    const photo = await getPhotoStorageRecord({
      orgId: input.orgId,
      photoId: input.logoPhotoId,
    });
    if (!photo) return null;
    const image = photo.imageDataUrl
      ? await inlineImage(photo.imageDataUrl)
      : await readOriginal(requireR2(), photo.key);
    const data = await sharp(image.body, {
      failOn: "warning",
      limitInputPixels: 80_000_000,
    })
      .autoOrient()
      .png()
      .toBuffer();
    return { data, format: "png" as const };
  } catch {
    return null;
  }
}
