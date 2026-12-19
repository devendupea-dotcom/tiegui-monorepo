import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { createResetToken } from "@/lib/tokens";
import { sendEmail } from "@/lib/mailer";
import { getAccountOrigin } from "@/lib/account-origin";
import { isVaultUnlocked, VAULT_COOKIE } from "@/lib/admin-vault";
import { normalizeEnvValue } from "@/lib/env";
import { cookies } from "next/headers";
import { createProvisionedPortalUser } from "@/lib/user-provisioning";

export async function POST(req: Request) {
  const session = await getServerSession(authOptions);
  const requesterRole = session?.user?.role;
  if (!session?.user?.email || requesterRole !== "INTERNAL") {
    return NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 });
  }

  const vaultKey = normalizeEnvValue(process.env.ADMIN_VAULT_KEY);
  if (!vaultKey) {
    return NextResponse.json(
      { ok: false, error: "Admin vault is not configured (missing ADMIN_VAULT_KEY)." },
      { status: 500 },
    );
  }

  const vaultToken = (await cookies()).get(VAULT_COOKIE)?.value;
  if (!(await isVaultUnlocked(vaultToken, vaultKey, session.user.id, session.user.loginId))) {
    return NextResponse.json({ ok: false, error: "Admin vault is locked. Unlock it first." }, { status: 403 });
  }
  const baseUrl = getAccountOrigin();
  if (!baseUrl) {
    return NextResponse.json({ ok: false, error: "Account setup is unavailable." }, { status: 503 });
  }

  let email = "";
  let role: "CLIENT" | "INTERNAL" = "CLIENT";
  let orgId: string | null = null;
  let sendWelcomeEmail = true;
  let name: string | null = null;
  try {
    const body = (await req.json()) as {
      email?: unknown;
      role?: unknown;
      orgId?: unknown;
      sendEmail?: unknown;
      name?: unknown;
    };
    email = typeof body.email === "string" ? body.email : "";
    role = body.role === "INTERNAL" ? "INTERNAL" : "CLIENT";
    orgId = typeof body.orgId === "string" ? body.orgId : null;
    sendWelcomeEmail = typeof body.sendEmail === "boolean" ? body.sendEmail : sendWelcomeEmail;
    name = typeof body.name === "string" && body.name.trim().length > 0 ? body.name.trim() : null;
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid request" }, { status: 400 });
  }

  const normalizedEmail = email.trim().toLowerCase();
  if (normalizedEmail.length > 254 || !/^[^,;@\s]+@[^,;@\s]+$/.test(normalizedEmail)) {
    return NextResponse.json({ ok: false, error: "Enter a valid email." }, { status: 400 });
  }

  if (role === "CLIENT") {
    if (!orgId) {
      return NextResponse.json(
        { ok: false, error: "Client users must be assigned to an organization." },
        { status: 400 },
      );
    }

    const org = await prisma.organization.findUnique({
      where: { id: orgId },
      select: { id: true },
    });
    if (!org) {
      return NextResponse.json({ ok: false, error: "Invalid organization." }, { status: 400 });
    }
  }

  const existing = await prisma.user.findUnique({
    where: { email: normalizedEmail },
    select: { id: true },
  });
  if (existing) {
    return NextResponse.json({ ok: false, error: "User already exists." }, { status: 409 });
  }

  const { token, tokenHash } = createResetToken();
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
  const user = await prisma.$transaction(async (tx) => {
    const createdUser = await createProvisionedPortalUser({
      tx,
      email: normalizedEmail,
      name,
      role,
      orgId,
    });

    await tx.passwordResetToken.create({
      data: {
        tokenHash,
        userId: createdUser.id,
        expiresAt,
      },
    });

    return {
      id: createdUser.id,
      email: createdUser.email,
    };
  });

  const setupUrl = `${baseUrl}/reset-password?token=${encodeURIComponent(token)}`;

  if (sendWelcomeEmail) {
    try {
      await sendEmail({
        to: user.email,
        subject: "Set up your portal password",
        text: `You now have access to the TieGui Portal.\n\nSet your password here:\n${setupUrl}\n\nThis link expires in 60 minutes.\n\nAfter setting your password, you can sign in at:\n${baseUrl}/login`,
      });
    } catch {
      console.error("Account setup email could not be sent.");
    }
  }

  return NextResponse.json({ ok: true, user, ...(sendWelcomeEmail ? {} : { setupUrl }) });
}
