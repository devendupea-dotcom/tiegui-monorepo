import { NextResponse } from "next/server";
import { AppApiError } from "@/lib/app-api-permissions";
import { getEstimateShareByToken } from "@/lib/estimate-share-store";
import { capturePortalError } from "@/lib/telemetry";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{
    token: string;
  }>;
};

export async function GET(_: Request, props: RouteContext) {
  const params = await props.params;
  try {
    const estimate = await getEstimateShareByToken(params.token);
    return NextResponse.json({
      ok: true,
      estimate,
    });
  } catch (error) {
    if (error instanceof AppApiError && error.status >= 400 && error.status < 500) {
      return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    }

    const message = "Failed to load estimate link.";
    await capturePortalError(new Error(message), { route: "GET /api/estimate-share/[token]" });
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
