import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { normalizeEnvValue } from "@/lib/env";
import { cookies } from "next/headers";
import { isVaultUnlocked, VAULT_COOKIE } from "@/lib/admin-vault";
import UnlockForm from "./unlock-form";

export const dynamic = "force-dynamic";

export default async function AdminUnlockPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) redirect("/login?next=/admin/unlock");

  if (session.user.role !== "INTERNAL") redirect("/app");

  const vaultKey = normalizeEnvValue(process.env.ADMIN_VAULT_KEY);
  if (!vaultKey) {
    return (
      <main className="page auth-surface">
        <section className="auth-card">
          <h1>Admin vault not configured</h1>
          <p className="muted">
            Set <code>ADMIN_VAULT_KEY</code> in your environment variables to enable admin access.
          </p>
        </section>
      </main>
    );
  }

  const vaultToken = (await cookies()).get(VAULT_COOKIE)?.value;
  if (await isVaultUnlocked(vaultToken, vaultKey, session.user.id, session.user.loginId)) {
    redirect("/admin");
  }

  return (
    <main className="page auth-surface">
      <section className="auth-card">
        <h1>Unlock Admin</h1>
        <p className="muted">Enter the admin vault key to access admin tools.</p>
        <UnlockForm />
      </section>
    </main>
  );
}
