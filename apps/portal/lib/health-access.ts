import "server-only";
import { getServerSession } from "next-auth";
import { authOptions } from "./auth";
import { prisma } from "./prisma";

export const healthResponse = (data: object, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });

export const healthError = (status: number) => healthResponse({ ok: false }, status);

export async function healthOperator() {
  const user = (await getServerSession(authOptions))?.user;
  if (!user?.id || user.mustChangePassword) return null;
  const current = await prisma.user.findUnique({
    where: { id: user.id }, select: { id: true, role: true, mustChangePassword: true },
  });
  return current?.role === "INTERNAL" && !current.mustChangePassword ? current.id : null;
}
