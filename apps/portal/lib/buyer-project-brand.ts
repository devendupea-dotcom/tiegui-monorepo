import type { Metadata } from "next";
import { normalizeEnvValue } from "@/lib/env";

export const endeavorBuyerBrand = {
  name: "Endeavor Homes NW",
  website: "https://endeavorhomesnw.com",
  contactPage: "https://endeavorhomesnw.com/contact",
  logo: "/brand/endeavor-logo.webp",
  icon: "/brand/endeavor-icon.png",
} as const;

/** Brand is based on the workspace resolved by the private link, not the
 * request host, search params, or the customer-editable organization name. */
export function isEndeavorBuyerProject(
  orgId: string,
  endeavorOrgId = process.env.ENDEAVOR_ORG_ID,
): boolean {
  const configuredId = normalizeEnvValue(endeavorOrgId);
  return Boolean(configuredId && orgId === configuredId);
}

export function getBuyerProjectMetadata(isEndeavor: boolean): Metadata {
  return {
    title: {
      absolute: isEndeavor
        ? `My Home Project | ${endeavorBuyerBrand.name}`
        : "Private Home Project",
    },
    description: "Private home project milestones and updates.",
    referrer: "no-referrer",
    robots: { index: false, follow: false },
    ...(isEndeavor ? { icons: { icon: endeavorBuyerBrand.icon, apple: endeavorBuyerBrand.icon } } : {}),
  };
}
