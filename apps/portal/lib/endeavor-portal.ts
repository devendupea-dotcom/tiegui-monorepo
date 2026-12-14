import "server-only";

import { normalizeEnvValue } from "@/lib/env";
import { resolveOrganizationLogoUrlBestEffort } from "@/lib/organization-logo";

export function endeavorPortalOrgId() {
  return normalizeEnvValue(process.env.ENDEAVOR_ORG_ID);
}

export function isEndeavorPortal(orgId: string | null | undefined) {
  return Boolean(orgId && orgId === endeavorPortalOrgId());
}

export type EndeavorPortalBrand = { name: string; logoUrl: string };

const officialBrand = { name: "Endeavor Homes NW", logoUrl: "/brand/endeavor/logo.jpg" };

export function getEndeavorPreviewBrand() {
  const orgId = endeavorPortalOrgId();
  return orgId ? { ...officialBrand, orgId } : null;
}

export async function getEndeavorPortalBrand(org: {
  id: string;
  name: string;
  logoPhotoId: string | null;
  portalVertical: string;
}): Promise<EndeavorPortalBrand | null> {
  if (!isEndeavorPortal(org.id) || org.portalVertical !== "HOMEBUILDER")
    return null;
  const logo = await resolveOrganizationLogoUrlBestEffort({
    orgId: org.id,
    logoPhotoId: org.logoPhotoId,
  });
  return { name: org.name, logoUrl: logo || officialBrand.logoUrl };
}
