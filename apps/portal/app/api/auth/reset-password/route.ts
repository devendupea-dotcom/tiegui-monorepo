import { changePassword, InvalidResetLink } from "@/lib/password-reset";
import { passwordSuccessWithTour } from "@/lib/tour-invitation";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { hashToken } from "@/lib/tokens";
import { hashPassword, isValidPassword } from "@/lib/passwords";
import { PASSWORD_POLICY_MESSAGE } from "@/lib/password-policy";

export async function POST(req: Request) {
  let token = "";
  let password = "";
  try {
    const body = (await req.json()) as { token?: unknown; password?: unknown };
    token = typeof body.token === "string" ? body.token : "";
    password = typeof body.password === "string" ? body.password : "";
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid request" }, { status: 400 });
  }

  if (!/^[a-f0-9]{64}$/.test(token)) {
    return NextResponse.json({ ok: false, error: "Invalid token or password" }, { status: 400 });
  }
  if (!isValidPassword(password)) {
    return NextResponse.json({ ok: false, error: PASSWORD_POLICY_MESSAGE }, { status: 400 });
  }

  const tokenHash = hashToken(token);
  const record = await prisma.passwordResetToken.findUnique({
    where: { tokenHash },
    select: { id: true, userId: true, expiresAt: true, usedAt: true },
  });

  const now = new Date();
  if (!record || record.usedAt || record.expiresAt <= now) {
    return NextResponse.json({ ok: false, error: "This reset link is invalid or expired." }, { status: 400 });
  }

  const passwordHash = await hashPassword(password);

  try {
    const changed = await prisma.$transaction((tx) => changePassword(tx, record.userId, passwordHash, record.id));
    if (!changed) throw new InvalidResetLink();
  } catch (error) {
    if (!(error instanceof InvalidResetLink)) throw error;
    return NextResponse.json({ ok: false, error: "This reset link is invalid or expired." }, { status: 400 });
  }
  return passwordSuccessWithTour(req, record.userId);
}
