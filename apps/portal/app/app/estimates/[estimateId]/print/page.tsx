import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { formatEstimateCurrency } from "@/lib/estimates";
import { getParam, resolveAppScope } from "../../../_lib/portal-scope";
import { requireAppPageViewer } from "../../../_lib/portal-viewer";
import PrintToolbar from "./print-toolbar";
import styles from "./print.module.css";

export const dynamic = "force-dynamic";

export default async function EstimatePrintPage(props: {
  params: Promise<{ estimateId: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { estimateId } = await props.params;
  const query = await props.searchParams;
  const estimatePath = `/app/estimates/${encodeURIComponent(estimateId)}`;
  const nextPath = `${estimatePath}/print`;
  const scope = await resolveAppScope({ nextPath, requestedOrgId: getParam(query?.orgId) });
  await requireAppPageViewer({ nextPath, orgId: scope.orgId });
  const estimate = await prisma.estimate.findFirst({
    where: { id: estimateId, orgId: scope.orgId },
    select: {
      estimateNumber: true, title: true, customerName: true, siteAddress: true,
      description: true, terms: true, status: true, archivedAt: true,
      createdAt: true, validUntil: true, subtotal: true, tax: true, total: true,
      org: { select: { name: true, legalName: true, phone: true, email: true } },
      lineItems: {
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }, { id: "asc" }],
        select: { id: true, name: true, description: true, quantity: true,
          unit: true, unitPrice: true, total: true },
      },
    },
  });
  if (!estimate) notFound();
  const params = new URLSearchParams({ orgId: scope.orgId });
  if (getParam(query?.mobile) === "1") params.set("mobile", "1");
  const formatDate = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" });
  const currency = (value: { toNumber(): number }) => formatEstimateCurrency(value.toNumber());

  return (
    <section className="invoice-print-shell estimate-print-shell">
      <PrintToolbar backHref={`${estimatePath}?${params.toString()}`} />
      <article className={styles.document}>
        <header className={styles.heading}>
          <div>
            <p className={styles.kicker}>{estimate.org.legalName?.trim() || estimate.org.name}</p>
            <h1>Estimate</h1>
            <p>{estimate.estimateNumber}{estimate.archivedAt ? " · Archived" : estimate.status === "DRAFT" ? " · Draft" : ""}</p>
          </div>
          <div>
            <p>{formatDate.format(estimate.createdAt)}</p>
            {estimate.validUntil ? <p>Valid until {formatDate.format(estimate.validUntil)}</p> : null}
            {estimate.org.phone ? <p>{estimate.org.phone}</p> : null}
            {estimate.org.email ? <p>{estimate.org.email}</p> : null}
          </div>
        </header>
        <section className={styles.block}>
          <h2>{estimate.title}</h2>
          {estimate.customerName ? <p>Prepared for {estimate.customerName}</p> : null}
          {estimate.siteAddress ? <p>{estimate.siteAddress}</p> : null}
          {estimate.description ? <p className={styles.prose}>{estimate.description}</p> : null}
        </section>
        <table className={styles.table}>
          <thead><tr><th scope="col">Work / materials</th><th scope="col">Qty</th><th scope="col">Rate</th><th scope="col">Amount</th></tr></thead>
          <tbody>{estimate.lineItems.map((item) => (
            <tr key={item.id}>
              <td><strong>{item.name}</strong>{item.description ? <p className={styles.prose}>{item.description}</p> : null}</td>
              <td>{item.quantity.toString()}{item.unit ? ` ${item.unit}` : ""}</td>
              <td>{currency(item.unitPrice)}</td><td>{currency(item.total)}</td>
            </tr>
          ))}</tbody>
        </table>
        <dl className={styles.totals}>
          <div><dt>Subtotal</dt><dd>{currency(estimate.subtotal)}</dd></div>
          <div><dt>Tax</dt><dd>{currency(estimate.tax)}</dd></div>
          <div><dt>Estimate total</dt><dd>{currency(estimate.total)}</dd></div>
        </dl>
        {estimate.terms ? <section className={styles.block}><h2>Terms</h2><p className={styles.prose}>{estimate.terms}</p></section> : null}
      </article>
    </section>
  );
}
