"use client";

import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import WorkspaceLink from "./_components/workspace-link";
import LogoutButton from "./logout-button";
import styles from "./workspace-account.module.css";

const paths = {
  profile: "M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1",
  hq: "M20 12H4m7-7-7 7 7 7",
  settings: "M4 7h7m4 0h5M4 17h3m4 0h9M15 7a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM11 17a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z",
  next: "m10 7 5 5-5 5",
};

function Icon({ name }: { name: keyof typeof paths }) {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>;
}

type AccountProps = {
  name: string;
  email?: string | null;
  internal?: boolean;
  defaultOrgId?: string | null;
  endeavor: boolean;
  closeMenu?: () => void;
};

export default function WorkspaceAccount({ name, email, internal, defaultOrgId, endeavor, closeMenu }: AccountProps) {
  const t = useTranslations("portalLayout");
  const spanish = useLocale().startsWith("es");
  return (
    <section className={styles.account} aria-label={t("signedInAs")}>
      <div className={styles.identity}>
        <span className={styles.person}><Icon name="profile" /></span>
        <div>
          <strong title={name}>{name}</strong>
          {email && <span title={email} dir="auto">{email}</span>}
        </div>
      </div>
      {internal && (
        <Link href="/hq" prefetch={false} onClick={closeMenu} aria-label={t("openHq")}>
          <Icon name="hq" />{spanish ? "Volver a HQ" : "Back to HQ"}
        </Link>
      )}
      <WorkspaceLink href="/app/settings" defaultOrgId={defaultOrgId} prefetch={false} onClick={closeMenu}
        aria-label={t(internal ? "internalWorkspaceSettings" : "workspaceSettings")}>
        <Icon name="settings" />
        <span>{spanish ? "Configuración" : "Settings"}</span>
        <Icon name="next" />
      </WorkspaceLink>
      <LogoutButton label={spanish ? "Cerrar sesión" : "Sign out"} returnTo={endeavor ? "/login?workspace=endeavor" : undefined} />
    </section>
  );
}
