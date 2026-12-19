import { decode } from "next-auth/jwt";

export const VAULT_COOKIE = "tg_admin_vault_v2";
export const VAULT_SECONDS = 30 * 60;
export const vaultCookieOptions = {
  httpOnly: true,
  sameSite: "strict",
  secure: process.env.NODE_ENV === "production",
  // The page and the /api/admin handlers must see the same cookie.
  path: "/",
} as const;

export async function isVaultUnlocked(
  token: string | undefined,
  secret: string | undefined,
  userId: string | undefined,
  loginId: string | undefined,
): Promise<boolean> {
  if (!token || !secret || !userId || !loginId) return false;
  try {
    const payload = await decode({ token, secret, salt: "admin-vault" });
    return payload?.sub === userId && payload.loginId === loginId && payload.unlocked === true;
  } catch {
    // Expired or malformed cookies should take the user back to the unlock form.
    return false;
  }
}
