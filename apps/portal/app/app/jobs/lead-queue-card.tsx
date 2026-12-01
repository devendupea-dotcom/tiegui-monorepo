import Link from "next/link";
import type { ReactNode } from "react";

export default function LeadQueueCard({
  name,
  href,
  context,
  stage,
  followUp,
  overdue,
  detailsLabel,
  details,
  actions,
}: {
  name: string;
  href: string;
  context: string;
  stage: ReactNode;
  followUp?: string;
  overdue: boolean;
  detailsLabel: string;
  details: ReactNode;
  actions: ReactNode;
}) {
  return (
    <li className="lead-queue-card">
      <div className="lead-queue-card-head">
        <div>
          <Link className="lead-queue-name" href={href}>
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
      <div className="lead-queue-actions">{actions}</div>
      <details className="lead-queue-details">
        <summary>{detailsLabel}</summary>
        <div className="stack-cell">{details}</div>
      </details>
    </li>
  );
}
