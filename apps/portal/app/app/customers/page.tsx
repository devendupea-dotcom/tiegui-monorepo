import Link from "next/link";
import { prisma } from "@/lib/prisma";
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
        <h1>Customers</h1>
        <p className="muted">Find saved contacts and open their lead history.</p>
        <form action={path} className="workspace-glass-search customer-directory-search" role="search">
          <input type="hidden" name="orgId" value={scope.orgId} />
          {ctx.mobile ? <input type="hidden" name="mobile" value="1" /> : null}
          <input type="search" aria-label="Search customers" name="q" defaultValue={query} maxLength={100} placeholder="Name, phone, or email" />
          <button type="submit" className="btn primary">Search</button>
          {query ? <Link href={customerPath(path, ctx)} className="btn secondary">Clear</Link> : null}
        </form>
      </section>
      <section className="card workspace-customer-results" aria-label="Customer results">
        {customers.length ? (
          <>
            <p className="muted">Showing {skip + 1}–{skip + customers.length} of {total} customers</p>
            <ul className="dashboard-list">
              {customers.map((customer) => (
                <li key={customer.id} className="dashboard-list-row">
                  <Link className="dashboard-list-primary customer-directory-link" prefetch={false} href={customerPath(`${path}/${encodeURIComponent(customer.id)}`, ctx)}>
                    <span className="dashboard-list-link">{customer.name || "Unnamed customer"}</span>
                    <div className="dashboard-list-meta">
                      {customer.phoneE164 ? <span>{customer.phoneE164}</span> : null}
                      {customer.email ? <span>{customer.email}</span> : null}
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
            {pageCount > 1 ? (
              <nav aria-label="Customer pages" className="portal-empty-actions">
                {page > 1 ? <Link className="btn secondary" href={pageHref(page - 1)} prefetch={false}>Previous</Link> : null}
                <span>Page {page} of {pageCount}</span>
                {page < pageCount ? <Link className="btn secondary" href={pageHref(page + 1)} prefetch={false}>Next</Link> : null}
              </nav>
            ) : null}
          </>
        ) : <p>{query ? "No matching customers." : "No saved customers yet."}</p>}
      </section>
    </div>
  );
}
