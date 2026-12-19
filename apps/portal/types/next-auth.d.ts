import type { Role } from "@prisma/client";
import "next-auth";
import "next-auth/jwt";

declare module "next-auth" {
  interface Session {
    user: {
      id?: string;
      loginId?: string;
      role?: Role;
      defaultOrgId?: string | null;
      orgId?: string | null;
      mustChangePassword?: boolean;
    } & DefaultSession["user"];
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    loginId?: string;
    role?: Role;
    defaultOrgId?: string | null;
    orgId?: string | null;
    mustChangePassword?: boolean;
  }
}
