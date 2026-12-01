import { NextResponse } from "next/server";
import { AppApiError } from "@/lib/app-api-permissions";
import { declineEstimateShare } from "@/lib/estimate-share-store";
import { capturePortalError } from "@/lib/telemetry";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{
    token: string;
  }>;
};

type DecisionPayload = {
  customerName?: unknown;
  note?: unknown;
};

export async function POST(req: Request, props: RouteContext) {
  const params = await props.params;
  try {
    const payload = (await req.json().catch(() => null)) as DecisionPayload | null;
    const estimate = await declineEstimateShare({
      token: params.token,
      decisionName: payload?.customerName,
      decisionNote: payload?.note,
    });
    return NextResponse.json({
      ok: true,
      estimate,
    });
  } catch (error) {
    if (error instanceof AppApiError && error.status >= 400 && error.status < 500) {
      return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    }

    const message = "Failed to decline estimate.";
    await capturePortalError(new Error(message), { route: "POST /api/estimate-share/[token]/decline" });
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
