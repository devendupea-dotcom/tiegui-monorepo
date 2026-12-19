import "server-only";
import { NextResponse } from "next/server";
import { AppApiError } from "@/lib/app-api-permissions";
import { checkSlidingWindowLimit } from "@/lib/rate-limit";
import { digestContractValue } from "@/lib/invoice-contract-store";

export const contractResponseHeaders = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
  "X-Content-Type-Options": "nosniff",
};
export function contractJson(value: unknown, status = 200) {
  return NextResponse.json(value, { status, headers: contractResponseHeaders });
}
export function contractApiError(error: unknown) {
  if (error instanceof AppApiError)
    return contractJson({ ok: false, error: error.message }, error.status);
  console.error("[invoice-contracts] request failed", {
    type: error instanceof Error ? error.name : "UnknownError",
  });
  return contractJson(
    {
      ok: false,
      error: "Contracts couldn't be loaded or saved. Please try again.",
    },
    500,
  );
}
export async function limitPublicContractRequest(
  req: Request,
  token: string,
  signing = false,
) {
  const ip =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const limit = await checkSlidingWindowLimit({
    identifier: digestContractValue(`${ip}:${token}`),
    prefix: signing ? "rl:contract:sign" : "rl:contract:read",
    limit: signing ? 6 : 60,
    windowSeconds: 60,
  });
  if (!limit.ok)
    throw new AppApiError(
      "Too many attempts. Please wait a minute and try again.",
      429,
    );
  return ip;
}
