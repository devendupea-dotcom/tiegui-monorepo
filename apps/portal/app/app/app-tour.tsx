"use client";

import dynamic from "next/dynamic";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import type { TodayWorkspace } from "@/lib/today-actions";
import { workspaceNavigationContext } from "@/lib/workspace-tools";

export const APP_TOUR_EVENT = "tiegui:app-tour";
const TourDialog = dynamic(() => import("./tour-dialog"), { ssr: false });

type Props = {
  marker?: string;
  hq?: boolean;
  internalUser: boolean;
  defaultOrgId?: string | null;
  endeavorOrgId?: string | null;
  workspaces?: TodayWorkspace[];
};

export default function AppTour({ marker, hq = false, internalUser, defaultOrgId, endeavorOrgId, workspaces }: Props) {
  const params = useSearchParams();
  const pathname = usePathname();
  const { orgId } = workspaceNavigationContext(params, defaultOrgId);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    function replay() { setOpen(true); }
    window.addEventListener(APP_TOUR_EVENT, replay);
    // Leave a deep-linked form, print view or existing modal undisturbed.
    const frame = requestAnimationFrame(() => {
      if (!marker || pathname.startsWith("/app/onboarding") ||
          ["quickAdd", "quickAction", "create", "print"].some(key => params.has(key)) ||
          pathname.includes("/print") || document.querySelector("dialog[open]")) return;
      if (document.cookie.split(";").some(value => value.trim() === marker + "=1")) replay();
    });
    return () => {
      window.removeEventListener(APP_TOUR_EVENT, replay);
      cancelAnimationFrame(frame);
    };
  }, [marker, params, pathname]);

  if (!open) return null;
  const workspace = workspaces?.find(row => row.orgId === orgId) ?? {
    orgId: orgId ?? "", internalUser, endeavor: Boolean(orgId && orgId === endeavorOrgId), portalVertical: "CONTRACTOR",
    role: internalUser ? "OWNER" : "READ_ONLY", allowWorkerLeadCreate: false,
  } satisfies TodayWorkspace;
  return <TourDialog key={workspace.orgId} workspace={workspace} hq={hq} marker={marker} onClose={() => setOpen(false)} />;
}
