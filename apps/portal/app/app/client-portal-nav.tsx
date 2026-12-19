"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useId, useState, type ReactNode } from "react";
import type { CalendarAccessRole } from "@prisma/client";
import { useTranslations } from "next-intl";
import { buildWorkspaceHref, isWorkspaceNavActive, workspaceNavigationContext } from "@/lib/workspace-tools";
import {
  isBuilderWorkspace,
  resolvePortalNavSections,
  type PortalNavLinkId,
} from "@/lib/portal-navigation";

export const navIcons: Record<PortalNavLinkId, ReactNode> = {
  today: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3 10 12 3l9 7v10h-6v-7H9v7H3Z" />
    </svg>
  ),
  inbox: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3 13 6 5h12l3 8v6H3zM3 13h6l1.5 2h3l1.5-2h6" />
    </svg>
  ),
  jobs: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3 20a6 6 0 0 1 12 0M9 12a4 4 0 1 1 0-8 4 4 0 1 1 0 8M18 8v6m-3-3h6" />
    </svg>
  ),
  customers: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M2 20a6 6 0 0 1 12 0M8 11a4 4 0 1 1 0-8 4 4 0 1 1 0 8M15 4a4 4 0 0 1 0 7m1 3q5 0 5 6" />
    </svg>
  ),
  calendar: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M7 3v3M17 3v3M5 6h14a2 2 0 0 1 2 2v11H3V8a2 2 0 0 1 2-2Zm-2 6h4v4h-4z" />
    </svg>
  ),
  builder: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 11 12 4l8 7v9H4zM9 20v-6h6v6M7 11h10" />
    </svg>
  ),
  estimates: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M6 3h12v18H6zM9 8h6M9 12h6M9 16h4" />
    </svg>
  ),
  invoices: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M7 3h10l3 3v15H4V3h3zm3 0v4h4V3M8 12h8M8 16h8" />
    </svg>
  ),
  settings: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="m12 8 1.4-2.6 2.9 1-.5 3 2 2 3-.5 1 2.9L19 15l-2 2 .5 3-2.9 1L12 18l-2.6 1.4-2.9-1 .5-3-2-2-3 .5-1-2.9L5 11l2-2-.5-3 2.9-1zM12 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6Z" />
    </svg>
  ),
  jobRecords: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M9 7V4h6v3M3 7h18v13H3zM3 12h18m-10 0v2h2v-2" />
    </svg>
  ),
  dispatch: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M5 5h14v5H5zM5 14h6v5H5zM13 14h6v5h-6zM9 10v4M15 10v4" />
    </svg>
  ),
  materials: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 7h16M6 7V5h12v2M6 7l1 12h10l1-12M10 11v4M14 11v4" />
    </svg>
  ),
  purchaseOrders: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M6 3h10l4 4v14H6zM16 3v5h4M9 12h6M9 16h6M9 20h4" />
    </svg>
  ),
  expenses: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M7 4h10l2 3v13H5V7l2-3Zm2 7h6M9 13h6M9 17h4" />
    </svg>
  ),
  fieldNotes: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M6 3h9l4 4v14H6zM15 3v5h4M9 11h6M9 15h6M9 19h4" />
    </svg>
  ),
};

type ClientPortalNavProps = {
  showAll?: boolean;
  calendarAccessRole: CalendarAccessRole;
  defaultOrgId?: string | null;
  internalUser?: boolean;
  portalVertical?: string | null;
  endeavorWorkspace?: boolean;
  endeavorOrgId: string | null;
};

export default function ClientPortalNav({
  showAll = false,
  calendarAccessRole,
  defaultOrgId,
  internalUser = false,
  portalVertical,
  endeavorWorkspace,
  endeavorOrgId,
}: ClientPortalNavProps) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const t = useTranslations("appNav");
  const context = workspaceNavigationContext(searchParams, defaultOrgId);
  const workerScoped =
    calendarAccessRole === "WORKER" || calendarAccessRole === "READ_ONLY";
  const builderWorkspace = isBuilderWorkspace({ internalUser, portalVertical });
  const sections = resolvePortalNavSections({
    internalUser, portalVertical, endeavorWorkspace, endeavorOrgId, orgId: context.orgId,
  });

  // Regroup only links returned by the existing workspace visibility rules.
  const links = sections.flatMap((section) => section.links);
  const group = (ids: PortalNavLinkId[]) => ids.flatMap((id) => links.filter((link) => link.id === id));
  const primarySections: typeof sections = endeavorWorkspace ? sections : [
    { id: "command", labelKey: "commandSection", links: group(["today", "inbox", "calendar"]) },
    { id: "workspace", labelKey: "workspaceSection", links: group(["builder", "jobs", "jobRecords", "customers"]) },
    { id: "revenue", labelKey: "revenueSection", links: group(["estimates", "invoices"]) },
  ];
  const primary = new Set(primarySections.flatMap((section) => section.links));
  const moreSections = sections.map((section) => ({
    ...section, links: section.links.filter((link) => !primary.has(link)),
  })).filter((section) => section.links.length);
  const moreActive = moreSections.some((section) =>
    section.links.some(
      (link) => isWorkspaceNavActive(link.href, pathname),
    ),
  );
  const moreId = useId();
  const [expansion, setExpansion] = useState<{
    path: string;
    open: boolean;
  } | null>(null);
  const moreOpen = expansion?.path === pathname ? expansion.open : moreActive;

  const renderSection = (section: (typeof sections)[number]) => (
    <div key={section.labelKey} className="app-nav-section">
      <p className="app-nav-section-label">
        {t(
          section.labelKey === "revenueSection" && workerScoped
            ? "recordsSection"
            : section.labelKey,
        )}
      </p>
      <div className="app-nav-section-links">
        {section.links.map((link) => {
          const active = isWorkspaceNavActive(link.href, pathname);

          const labelKey =
            builderWorkspace && link.builderLabelKey
              ? link.builderLabelKey
              : link.labelKey;

          return (
            <Link
              key={link.href}
              href={buildWorkspaceHref(link.href, context)}
              prefetch={false}
              className={`app-nav-link ${active ? "active" : ""}`}
              aria-current={active ? "page" : undefined}
            >
              <span className="app-nav-icon" aria-hidden="true">
                {navIcons[link.id]}
              </span>
              <span className="app-nav-label">{t(labelKey)}</span>
            </Link>
          );
        })}
      </div>
    </div>
  );
  return (
    <nav className="app-nav" aria-label={t("navigationLabel")}>
      {primarySections.map(renderSection)}
      {showAll ? moreSections.map(renderSection) : moreSections.length > 0 && <div className="app-nav-more">
        <button
          type="button"
          className={`app-nav-link app-nav-more-toggle ${moreActive ? "active" : ""}`}
          aria-expanded={moreOpen}
          aria-controls={moreId}
          onClick={() => setExpansion({ path: pathname, open: !moreOpen })}
        >
          <span className="app-nav-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24">
              <path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z" />
            </svg>
          </span>
          <span className="app-nav-label">{t("more")}</span>
          <span className="app-nav-more-chevron" aria-hidden="true">
            {moreOpen ? "−" : "+"}
          </span>
        </button>
        <div id={moreId} className="app-nav-more-content" hidden={!moreOpen}>
          {moreSections.map(renderSection)}
        </div>
      </div>}
    </nav>
  );
}
