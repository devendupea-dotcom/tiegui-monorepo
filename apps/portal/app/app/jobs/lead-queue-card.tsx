import Link from "next/link";
import type { ReactNode } from "react";
import { contactInitials } from "../customers/contact-initials";

export default function LeadQueueCard({
  name,
  href,
  context,
  stage,
  followUp,
  overdue,
  detailsLabel,
  details,
  action,
  secondaryActions,
}: {
  name: string;
  href: string;
  context: string;
  stage: ReactNode;
  followUp?: string;
  overdue: boolean;
  detailsLabel: string;
  details: ReactNode;
  action: ReactNode;
  secondaryActions?: ReactNode;
}) {
  return (
    <li className={`lead-queue-card${overdue ? " lead-queue-overdue" : ""}`}>
      <div className="lead-queue-card-head">
        <span className="lead-queue-mark" aria-hidden="true">{contactInitials(name)}</span>
        <div className="lead-queue-identity">
          <Link className="lead-queue-name" href={href} prefetch={false}>
            {name}
          </Link>
          {context && <p className="muted">{context}</p>}
        </div>
        {stage}
      </div>
      {followUp && (
        <p className={overdue ? "lead-follow-up is-overdue" : "lead-follow-up"}>
          {followUp}
        </p>
      )}
      <div className="lead-queue-actions">{action}</div>
      <details className="lead-queue-details">
        <summary>{detailsLabel}</summary>
        <div className="stack-cell">
          {details}
          {secondaryActions}
        </div>
      </details>
    </li>
  );
}
