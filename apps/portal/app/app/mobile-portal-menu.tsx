"use client";

import WorkspaceBrandLink from "./_components/workspace-brand-link";
import type { EndeavorPortalBrand } from "@/lib/endeavor-portal";
import Link from "next/link";
import type { CalendarAccessRole } from "@prisma/client";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useLocale, useTranslations } from "next-intl";
import { trapDialogFocus } from "@/lib/dialog-focus";
import MobileActionBar from "./mobile-action-bar";
import ClientPortalNav from "./client-portal-nav";
import LocaleToggle from "./locale-toggle";
import LogoutButton from "./logout-button";
import WorkspaceLink from "./_components/workspace-link";

// The installed app already owns a persistent native tab bar. This is a
// presentation hint only, never a permission or authentication signal.
function hasNativeTabs() {
  const host = window as Window & { ReactNativeWebView?: { postMessage?: unknown } };
  return typeof host.ReactNativeWebView?.postMessage === "function";
}
function observeNativeTabs(refresh: () => void) {
  window.addEventListener("pageshow", refresh);
  return () => window.removeEventListener("pageshow", refresh);
}

type MobilePortalMenuProps = {
  calendarAccessRole: CalendarAccessRole;
  defaultOrgId?: string | null;
  displayName: string;
  email?: string | null;
  internalUser?: boolean;
  portalVertical?: string | null;
  endeavorBrand?: EndeavorPortalBrand | null;
  endeavorOrgId: string | null;
  previewBrand?: (EndeavorPortalBrand & { orgId: string }) | null;
};

export default function MobilePortalMenu({
  calendarAccessRole,
  defaultOrgId,
  displayName,
  email,
  internalUser = false,
  portalVertical,
  endeavorBrand,
  endeavorOrgId,
  previewBrand,
}: MobilePortalMenuProps) {
  const t = useTranslations("portalLayout");
  const locale = useLocale();
  const nativeTabs = useSyncExternalStore(observeNativeTabs, hasNativeTabs, () => false);
  const [open, setOpen] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  const brandTitle = t(internalUser ? "internalBrandTitle" : "brandTitle");
  const brandSubtitle = internalUser
    ? t("internalBrandSubtitle")
    : t("brandSubtitle");
  const brandDescription = internalUser
    ? t("internalBrandDescription")
    : t("brandDescription");
  const workspaceSettingsLabel = internalUser
    ? t("internalWorkspaceSettings")
    : t("workspaceSettings");

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!open || !dialog) return;
    const previousFocus =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    dialog.showModal();
    closeButtonRef.current?.focus();
    const mobileLayout = window.matchMedia("(max-width: 980px)");
    const closeOnDesktop = () => {
      if (!mobileLayout.matches) setOpen(false);
    };
    mobileLayout.addEventListener("change", closeOnDesktop);
    document.body.classList.add("mobile-portal-menu-open");
    return () => {
      mobileLayout.removeEventListener("change", closeOnDesktop);
      dialog.close();
      document.body.classList.remove("mobile-portal-menu-open");
      if (previousFocus?.isConnected)
        previousFocus.focus({ preventScroll: true });
    };
  }, [open]);

  return (
    <>
      <header className="mobile-portal-bar">
        {(endeavorBrand || nativeTabs) && <button
          type="button"
          className="mobile-portal-menu-btn"
          aria-label={t("openNavigation")}
          aria-expanded={open}
          onClick={(event) => {
            // WebKit doesn't focus a tapped button before the dialog opens.
            event.currentTarget.focus({ preventScroll: true });
            setOpen(true);
          }}
        >
          <span />
          <span />
          <span />
        </button>}
        <WorkspaceBrandLink compact defaultOrgId={defaultOrgId} staffBrand={endeavorBrand} preview={previewBrand} title={brandTitle} />
        {endeavorBrand && <LocaleToggle fullNames />}
      </header>
      {!endeavorBrand && !nativeTabs && (
        <MobileActionBar
          defaultOrgId={defaultOrgId}
          internalUser={internalUser}
          portalVertical={portalVertical}
          expanded={open}
          onMore={() => setOpen(true)}
        />
      )}

      {open ? (
        <dialog
          ref={dialogRef}
          className="mobile-portal-drawer"
          onKeyDown={(event) => {
            trapDialogFocus(event);
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              setOpen(false);
            }
          }}
          aria-label={t("openNavigation")}
          onCancel={() => setOpen(false)}
          style={{
            margin: 0,
            padding: 0,
            border: 0,
            width: "100%",
            height: "100%",
            maxWidth: "none",
            maxHeight: "none",
            background: "transparent",
            color: "inherit",
          }}
        >
          <button
            type="button"
            className="mobile-portal-drawer-backdrop"
            tabIndex={-1}
            aria-label={t("closeNavigation")}
            onClick={() => setOpen(false)}
          />
          <aside className="mobile-portal-drawer-card">
            <div className="mobile-portal-drawer-head">
              <div className="portal-brand">
                <WorkspaceBrandLink
                  defaultOrgId={defaultOrgId}
                  staffBrand={endeavorBrand}
                  preview={previewBrand}
                  title={brandTitle}
                  subtitle={brandSubtitle}
                  description={brandDescription}
                  onClick={() => setOpen(false)}
                />
              </div>
              <button
                type="button"
                className="mobile-portal-close-btn"
                ref={closeButtonRef}
                aria-label={t("closeNavigation")}
                onClick={() => setOpen(false)}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M6 6l12 12M18 6 6 18" />
                </svg>
              </button>
            </div>

            <div
              onClick={(event) => {
                const target = event.target;
                if (target instanceof Element && target.closest("a")) {
                  setOpen(false);
                }
              }}
            >
              <ClientPortalNav
                showAll
                calendarAccessRole={calendarAccessRole}
                defaultOrgId={defaultOrgId}
                internalUser={internalUser}
                portalVertical={portalVertical}
                endeavorWorkspace={Boolean(endeavorBrand)}
                endeavorOrgId={endeavorOrgId}
              />
            </div>

            <section className="portal-profile">
              <p className="portal-profile-label">{t("signedInAs")}</p>
              <p className="portal-profile-name">{displayName}</p>
              <p className="portal-profile-email">{email || ""}</p>
            </section>

            {internalUser ? (
              <section className="portal-profile">
                <p className="portal-profile-label">{t("internalPreview")}</p>
                <Link
                  className="portal-side-link"
                  href="/hq"
                  prefetch={false}
                  onClick={() => setOpen(false)}
                >
                  {t("openHq")}
                </Link>
              </section>
            ) : null}

            <section className="portal-profile">
              <WorkspaceLink
                className="portal-side-link"
                href="/app/settings"
                defaultOrgId={defaultOrgId}
                prefetch={false}
                onClick={() => setOpen(false)}
              >
                {workspaceSettingsLabel}
              </WorkspaceLink>
              <LogoutButton label={locale === "es" ? "Cerrar sesión" : "Log Out"} returnTo={endeavorBrand ? "/login?workspace=endeavor" : undefined} />
            </section>
          </aside>
        </dialog>
      ) : null}
    </>
  );
}
