import { failedSampleNudge } from "@/lib/contractor-practice";
import styles from "./profile.module.css";
import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getRequestI18nContext } from "@/lib/i18n";
import {
  customerDirectoryWhere,
  customerLeadScope,
  customerPath,
} from "@/lib/customer-directory";
import { getParam, resolveAppScope } from "../../_lib/portal-scope";
import {
  isWorkerScopedPageViewer,
  requireAppPageViewer,
} from "../../_lib/portal-viewer";

export const dynamic = "force-dynamic";

export default async function CustomerDetails(props: {
  params: Promise<{ customerId: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ customerId }, params] = await Promise.all([
    props.params,
    props.searchParams,
  ]);
  const path = `/app/customers/${encodeURIComponent(customerId)}`;
  const scope = await resolveAppScope({
    nextPath: path,
    requestedOrgId: getParam(params?.orgId),
  });
  const viewer = await requireAppPageViewer({
    nextPath: path,
    orgId: scope.orgId,
  });
  const ctx = { orgId: scope.orgId, mobile: getParam(params?.mobile) === "1" };
  const directory = {
    orgId: scope.orgId,
    workerId: isWorkerScopedPageViewer(viewer) ? viewer.id : null,
  };
  const seeFinancials = !directory.workerId;
  const orgId = scope.orgId;
  const canEdit =
    viewer.internalUser || viewer.calendarAccessRole !== "READ_ONLY";
  const customer = await prisma.customer.findFirst({
    where: { id: customerId, ...customerDirectoryWhere(directory) },
    select: {
      name: true,
      email: true,
      phoneE164: true,
      addressLine: true,
      leads: {
        where: customerLeadScope(directory),
        take: 10,
        orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
        select: {
          id: true,
          contactName: true,
          businessName: true,
          businessType: true,
          status: true,
          phoneE164: true,
          messages: {
            where: { orgId, NOT: failedSampleNudge },
            orderBy: { createdAt: "desc" },
            take: 1,
            select: { body: true, direction: true },
          },
          leadNotes: {
            where: { orgId },
            orderBy: { createdAt: "desc" },
            take: 1,
            select: { body: true },
          },
          jobs: seeFinancials && {
            where: { orgId, customerId },
            orderBy: { updatedAt: "desc" },
            take: 3,
            select: {
              id: true,
              serviceType: true,
              scheduledDate: true,
              scheduledStartTime: true,
            },
          },
          estimates: seeFinancials && {
            where: { orgId, archivedAt: null },
            orderBy: { updatedAt: "desc" },
            take: 4,
            select: {
              id: true,
              title: true,
              estimateNumber: true,
              total: true,
              status: true,
            },
          },
          invoices: seeFinancials && {
            where: { orgId, customerId },
            orderBy: { updatedAt: "desc" },
            take: 4,
            select: {
              id: true,
              invoiceNumber: true,
              total: true,
              status: true,
            },
          },
        },
      },
    },
  });
  if (!customer) notFound();
  const { locale, messages } = await getRequestI18nContext();
  const es = locale === "es";
  const money = new Intl.NumberFormat(es ? "es-US" : "en-US", { style: "currency", currency: "USD" });
  const statusLabel = (status: string) => {
    const key = status.toLowerCase();
    return Object.hasOwn(messages.status, key)
      ? messages.status[key as keyof typeof messages.status]
      : status.replaceAll("_", " ").toLowerCase();
  };
  return (
    <div className={"dashboard-shell daily-customer-profile " + styles.layout}>
      <section className="card">
        <Link
          className="btn secondary"
          href={customerPath("/app/customers", ctx)}
        >
          ← {es ? "Volver a clientes" : "Back to customers"}
        </Link>
        <h1>{customer.name || (es ? "Cliente sin nombre" : "Unnamed customer")}</h1>
        <dl className={styles.details}>
          {customer.phoneE164 ? (
            <div>
              <dt>{es ? "Teléfono" : "Phone"}</dt>
              <dd>
                {/^\+[1-9]\d{6,14}$/.test(customer.phoneE164)
                  ? <a href={`tel:${customer.phoneE164}`}>{customer.phoneE164}</a>
                  : customer.phoneE164}
              </dd>
            </div>
          ) : null}
          {customer.email ? (
            <div>
              <dt>{es ? "Correo" : "Email"}</dt>
              <dd>
                {/^[^\s@?#,;]+@[^\s@?#,;]+$/.test(customer.email)
                  ? <a href={`mailto:${encodeURIComponent(customer.email).replace("%40", "@")}`}>{customer.email}</a>
                  : customer.email}
              </dd>
            </div>
          ) : null}
          {customer.addressLine ? (
            <div>
              <dt>{es ? "Dirección" : "Address"}</dt>
              <dd>{customer.addressLine}</dd>
            </div>
          ) : null}
        </dl>
      </section>
      {customer.leads.length === 0 && (
        <p className="muted">{es ? "No hay leads vinculados." : "No linked leads to show."}</p>
      )}
      {customer.leads.map((lead) => (
        <section key={lead.id} className={"card " + styles.project}>
          <div>
            <span className="muted">{statusLabel(lead.status)}</span>
            <h2>
              {lead.businessType ||
                lead.businessName ||
                lead.contactName ||
                (es ? "Proyecto" : "Project")}
            </h2>
          </div>
          <div className={styles.actions}>
            <Link
              className="btn primary"
              href={customerPath("/app/inbox", ctx, { leadId: lead.id })}
              prefetch={false}
            >
              {messages.appNav.inbox}
            </Link>
            {canEdit &&
              customer.phoneE164 &&
              customer.phoneE164 === lead.phoneE164 && (
                <Link
                  className="btn secondary"
                  href={customerPath("/app/field-notes", ctx, {
                    leadId: lead.id,
                  })}
                  prefetch={false}
                >
                  {es ? "Escanear notas" : "Scan field notes"}
                </Link>
              )}
            <Link
              className="btn secondary"
              href={customerPath("/app/jobs/" + lead.id, ctx)}
              prefetch={false}
            >
              {es ? "Abrir lead" : "Open lead"}
            </Link>
          </div>
          {lead.messages[0] && (
            <div>
              <small className="muted">
                {lead.messages[0].direction === "INBOUND"
                  ? es ? "Último mensaje del cliente" : "Latest from customer"
                  : es ? "Última respuesta" : "Latest reply"}
              </small>
              <p>{lead.messages[0].body.slice(0, 320)}</p>
            </div>
          )}
          {lead.leadNotes[0] && (
            <details>
              <summary>{es ? "Última nota de campo" : "Latest field note"}</summary>
              <p style={{ whiteSpace: "pre-wrap" }}>{lead.leadNotes[0].body}</p>
            </details>
          )}
          {seeFinancials && (
            <>
              {lead.jobs?.map((job) => {
                const date = job.scheduledDate?.toISOString().slice(0, 10);
                return (
                  <Link
                    key={job.id}
                    className={styles.record}
                    prefetch={false}
                    href={customerPath("/app/dispatch", ctx, {
                      jobId: job.id,
                      ...(date ? { date } : {}),
                    })}
                  >
                    <strong>{messages.appNav.dispatch} · {job.serviceType}</strong>
                    <span>
                      {date
                        ? new Intl.DateTimeFormat(es ? "es-US" : "en-US", {
                            month: "short",
                            day: "numeric",
                            timeZone: "UTC",
                          }).format(job.scheduledDate!)
                        : es ? "Sin programar" : "Unscheduled"}{" "}
                      {job.scheduledStartTime || ""} →
                    </span>
                  </Link>
                );
              })}
              {lead.estimates?.map((estimate) => (
                <Link
                  key={estimate.id}
                  className={styles.record}
                  prefetch={false}
                  href={customerPath("/app/estimates/" + estimate.id, ctx)}
                >
                  <strong>
                    {estimate.estimateNumber} · {estimate.title}
                  </strong>
                  <span>
                    {statusLabel(estimate.status)} ·{" "}
                    {money.format(Number(estimate.total))} →
                  </span>
                </Link>
              ))}
              {lead.invoices?.map((invoice) => (
                <Link
                  key={invoice.id}
                  className={styles.record}
                  prefetch={false}
                  href={customerPath("/app/invoices/" + invoice.id, ctx)}
                >
                  <strong>{es ? "Factura" : "Invoice"} {invoice.invoiceNumber}</strong>
                  <span>
                    {statusLabel(invoice.status)} ·{" "}
                    {money.format(Number(invoice.total))} →
                  </span>
                </Link>
              ))}
            </>
          )}
        </section>
      ))}
    </div>
  );
}
