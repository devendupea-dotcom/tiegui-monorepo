"use client";

import { useSearchParams } from "next/navigation";
import EndeavorPortalLogo from "@/components/endeavor-portal-logo";
import TieGuiBrand from "@/components/tiegui-brand";
import type { EndeavorPortalBrand } from "@/lib/endeavor-portal";
import WorkspaceLink from "./workspace-link";

type Props = {
  defaultOrgId?: string | null;
  staffBrand?: EndeavorPortalBrand | null;
  preview?: (EndeavorPortalBrand & { orgId: string }) | null;
  title: string;
  subtitle?: string;
  description?: string;
  compact?: boolean;
  onClick?: () => void;
};

export default function WorkspaceBrandLink({
  defaultOrgId, staffBrand, preview, title, subtitle, description, compact, onClick,
}: Props) {
  const params = useSearchParams();
  const selectedPreview = preview && params.get("orgId") === preview.orgId ? preview : null;
  const brand = staffBrand || selectedPreview;

  return (
    <>
      <WorkspaceLink
        className={compact ? "mobile-portal-brand-link" : "portal-brand-link"}
        href="/app"
        defaultOrgId={defaultOrgId}
        prefetch={false}
        aria-label={brand?.name || title}
        onClick={onClick}
      >
        {brand ? <EndeavorPortalLogo brand={brand} /> : <TieGuiBrand compact={compact} subtitle={subtitle} />}
      </WorkspaceLink>
      {!brand && description && <p className="portal-brand-sub">{description}</p>}
    </>
  );
}
