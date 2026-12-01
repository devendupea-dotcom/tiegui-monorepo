"use client";

import Link from "next/link";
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

export default function MobileActionBar() {
  const spanish = useLocale().startsWith("es");
  const searchParams = useSearchParams();
  const orgId = searchParams.get("orgId");
  const mobileMode = searchParams.get("mobile") === "1";

  const scheduleHref = withPortalQuery("/app/calendar?quickAction=schedule", orgId, mobileMode);
  const blockHref = withPortalQuery("/app/calendar?quickAction=block", orgId, mobileMode);

  return (
    <nav className="mobile-action-bar" aria-label={spanish ? "Acciones rápidas" : "Quick actions"}>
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
