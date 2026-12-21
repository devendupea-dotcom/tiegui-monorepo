import { changePassword } from "@/lib/password-reset";
import { passwordSuccessWithTour } from "@/lib/tour-invitation";
import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { hashPassword, isValidPassword } from "@/lib/passwords";
import { PASSWORD_POLICY_MESSAGE } from "@/lib/password-policy";

export async function POST(req: Request) {
  const session = await getServerSession(authOptions);
  const userId = session?.user?.id;
  if (!userId || !session?.user?.mustChangePassword) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  let password = "";
  try {
    const body = (await req.json()) as { password?: unknown };
    password = typeof body.password === "string" ? body.password : "";
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid request" }, { status: 400 });
  }

  if (!isValidPassword(password)) {
    return NextResponse.json({ ok: false, error: PASSWORD_POLICY_MESSAGE }, { status: 400 });
  }

  const passwordHash = await hashPassword(password);
  const changed = await prisma.$transaction((tx) => changePassword(tx, userId, passwordHash));
  if (!changed) {
    return NextResponse.json({ ok: false, error: "Sign in again." }, { status: 403 });
  }
  return passwordSuccessWithTour(req, userId);
}
