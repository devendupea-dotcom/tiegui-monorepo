import PortalLanguageSwitch from "@/components/portal-language-switch";
import type { Metadata } from "next";
import { getRequestI18nContext } from "@/lib/i18n";
import {
  endeavorPortalOrgId,
  getEndeavorPortalBrand,
} from "@/lib/endeavor-portal";
import { prisma } from "@/lib/prisma";
import LoginForm from "./login-form";
import { homeScreenMetadata } from "../home-screen-metadata";

type LoginPageProps = { searchParams: Promise<{ workspace?: string }> };

export async function generateMetadata({
  searchParams,
}: LoginPageProps): Promise<Metadata> {
  return (await searchParams).workspace === "endeavor" && endeavorPortalOrgId()
    ? { title: { absolute: "Staff sign-in | Endeavor Homes NW" } }
    : homeScreenMetadata;
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const [{ locale }, params] = await Promise.all([
    getRequestI18nContext(),
    searchParams,
  ]);
  const orgId = params.workspace === "endeavor" ? endeavorPortalOrgId() : null;
  const org = orgId
    ? await prisma.organization.findUnique({
        where: { id: orgId },
        select: {
          id: true,
          name: true,
          portalVertical: true,
          logoPhotoId: true,
        },
      })
    : null;
  const brand = org ? await getEndeavorPortalBrand(org) : null;
  return <LoginForm locale={locale} brand={brand} languageSwitch={brand ? <PortalLanguageSwitch /> : undefined} />;
}
