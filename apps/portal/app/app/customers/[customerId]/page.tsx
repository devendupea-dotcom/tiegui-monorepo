import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { customerDirectoryWhere, customerLeadScope, customerPath } from "@/lib/customer-directory";
import { getParam, resolveAppScope } from "../../_lib/portal-scope";
import { isWorkerScopedPageViewer, requireAppPageViewer } from "../../_lib/portal-viewer";

export const dynamic = "force-dynamic";

export default async function CustomerDetails(props: {
  params: Promise<{ customerId: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ customerId }, params] = await Promise.all([props.params, props.searchParams]);
  const path = `/app/customers/${encodeURIComponent(customerId)}`;
  const scope = await resolveAppScope({ nextPath: path, requestedOrgId: getParam(params?.orgId) });
  const viewer = await requireAppPageViewer({ nextPath: path, orgId: scope.orgId });
  const ctx = { orgId: scope.orgId, mobile: getParam(params?.mobile) === "1" };
  const directory = { orgId: scope.orgId, workerId: isWorkerScopedPageViewer(viewer) ? viewer.id : null };
  const customer = await prisma.customer.findFirst({
    where: { id: customerId, ...customerDirectoryWhere(directory) },
    select: {
      name: true, email: true, phoneE164: true, addressLine: true,
      leads: {
        where: customerLeadScope(directory), take: 10,
        orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
        select: { id: true, contactName: true, businessName: true, status: true },
      },
    },
  });
  if (!customer) notFound();
  return (
    <div className="dashboard-shell">
      <section className="card">
        <Link className="btn secondary" href={customerPath("/app/customers", ctx)}>Back to customers</Link>
        <h1>{customer.name || "Unnamed customer"}</h1>
        <dl className="detail-list">
          {customer.phoneE164 ? <div><dt>Phone</dt><dd>{customer.phoneE164}</dd></div> : null}
          {customer.email ? <div><dt>Email</dt><dd>{customer.email}</dd></div> : null}
          {customer.addressLine ? <div><dt>Address</dt><dd>{customer.addressLine}</dd></div> : null}
        </dl>
      </section>
      <section className="card">
        <h2>Recent leads</h2>
        {customer.leads.length ? <ul className="dashboard-list">
          {customer.leads.map(lead => <li className="dashboard-list-row" key={lead.id}>
            <Link className="dashboard-list-link" href={customerPath(`/app/jobs/${encodeURIComponent(lead.id)}`, ctx)} prefetch={false}>
              {lead.contactName || lead.businessName || "Open lead"}
            </Link>
            <span className="muted">{lead.status.replaceAll("_", " ").toLowerCase()}</span>
          </li>)}
        </ul> : <p className="muted">No linked leads to show.</p>}
      </section>
    </div>
  );
}
