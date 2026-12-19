import type { Prisma } from "@prisma/client";

type PasswordTx = Pick<Prisma.TransactionClient, "user" | "passwordResetToken">;

export async function changePassword(
  tx: PasswordTx,
  userId: string,
  passwordHash: string,
  resetId?: string,
): Promise<boolean> {
  // Serialize changes for one account, including requests using different links.
  // Checking the link after the lock also covers expiry while hashing or waiting.
  const account = await tx.user.updateMany({
    where: { id: userId, ...(resetId ? {} : { mustChangePassword: true }) },
    data: { passwordHash, mustChangePassword: false },
  });
  if (!account.count) return false;

  const now = new Date();
  if (resetId) {
    const claim = await tx.passwordResetToken.updateMany({
      where: { id: resetId, userId, usedAt: null, expiresAt: { gt: now } },
      data: { usedAt: now },
    });
    if (claim.count !== 1) throw new InvalidResetLink();
  }
  await tx.passwordResetToken.updateMany({
    where: { userId, usedAt: null },
    data: { usedAt: now },
  });
  return true;
}

export class InvalidResetLink extends Error {}
