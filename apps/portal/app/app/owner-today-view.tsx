import Link from "next/link";

export type OwnerTodayProps = {
  orgName: string;
  dateLabel: string;
  pipeline?: { label: string; href: string };
  copy: Record<
    | "title"
    | "subtitle"
    | "attention"
    | "attentionHint"
    | "schedule"
    | "scheduleHint"
    | "overdue"
    | "overdueHint"
    | "reply"
    | "inbox"
    | "calendar"
    | "invoices"
    | "addJob"
    | "emptyAttention"
    | "emptyAttentionBody"
    | "emptySchedule"
    | "emptyScheduleBody"
    | "emptyPayments"
    | "emptyPaymentsBody"
    | "review"
    | "message"
    | "paymentAction"
    | "more"
    | "estimates"
    | "newLead"
    | "scanNotes"
    | "scanNotesHint"
    | "countShown"
    | "jobsShown",
    string
  >;
  counts: { attention: number; jobs: number; overdue: string };
  links: Record<
    | "inbox"
    | "calendar"
    | "invoices"
    | "addJob"
    | "newLead"
    | "estimates"
    | "fieldNotes",
    string
  >;
  leads: Array<{
    id: string;
    name: string;
    preview: string;
    needsReview: boolean;
    actionLabel?: string;
    actionHref?: string;
    statusLabel?: string;
    activityLabel?: string;
    href: string;
  }>;
  jobs: Array<{
    id: string;
    name: string;
    address: string;
    time: string;
    status: string;
    complete: boolean;
    href: string;
  }>;
  invoices: Array<{
    id: string;
    name: string;
    number: string;
    amount: string;
    due: string;
    href: string;
  }>;
};

function Arrow() {
  return (
    <svg
      className="today-arrow"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      aria-hidden="true"
    >
      <path d="M5 12h14m-6-6 6 6-6 6" />
    </svg>
  );
}

function Empty({ title, body }: { title: string; body: string }) {
  return (
    <div className="today-empty">
      <span className="today-empty-mark" aria-hidden="true">
        ✓
      </span>
      <strong>{title}</strong>
      <p>{body}</p>
    </div>
  );
}

export default function OwnerTodayView({
  orgName,
  dateLabel,
  pipeline,
  copy,
  counts,
  links,
  leads,
  jobs,
  invoices,
}: OwnerTodayProps) {
  return (
    <div className="today-workspace">
      <div className="fieldboard-hero">
        <header className="today-heading">
          <div>
            <p className="today-date">
              {dateLabel} <span aria-hidden="true">/</span> {orgName}
            </p>
            <h1>{copy.title}</h1>
            <p className="today-subtitle">{copy.subtitle}</p>
          </div>
          <div className="fieldboard-actions">
            <Link href={links.addJob} className="btn primary" prefetch={false}>
              <span aria-hidden="true">＋</span> {copy.addJob}
            </Link>
            {pipeline && (
              <Link
                href={pipeline.href}
                className="fieldboard-link"
                prefetch={false}
              >
                {pipeline.label} <Arrow />
              </Link>
            )}
          </div>
        </header>
        <nav className="today-overview" aria-label={copy.title}>
          <a
            href="#today-attention"
            className={
              counts.attention
                ? "today-overview-item has-attention"
                : "today-overview-item"
            }
          >
            <span>{copy.attention}</span>
            <strong>{counts.attention}</strong>
            <small>{copy.attentionHint}</small>
            <Arrow />
          </a>
          <a href="#today-schedule" className="today-overview-item">
            <span>{copy.schedule}</span>
            <strong>{counts.jobs}</strong>
            <small>{copy.scheduleHint}</small>
            <Arrow />
          </a>
          <a href="#today-payments" className="today-overview-item">
            <span>{copy.overdue}</span>
            <strong>{counts.overdue}</strong>
            <small>{copy.overdueHint}</small>
            <Arrow />
          </a>
        </nav>
      </div>

      <nav className="today-action-rail" aria-label={copy.more}>
        <Link href={links.newLead} prefetch={false}>
          <span className="today-action-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24">
              <circle cx="9" cy="8" r="3" />
              <path d="M3 20v-2a6 6 0 0 1 12 0v2m3-13v6m-3-3h6" />
            </svg>
          </span>
          <span>{copy.newLead}</span>
          <Arrow />
        </Link>
        <Link href={links.estimates} prefetch={false}>
          <span className="today-action-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24">
              <path d="M7 3h10l3 3v15H4V3h3m1 6h8m-8 4h8m-8 4h5" />
            </svg>
          </span>
          <span>{copy.estimates}</span>
          <Arrow />
        </Link>
        <Link
          href={links.fieldNotes}
          className="today-action-scan"
          prefetch={false}
        >
          <span className="today-action-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24">
              <path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5M7 8h10M7 12h10m-10 4h6" />
            </svg>
          </span>
          <span>
            {copy.scanNotes}
            <small>{copy.scanNotesHint}</small>
          </span>
          <span className="today-ai-badge">AI</span>
        </Link>
        <Link href={links.invoices} prefetch={false}>
          <span className="today-action-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24">
              <path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3Zm3 5h6m-6 4h6m-6 4h3" />
            </svg>
          </span>
          <span>{copy.invoices}</span>
          <Arrow />
        </Link>
      </nav>

      <div className="today-columns">
        <div className="today-main">
          <section
            className="today-panel"
            id="today-attention"
            aria-labelledby="today-attention-title"
          >
            <header className="today-panel-header">
              <h2 id="today-attention-title">
                {copy.attention}{" "}
                {counts.attention > 0 && (
                  <span className="today-count">{counts.attention}</span>
                )}
              </h2>
              <Link href={links.inbox} prefetch={false}>
                {copy.inbox} <Arrow />
              </Link>
            </header>
            {leads.length ? (
              <ul className="today-rows">
                {leads.map((lead) => (
                  <li key={lead.id} className="today-attention-row">
                    <Link
                      href={lead.href}
                      className="today-person-row"
                      prefetch={false}
                    >
                      <span className="today-avatar" aria-hidden="true">
                        {lead.name.trim().slice(0, 1).toLocaleUpperCase()}
                      </span>
                      <span className="today-row-copy">
                        <strong>{lead.name}</strong>
                        <span className="today-preview">{lead.preview}</span>
                        <small>
                          {lead.statusLabel ||
                            (lead.needsReview ? copy.review : copy.message)}
                          {lead.activityLabel && ` · ${lead.activityLabel}`}
                        </small>
                      </span>
                    </Link>
                    <a
                      className="today-attention-action"
                      href={lead.actionHref || lead.href}
                      aria-label={`${lead.actionLabel || copy.reply}: ${lead.name}`}
                    >
                      {lead.actionLabel || copy.reply}
                      <Arrow />
                    </a>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty
                title={copy.emptyAttention}
                body={copy.emptyAttentionBody}
              />
            )}
            {counts.attention > leads.length && (
              <Link className="today-footer-link" href={links.inbox}>
                {copy.countShown} <Arrow />
              </Link>
            )}
          </section>

          <section
            className="today-panel"
            id="today-schedule"
            aria-labelledby="today-schedule-title"
          >
            <header className="today-panel-header">
              <h2 id="today-schedule-title">{copy.schedule}</h2>
              <Link href={links.calendar} prefetch={false}>
                {copy.calendar} <Arrow />
              </Link>
            </header>
            {jobs.length ? (
              <ul className="today-rows">
                {jobs.map((job) => (
                  <li key={job.id}>
                    <Link
                      href={job.href}
                      className={`today-job-row${job.complete ? " is-complete" : ""}`}
                      prefetch={false}
                    >
                      <span className="today-job-time">{job.time}</span>
                      <span className="today-row-copy">
                        <strong>{job.name}</strong>
                        <span>{job.address}</span>
                      </span>
                      <span className="today-job-status">{job.status}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty title={copy.emptySchedule} body={copy.emptyScheduleBody} />
            )}
            {counts.jobs > jobs.length && (
              <Link className="today-footer-link" href={links.calendar}>
                {copy.jobsShown} <Arrow />
              </Link>
            )}
          </section>
        </div>

        <aside className="today-secondary">
          <section
            className="today-panel"
            id="today-payments"
            aria-labelledby="today-payments-title"
          >
            <header className="today-panel-header">
              <h2 id="today-payments-title">{copy.overdue}</h2>
            </header>
            {invoices.length ? (
              <>
                <div className="today-payment-total">
                  <strong>{counts.overdue}</strong>
                  <p>{copy.overdueHint}</p>
                </div>
                <ul className="today-rows">
                  {invoices.map((invoice) => (
                    <li key={invoice.id}>
                      <Link
                        href={invoice.href}
                        className="today-invoice-row"
                        prefetch={false}
                      >
                        <span className="today-row-copy">
                          <strong>{invoice.name}</strong>
                          <span>
                            {invoice.number} · {invoice.due}
                          </span>
                        </span>
                        <strong>{invoice.amount}</strong>
                      </Link>
                    </li>
                  ))}
                </ul>
                <Link className="today-footer-link" href={links.invoices}>
                  {copy.paymentAction}
                  <Arrow />
                </Link>
              </>
            ) : (
              <>
                <Empty
                  title={copy.emptyPayments}
                  body={copy.emptyPaymentsBody}
                />
                <Link className="today-footer-link" href={links.invoices}>
                  {copy.invoices}
                  <Arrow />
                </Link>
              </>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
