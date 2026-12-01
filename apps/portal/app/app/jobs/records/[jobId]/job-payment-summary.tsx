"use client";

import type { BillingInvoiceStatus } from "@prisma/client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

const statusLabels = {
  DRAFT: "Draft invoice",
  SENT: "Awaiting payment",
  PAID: "Paid",
  PARTIAL: "Partially paid",
  OVERDUE: "Overdue",
} satisfies Record<BillingInvoiceStatus, string>;

export default function JobPaymentSummary({
  invoiceHref,
  invoiceNumber,
  status,
  balanceDueLabel,
  hasBalance,
  dueDate,
  dueDateLabel,
  pastDue,
}: {
  invoiceHref: string;
  invoiceNumber: string;
  status: BillingInvoiceStatus;
  balanceDueLabel: string;
  hasBalance: boolean;
  dueDate: string;
  dueDateLabel: string;
  pastDue: boolean;
}) {
  const router = useRouter();
  const awaitingPayment = status !== "DRAFT" && status !== "PAID" && hasBalance;
  const overdue = awaitingPayment && pastDue;
  const displayStatus = status === "SENT" || status === "OVERDUE"
    ? overdue ? "OVERDUE" : "SENT"
    : status;

  useEffect(() => {
    if (!awaitingPayment) return;
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    const interval = window.setInterval(refreshWhenVisible, 15_000);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [awaitingPayment, router]);

  return (
    <section className="job-payment-summary" aria-labelledby="job-payment-heading">
      <header className="job-payment-heading">
        <div>
          <h2 id="job-payment-heading">Payment</h2>
          <Link className="fieldboard-link" href={invoiceHref}>Invoice {invoiceNumber}</Link>
        </div>
        <span className={`badge status-${displayStatus.toLowerCase()}`} role="status">
          {statusLabels[displayStatus]}
        </span>
      </header>
      <dl className="job-payment-details">
        <div>
          <dt>Balance due</dt>
          <dd className="job-payment-balance">{balanceDueLabel}</dd>
        </div>
        <div>
          <dt>Due date</dt>
          <dd>
            <time dateTime={dueDate}>{dueDateLabel}</time>
            {overdue && status === "PARTIAL" ? <small>Past due</small> : null}
          </dd>
        </div>
      </dl>
    </section>
  );
}
