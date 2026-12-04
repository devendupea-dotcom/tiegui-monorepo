"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useLocale } from "next-intl";
import { QUICK_ADD_LEAD_EVENT } from "@/lib/workspace-quick-add";

function withPortalQuery(path: string, orgId: string | null, mobileMode: boolean): string {
  if (!orgId && !mobileMode) {
    return path;
  }
  const target = new URL(path, "https://app.tieguisolutions.com");
  if (orgId) {
    target.searchParams.set("orgId", orgId);
  }
  if (mobileMode) {
    target.searchParams.set("mobile", "1");
  }
  const query = target.searchParams.toString();
  return query ? `${target.pathname}?${query}` : target.pathname;
}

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

export default function MobileActionBar() {
  const spanish = useLocale().startsWith("es");
  const keyboardOpen = useSoftwareKeyboardOpen();
  const searchParams = useSearchParams();
  const orgId = searchParams.get("orgId");
  const mobileMode = searchParams.get("mobile") === "1";

  const scheduleHref = withPortalQuery("/app/calendar?quickAction=schedule", orgId, mobileMode);
  const blockHref = withPortalQuery("/app/calendar?quickAction=block", orgId, mobileMode);

  return (
    <nav className="mobile-action-bar" data-keyboard-open={keyboardOpen ? "true" : undefined} aria-label={spanish ? "Acciones rápidas" : "Quick actions"}>
      <button type="button" className="mobile-action-btn primary" data-mobile-quick-add aria-haspopup="dialog"
        onClick={(event) => window.dispatchEvent(new CustomEvent(QUICK_ADD_LEAD_EVENT, { detail: { trigger: event.currentTarget } }))}>
        <span aria-hidden="true">+</span>{spanish ? "Agregar lead" : "Add lead"}
      </button>
      <Link className="mobile-action-btn" href={scheduleHref} prefetch={false}>
        {spanish ? "Agendar" : "Schedule"}
      </Link>
      <Link className="mobile-action-btn" href={blockHref} prefetch={false}>
        {spanish ? "Bloquear tiempo" : "Block time"}
      </Link>
    </nav>
  );
}
