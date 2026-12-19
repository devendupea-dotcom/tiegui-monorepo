"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { navIcons } from "./client-portal-nav";
import { isBuilderWorkspace, resolvePortalNavSections } from "@/lib/portal-navigation";
import { buildWorkspaceHref, isWorkspaceNavActive, workspaceNavigationContext } from "@/lib/workspace-tools";

function isEditingText(element: Element | null): boolean {
  if (!(element instanceof HTMLElement)) return false;
  if (element.isContentEditable) return true;
  if (element instanceof HTMLTextAreaElement) return !element.readOnly && !element.disabled;
  return element instanceof HTMLInputElement &&
    !element.readOnly &&
    !element.disabled &&
    ["text", "search", "email", "url", "tel", "password", "number"].includes(element.type);
}

function useSoftwareKeyboardOpen() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const viewport = window.visualViewport;
    const phoneLayout = window.matchMedia("(max-width: 980px)");
    if (!viewport) return;

    let frame = 0;
    let lastWidth = window.innerWidth;
    let restingHeight = window.innerHeight;
    let keyboardWasOpen = false;

    function update() {
      frame = 0;
      if (!viewport) return;

      const width = window.innerWidth;
      const editing = isEditingText(document.activeElement);
      if (Math.abs(width - lastWidth) > 24) {
        lastWidth = width;
        restingHeight = window.innerHeight;
        keyboardWasOpen = false;
      }
      if (!phoneLayout.matches || Math.abs(viewport.scale - 1) > 0.02) {
        keyboardWasOpen = false;
        setOpen(false);
        return;
      }

      if (!editing && !keyboardWasOpen) {
        restingHeight = Math.max(restingHeight, viewport.height, window.innerHeight);
      }
      // The browser toolbar also resizes the visual viewport. Only react to
      // a keyboard-sized change while editing and wait for it to recover on blur.
      const heightLoss = Math.max(restingHeight, window.innerHeight) - viewport.height;
      keyboardWasOpen = (editing || keyboardWasOpen) && heightLoss >= (keyboardWasOpen ? 100 : 150);
      setOpen(keyboardWasOpen);
    }

    function queue() {
      if (!frame) frame = window.requestAnimationFrame(update);
    }

    viewport.addEventListener("resize", queue);
    window.addEventListener("resize", queue);
    document.addEventListener("focusin", queue);
    document.addEventListener("focusout", queue);
    queue();
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      viewport.removeEventListener("resize", queue);
      window.removeEventListener("resize", queue);
      document.removeEventListener("focusin", queue);
      document.removeEventListener("focusout", queue);
    };
  }, []);
  return open;
}

export default function MobileActionBar({
  defaultOrgId, internalUser, portalVertical, expanded, onMore,
}: {
  defaultOrgId?: string | null;
  internalUser: boolean;
  portalVertical?: string | null;
  expanded: boolean;
  onMore: () => void;
}) {
  const t = useTranslations("appNav");
  const keyboardOpen = useSoftwareKeyboardOpen();
  const pathname = usePathname();
  const context = workspaceNavigationContext(useSearchParams(), defaultOrgId);
  const builder = isBuilderWorkspace({ internalUser, portalVertical });
  const links = resolvePortalNavSections({ internalUser, portalVertical, orgId: context.orgId })
    .flatMap((section) => section.links);
  const tabs = ["today", "inbox", "calendar", "jobs"].flatMap((id) => links.filter((link) => link.id === id));
  const inMore = !tabs.some((link) => isWorkspaceNavActive(link.href, pathname));

  return (
    <nav className="mobile-action-bar" data-keyboard-open={keyboardOpen ? "true" : undefined} aria-label={t("navigationLabel")}>
      {tabs.map((link) => (
        <Link key={link.id} href={buildWorkspaceHref(link.href, context)} prefetch={false}
          aria-current={isWorkspaceNavActive(link.href, pathname) ? "page" : undefined}>
          {navIcons[link.id]}
          {t(builder && link.builderLabelKey ? link.builderLabelKey : link.labelKey)}
        </Link>
      ))}
      <button type="button" className="mobile-portal-menu-btn" aria-expanded={expanded}
        data-active={inMore || undefined} aria-haspopup="dialog"
        onClick={(event) => {
          event.currentTarget.focus({ preventScroll: true });
          onMore();
        }}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z" />
        </svg>
        {t("more")}
      </button>
    </nav>
  );
}
