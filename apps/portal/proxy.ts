import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { isVaultUnlocked, VAULT_COOKIE } from "./lib/admin-vault";
import { getToken } from "next-auth/jwt";
import { normalizeEnvValue } from "./lib/env";

type GetTokenRequest = NonNullable<Parameters<typeof getToken>[0]>["req"];

export async function proxy(req: NextRequest) {
  const pathname = req.nextUrl.pathname;
  const nextPath = `${pathname}${req.nextUrl.search}`;

  const token = await getToken({
    req: req as unknown as GetTokenRequest,
    secret: normalizeEnvValue(process.env.NEXTAUTH_SECRET),
  });

  // Not logged in → login
  if (!token?.sub || !token.loginId) {
    const loginUrl = new URL("/login", req.url);
    loginUrl.searchParams.set("next", nextPath);
    return NextResponse.redirect(loginUrl);
  }

  const role = token.role;
  const isInternal = role === "INTERNAL";

  // Force password reset
  if (token.mustChangePassword && pathname !== "/set-password") {
    return NextResponse.redirect(new URL("/set-password", req.url));
  }

  if (pathname === "/set-password") return NextResponse.next();

  // Internal users start in HQ.
  if (isInternal && !pathname.startsWith("/hq") && !pathname.startsWith("/admin")) {
    return NextResponse.redirect(new URL("/hq", req.url));
  }

  // Admin vault protection
  if (pathname.startsWith("/admin")) {
    if (!isInternal) {
      return NextResponse.redirect(new URL("/dashboard", req.url));
    }

    if (pathname === "/admin/unlock") return NextResponse.next();
    const unlocked = await isVaultUnlocked(
      req.cookies.get(VAULT_COOKIE)?.value,
      normalizeEnvValue(process.env.ADMIN_VAULT_KEY),
      token.sub,
      token.loginId,
    );
    if (!unlocked) {
      const unlockUrl = new URL("/admin/unlock", req.url);
      unlockUrl.searchParams.set("next", nextPath);
      return NextResponse.redirect(unlockUrl);
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/dashboard/:path*", "/hq/:path*", "/admin/:path*", "/set-password"],
};
