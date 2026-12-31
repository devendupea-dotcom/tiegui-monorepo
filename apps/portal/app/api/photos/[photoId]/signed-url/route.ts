import { displayPhotoUrl } from "@/lib/photo-publication";
import { NextResponse } from "next/server";
import {
  AppApiError,
  assertCanReadStoredPhoto,
  requireAppApiActor,
} from "@/lib/app-api-permissions";
import { getPhotoStorageRecord } from "@/lib/photo-storage";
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

    const url = await displayPhotoUrl(photo);
    return NextResponse.json({ ok: true, url }, privateResponse);
  } catch (error) {
    if (error instanceof AppApiError) {
      return NextResponse.json(
        { ok: false, error: error.message },
        { ...privateResponse, status: error.status },
      );
    }

    return NextResponse.json(
      { ok: false, error: "Failed to sign photo URL." },
      { ...privateResponse, status: 500 },
    );
  }
}
