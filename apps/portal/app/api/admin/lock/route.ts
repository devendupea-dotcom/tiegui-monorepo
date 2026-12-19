import { VAULT_COOKIE, vaultCookieOptions } from "@/lib/admin-vault";
import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";

export async function POST() {
  const session = await getServerSession(authOptions);
  const requesterRole = session?.user?.role;
  if (!session?.user?.email || !session.user.id || !session.user.loginId || requesterRole !== "INTERNAL") {
    return NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 });
  }

  const response = NextResponse.json({ ok: true });
  response.cookies.set(VAULT_COOKIE, "", {
    ...vaultCookieOptions,
    maxAge: 0,
  });
  // Retire the previous page-only cookie during the transition.
  response.cookies.set("tg_admin_vault", "", { ...vaultCookieOptions, path: "/admin", maxAge: 0 });
  return response;
}
