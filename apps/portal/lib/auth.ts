import { randomUUID } from "node:crypto";
import type { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import { ensureCredentialLoginAllowed, getClientIpFromHeaders } from "./auth-rate-limit";
import { accountVersion, isCurrentSession } from "./auth-session";
import { normalizeEnvValue } from "./env";
import { verifyPassword } from "./passwords";
import { prisma } from "./prisma";
import { checkSlidingWindowLimit } from "./rate-limit";

const accountFields = {
  id: true, name: true, email: true, role: true, orgId: true, passwordHash: true, mustChangePassword: true,
} as const;

// Accounts are provisioned through the invitation flow. Credentials + JWT
// sessions do not need an adapter that can create users during sign-in.
export const authOptions: NextAuthOptions = {
  secret: normalizeEnvValue(process.env.NEXTAUTH_SECRET),
  session: { strategy: "jwt" },
  pages: { signIn: "/login", error: "/login" },
  providers: [
    CredentialsProvider({
      name: "Email + Password",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials, req) {
        const email = typeof credentials?.email === "string" ? credentials.email.trim().toLowerCase() : "";
        const password = credentials?.password;
        if (!email || email.length > 254 || typeof password !== "string" || !password) return null;

        const rateLimit = await ensureCredentialLoginAllowed({
          email,
          ip: getClientIpFromHeaders(req),
          checker: checkSlidingWindowLimit,
        });
        if (!rateLimit.ok) return null;

        const user = await prisma.user.findUnique({ where: { email }, select: accountFields });
        if (!user?.passwordHash || !(await verifyPassword(password, user.passwordHash))) return null;

        return {
          id: user.id,
          name: user.name,
          email: user.email,
          accountVersion: accountVersion(user),
        };
      },
    }),
  ],
  events: {
    async signOut({ token }) {
      if (!token?.loginId || !process.env.WEB_PUSH_VAPID_KEYS) return;
      try {
        const { endPushLogin } = await import("./push-store");
        await endPushLogin(token.loginId);
      } catch {
        console.warn("Push cleanup unavailable during sign-out.");
      }
    },
  },
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.accountVersion = "accountVersion" in user ? user.accountVersion : undefined;
        token.loginId = randomUUID();
      }
      const account = token.sub
        ? await prisma.user.findUnique({ where: { id: token.sub }, select: accountFields })
        : null;
      if (!account || !isCurrentSession(account, token.accountVersion)) {
        // NextAuth discards the cookie and returns no session on JWT failure.
        throw new Error("Sign in again.");
      }
      token.name = account.name;
      token.email = account.email;
      token.role = account.role;
      token.orgId = account.orgId;
      token.mustChangePassword = account.mustChangePassword;
      return token;
    },
    async session({ session, token }) {
      session.user.id = token.sub;
      session.user.name = token.name;
      session.user.email = token.email;
      session.user.mustChangePassword = token.mustChangePassword;
      if (!token.mustChangePassword) {
        session.user.role = token.role;
        session.user.defaultOrgId = token.orgId ?? null;
        session.user.orgId = token.orgId ?? null;
        if (token.role === "INTERNAL") session.user.loginId = token.loginId;
      }
      return session;
    },
  },
};
