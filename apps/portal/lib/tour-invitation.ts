import { NextResponse } from "next/server";
import { hashToken } from "./tokens";

// A disposable UI hint for this account in this browser. Never an auth credential.
export function tourCookieName(userId: string) {
  return "tiegui-tour-" + hashToken("app-tour:" + userId).slice(0, 24);
}

export function passwordSuccessWithTour(req: Request, userId: string) {
  const response = NextResponse.json({ ok: true }, { headers: { "Cache-Control": "private, no-store" } });
  response.cookies.set(tourCookieName(userId), "1", {
    path: "/",
    sameSite: "lax",
    secure: new URL(req.url).protocol === "https:",
    maxAge: 24 * 60 * 60,
  });
  return response;
}
