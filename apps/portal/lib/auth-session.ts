import type { Role } from "@prisma/client";
import { hashToken } from "./tokens";

type Account = {
  id: string;
  email: string;
  passwordHash: string | null;
  role: Role;
  orgId: string | null;
  mustChangePassword: boolean;
};

// Only the encrypted server token carries this version. A password or access
// change invalidates existing sessions without keeping a second credential.
export function accountVersion(user: Account): string | null {
  if (!user.passwordHash) return null;
  return hashToken(JSON.stringify([user.id, user.email, user.passwordHash, user.role, user.orgId, user.mustChangePassword]));
}

export function isCurrentSession(user: Account | null, version: unknown): boolean {
  return user !== null && typeof version === "string" && version === accountVersion(user);
}
