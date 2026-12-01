import { NextResponse } from "next/server";
import { GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import {
  AppApiError,
  assertCanReadStoredPhoto,
  requireAppApiActor,
} from "@/lib/app-api-permissions";
import { getPhotoStorageRecord } from "@/lib/photo-storage";
import { isR2Configured, requireR2 } from "@/lib/r2";
import { checkSlidingWindowLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";

// Responses carry private images or short-lived credentials to private objects.
const privateResponse = { headers: { "Cache-Control": "private, no-store" } };

type RouteContext = {
  params: Promise<{ photoId: string }>;
};

export async function GET(_req: Request, props: RouteContext) {
  const params = await props.params;
  try {
    const actor = await requireAppApiActor();

    const rate = await checkSlidingWindowLimit({
      identifier: actor.id,
      prefix: "rl:photos:signed-url",
      limit: 120,
      windowSeconds: 60,
    });

    if (!rate.ok) {
      return NextResponse.json(
        { ok: false, error: "Too many requests. Try again shortly." },
        {
          status: 429,
          headers: {
            ...privateResponse.headers,
            "Retry-After": String(rate.retryAfterSeconds),
          },
        },
      );
    }

    const photo = await getPhotoStorageRecord({ photoId: params.photoId });

    if (!photo) {
      throw new AppApiError("Photo not found.", 404);
    }

    await assertCanReadStoredPhoto({ actor, orgId: photo.orgId, photoId: photo.id });

    if (photo.imageDataUrl) {
      return NextResponse.json(
        { ok: true, url: photo.imageDataUrl },
        privateResponse,
      );
    }

    if (!isR2Configured()) {
      return NextResponse.json({ ok: true, url: null }, privateResponse);
    }

    const { r2, bucket } = requireR2();
    const url = await getSignedUrl(
      r2,
      new GetObjectCommand({
        Bucket: bucket,
        Key: photo.key,
      }),
      { expiresIn: 60 },
    );

    return NextResponse.json({ ok: true, url }, privateResponse);
  } catch (error) {
    if (error instanceof AppApiError) {
      return NextResponse.json(
        { ok: false, error: error.message },
        { ...privateResponse, status: error.status },
      );
    }

    const message =
      error instanceof Error ? error.message : "Failed to sign photo URL.";
    return NextResponse.json(
      { ok: false, error: message },
      { ...privateResponse, status: 500 },
    );
  }
}
