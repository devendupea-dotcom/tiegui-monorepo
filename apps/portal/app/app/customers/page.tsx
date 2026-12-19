import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { getRequestI18nContext } from "@/lib/i18n";
import { contactInitials } from "./contact-initials";
import { customerDirectoryPage, customerDirectoryWhere, customerPath } from "@/lib/customer-directory";
import { getParam, resolveAppScope } from "../_lib/portal-scope";
import { isWorkerScopedPageViewer, requireAppPageViewer } from "../_lib/portal-viewer";

export const dynamic = "force-dynamic";

export default async function CustomersPage(props: { searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await props.searchParams;
  const path = "/app/customers";
  const scope = await resolveAppScope({ nextPath: path, requestedOrgId: getParam(params?.orgId) });
  const viewer = await requireAppPageViewer({ nextPath: path, orgId: scope.orgId });
  const ctx = { orgId: scope.orgId, mobile: getParam(params?.mobile) === "1" };
  const { locale, messages } = await getRequestI18nContext();
  const es = locale === "es";
  const query = getParam(params?.q).slice(0, 100);
  const where = customerDirectoryWhere({ orgId: scope.orgId, workerId: isWorkerScopedPageViewer(viewer) ? viewer.id : null }, query);
  const total = await prisma.customer.count({ where });
  const { page, pageCount, skip, take } = customerDirectoryPage(getParam(params?.page), total);
  const customers = await prisma.customer.findMany({
    where, skip, take, orderBy: [{ name: "asc" }, { id: "asc" }],
    select: { id: true, name: true, phoneE164: true, email: true },
  });
  function pageHref(n: number) { return customerPath(path, ctx, { ...(query ? { q: query } : {}), page: String(n) }); }

  return (
    <div className="dashboard-shell workspace-customer-directory">
      <section className="card workspace-glass-heading">
        <div className="daily-contact-heading">
          <h1>{messages.appNav.customers}</h1>
          {(viewer.internalUser || viewer.calendarAccessRole !== "READ_ONLY") && (
            <Link className="btn primary" prefetch={false} href={customerPath(path, ctx, {
              ...(query ? { q: query } : {}), page: String(page), quickAdd: "1",
            })}>
              <span aria-hidden="true">+</span> {messages.buttons.addLead}
            </Link>
          )}
        </div>
        <nav className="daily-contact-switch" aria-label={messages.appNav.navigationLabel}>
          <Link className="btn secondary" href={customerPath("/app/jobs", ctx)} prefetch={false}>
            {messages.jobs.lanes.pipeline}
          </Link>
          <Link className="btn secondary" aria-current="page" href={customerPath(path, ctx)} prefetch={false}>
            {messages.appNav.customers}
          </Link>
        </nav>
        <form action={path} className="workspace-glass-search customer-directory-search" role="search">
          <input type="hidden" name="orgId" value={scope.orgId} />
          {ctx.mobile ? <input type="hidden" name="mobile" value="1" /> : null}
          <input type="search" aria-label={es ? "Buscar clientes" : "Search customers"} name="q" defaultValue={query} maxLength={100} placeholder={es ? "Nombre, teléfono o correo" : "Name, phone, or email"} />
          <button type="submit" className="btn primary">{es ? "Buscar" : "Search"}</button>
          {query ? <Link href={customerPath(path, ctx)} className="btn secondary">{es ? "Limpiar" : "Clear"}</Link> : null}
        </form>
      </section>
      <section className="card workspace-customer-results" aria-label={es ? "Resultados de clientes" : "Customer results"}>
        {customers.length ? (
          <>
            <p className="muted">{skip + 1}–{skip + customers.length} {es ? "de" : "of"} {total}</p>
            <ul className="dashboard-list">
              {customers.map((customer) => (
                <li key={customer.id} className="dashboard-list-row">
                  <Link className="dashboard-list-primary customer-directory-link" prefetch={false} href={customerPath(`${path}/${encodeURIComponent(customer.id)}`, ctx)}>
                    <span className="daily-contact-initials" aria-hidden="true">{contactInitials(customer.name)}</span>
                    <span className="daily-contact-copy">
                      <span className="dashboard-list-link">{customer.name || (es ? "Cliente sin nombre" : "Unnamed customer")}</span>
                      <span className="dashboard-list-meta">
                        {customer.phoneE164 ? <span>{customer.phoneE164}</span> : null}
                        {customer.email ? <span>{customer.email}</span> : null}
                      </span>
                    </span>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
                      <path d="m9 6 6 6-6 6" />
                    </svg>
                  </Link>
                </li>
              ))}
            </ul>
            {pageCount > 1 ? (
              <nav aria-label={es ? "Páginas de clientes" : "Customer pages"} className="portal-empty-actions">
                {page > 1 ? <Link className="btn secondary" href={pageHref(page - 1)} prefetch={false}>{es ? "Anterior" : "Previous"}</Link> : null}
                <span>{es ? "Página" : "Page"} {page} {es ? "de" : "of"} {pageCount}</span>
                {page < pageCount ? <Link className="btn secondary" href={pageHref(page + 1)} prefetch={false}>{es ? "Siguiente" : "Next"}</Link> : null}
              </nav>
            ) : null}
          </>
        ) : <p>{query
          ? es ? "No hay clientes que coincidan." : "No matching customers."
          : es ? "Aún no hay clientes guardados." : "No saved customers yet."}</p>}
      </section>
    </div>
  );
}
