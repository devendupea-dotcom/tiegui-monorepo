import type enMessages from "@/messages/en.json";

export type AppNavMessageKey = keyof typeof enMessages.appNav;

export type PortalNavLinkId =
  | "today"
  | "inbox"
  | "jobs"
  | "customers"
  | "calendar"
  | "builder"
  | "estimates"
  | "invoices"
  | "settings"
  | "jobRecords"
  | "dispatch"
  | "materials"
  | "purchaseOrders"
  | "expenses"
  | "fieldNotes";

export type PortalNavLink = {
  id: PortalNavLinkId;
  href: string;
  labelKey: AppNavMessageKey;
  builderLabelKey?: AppNavMessageKey;
  builderOnly?: boolean;
};

export type PortalNavSection = {
  id: "command" | "revenue" | "workspace" | "advanced";
  labelKey: AppNavMessageKey;
  internalOnly?: boolean;
  links: PortalNavLink[];
};

export const portalNavSections: PortalNavSection[] = [
  {
    id: "command",
    labelKey: "commandSection",
    links: [
      {
        id: "today",
        href: "/app",
        labelKey: "today",
      },
      {
        id: "inbox",
        href: "/app/inbox",
        labelKey: "inbox",
      },
      {
        id: "jobs",
        href: "/app/jobs",
        labelKey: "jobs",
        builderLabelKey: "buyers",
      },
      {
        id: "customers",
        href: "/app/customers",
        labelKey: "customers",
      },
      {
        id: "calendar",
        href: "/app/calendar",
        labelKey: "calendar",
        builderLabelKey: "timeline",
      },
      {
        id: "builder",
        href: "/app/builder",
        labelKey: "builderPortal",
        builderOnly: true,
      },
    ],
  },
  {
    id: "revenue",
    labelKey: "revenueSection",
    links: [
      {
        id: "estimates",
        href: "/app/estimates",
        labelKey: "estimates",
      },
      {
        id: "invoices",
        href: "/app/invoices",
        labelKey: "invoices",
        builderLabelKey: "payments",
      },
    ],
  },
  {
    id: "workspace",
    labelKey: "workspaceSection",
    links: [
      {
        id: "settings",
        href: "/app/settings",
        labelKey: "settings",
      },
    ],
  },
  {
    id: "advanced",
    labelKey: "advancedSection",
    links: [
      {
        id: "jobRecords",
        href: "/app/jobs/records",
        labelKey: "jobRecords",
        builderLabelKey: "buildProjects",
      },
      {
        id: "dispatch",
        href: "/app/dispatch",
        labelKey: "dispatch",
        builderLabelKey: "buildSchedule",
      },
      {
        id: "materials",
        href: "/app/materials",
        labelKey: "materials",
        builderLabelKey: "selections",
      },
      {
        id: "purchaseOrders",
        href: "/app/purchase-orders",
        labelKey: "purchaseOrders",
      },
      {
        id: "expenses",
        href: "/app/expenses",
        labelKey: "expenses",
      },
      {
        id: "fieldNotes",
        href: "/app/field-notes",
        labelKey: "fieldNotes",
      },
    ],
  },
];

export function isBuilderWorkspace(input: {
  internalUser: boolean;
  portalVertical?: string | null;
}): boolean {
  return !input.internalUser && input.portalVertical === "HOMEBUILDER";
}

export function resolvePortalNavSections(input: {
  internalUser: boolean;
  portalVertical?: string | null;
  endeavorWorkspace?: boolean;
  endeavorOrgId?: string | null;
  orgId?: string | null;
}): PortalNavSection[] {
  const builderWorkspace = isBuilderWorkspace(input);
  if (builderWorkspace && input.endeavorWorkspace) {
    return [{
      id: "command",
      labelKey: "workspaceSection",
      links: [
        { id: "builder", href: "/app/builder", labelKey: "endeavorProjects" },
        { id: "jobs", href: "/app/jobs", labelKey: "endeavorInquiries" },
        { id: "calendar", href: "/app/calendar", labelKey: "endeavorSchedule" },
      ],
    }];
  }

  const showCustomers = !input.endeavorOrgId || input.orgId !== input.endeavorOrgId;
  return portalNavSections
    .filter((section) => !section.internalOnly || input.internalUser)
    .map((section) => ({
      ...section,
      links: section.links.filter((link) =>
        (builderWorkspace || !link.builderOnly) && (showCustomers || link.id !== "customers"),
      ),
    }))
    .filter((section) => section.links.length > 0);
}

/** Both layouts use the same filtered records, including custom builder labels. */
export function dailyNavigation(sections: PortalNavSection[], endeavorWorkspace = false) {
  // Regroup only links returned by the existing workspace visibility rules.
  const links = sections.flatMap((section) => section.links);
  const group = (ids: PortalNavLinkId[]) => ids.flatMap((id) => links.filter((link) => link.id === id));
  const primarySections: PortalNavSection[] = endeavorWorkspace ? sections : [
    { id: "command", labelKey: "commandSection", links: group(["today", "inbox", "calendar"]) },
    { id: "workspace", labelKey: "workspaceSection", links: group(["builder", "jobs", "jobRecords", "customers"]) },
    { id: "revenue", labelKey: "revenueSection", links: group(["estimates", "invoices"]) },
  ];
  const primary = new Set(primarySections.flatMap((section) => section.links));
  const moreSections = sections.map((section) => ({
    ...section, links: section.links.filter((link) => !primary.has(link)),
  })).filter((section) => section.links.length);
  return {
    primarySections,
    moreSections,
    mobileTabs: endeavorWorkspace ? [] : group(["today", "inbox", "calendar", "jobs"]),
  };
}
