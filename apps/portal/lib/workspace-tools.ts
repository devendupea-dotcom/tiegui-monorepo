import type { PortalNavLinkId } from "./portal-navigation";

const aliases: Partial<Record<PortalNavLinkId, string>> = {
  jobs: "leads crm prospectos photos fotos notes notas",
  customers: "client clients contacts customer directory clientes contactos",
  jobRecords: "projects work trabajos proyectos",
  inbox: "messages sms calls conversations mensajes llamadas conversaciones",
  estimates: "quotes proposals pricing presupuestos cotizaciones propuestas",
  invoices: "payments billing receipts cobros pagos facturas",
  calendar: "appointments schedule booking citas agenda reservas",
  fieldNotes:
    "ai scan handwriting photos notes ia escanear manuscritas fotos notas",
  materials: "catalog price book inventory catalogo inventario precios",
  settings:
    "ai automation sms voice integrations team ia automatizacion equipo",
};

function normalize(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export function matchesWorkspaceTool(
  tool: { id: PortalNavLinkId; label: string; section: string },
  query: string,
): boolean {
  const text = normalize(
    `${tool.label} ${tool.section} ${aliases[tool.id] || ""}`,
  );
  const terms = text.split(/[^a-z0-9]+/);
  return normalize(query)
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => terms.some((term) => term.startsWith(word)));
}

export function buildWorkspaceHref(
  path: string,
  context: { orgId: string | null; mobile: boolean },
): string {
  const target = new URL(path, "https://app.tieguisolutions.com");
  if (context.orgId) target.searchParams.set("orgId", context.orgId);
  if (context.mobile) target.searchParams.set("mobile", "1");
  return `${target.pathname}${target.search}${target.hash}`;
}

// Older callers pass the viewer type. Every viewer can have a non-default workspace.
export function withOrgQuery(path: string, orgId: string, _internalUser?: boolean): string {
  return buildWorkspaceHref(path, { orgId, mobile: false });
}

/** Keep workspace scope and forced phone layout without carrying transient action parameters. */
export function workspaceNavigationContext(
  params: Pick<URLSearchParams, "get">,
  defaultOrgId?: string | null,
): { orgId: string | null; mobile: boolean } {
  return {
    orgId: params.get("orgId")?.trim() || defaultOrgId?.trim() || null,
    mobile: params.get("mobile") === "1",
  };
}

export function isWorkspaceNavActive(href: string, pathname: string): boolean {
  if (href === "/app") return pathname === "/app" || pathname === "/app/today";
  if (href === "/app/jobs") {
    if (pathname === "/app/jobs/records" || pathname.startsWith("/app/jobs/records/")) return false;
    return pathname === href || pathname.startsWith(`${href}/`) || pathname.startsWith("/app/leads/");
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}
