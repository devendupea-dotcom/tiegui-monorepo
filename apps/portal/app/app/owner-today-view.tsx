import DirectionsLink from "@/app/_components/directions-link";
import Link from "next/link";

export type OwnerTodayProps = {
  orgName: string;
  focus: {
    kind: "visit" | "lead" | "invoice" | "plan";
    eyebrow: string;
    title: string;
    detail: string;
    actionLabel: string;
    actionHref: string;
    directionAddress?: string | null;
  };
  dateLabel: string;
  pipeline?: { label: string; href: string };
  copy: Record<
    | "title"
    | "subtitle"
    | "attention"
    | "attentionHint"
    | "nextMove"
    | "nextStop"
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
    | "quickActions"
    | "newEstimate"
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
    | "newEstimate"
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
    isNext: boolean;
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
  focus,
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
        <header className="today-heading workspace-glass-heading" data-workspace-no-fade>
          <svg className="today-site-sketch" viewBox="0 0 250 140" fill="none" aria-hidden="true">
            <g stroke="currentColor" strokeWidth="1">
              <path d="M8 111 85 65l59 32 97-49M8 122l77-46 59 32 97-49M49 134l36-22 59 32" opacity=".4"/>
              <path d="m64 69 56-33 67 36-55 33-68-36Zm0 0V49l56-33 67 36v20m-67-56v20m12 49v20m0-20 55-33M64 49l68 36"/>
              <path d="M39 27h140M33 34V19m151 15V19M85 10v127m59-127v127" strokeDasharray="3 4" opacity=".5"/>
              <circle cx="64" cy="69" r="3"/><circle cx="132" cy="105" r="3"/><circle cx="187" cy="72" r="3"/>
            </g>
          </svg>
          <div>
            <p className="today-date">
              <span className="today-date-org">{orgName}</span>
              <span className="today-date-day">{dateLabel}</span>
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
      </div>

      <nav className="today-action-rail" aria-label={copy.quickActions} data-workspace-no-fade>
        <Link href={links.newEstimate} prefetch={false}>
          <span className="today-action-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24">
              <path d="M4 3h11l4 4v14H4V3Zm8 6v8m-4-4h8" />
            </svg>
          </span>
          <span>{copy.newEstimate}</span>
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

      <section className="today-next-move workspace-glass-feature" data-kind={focus.kind} aria-labelledby="today-next-move-label" data-workspace-no-fade>
        <span className="today-move-mark" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65">
            {focus.kind === "visit" ? <path d="m4 11 16-7-7 16-2-7-7-2Z" /> : <path d="M4 6h8m-8 6h16M4 18h8m4-12 4 0m-4 12 4 0" />}
          </svg>
        </span>
        <div className="today-move-copy">
          <div className="today-move-meta">
            <h2 id="today-next-move-label">{copy.nextMove}</h2>
            <span>{focus.eyebrow}</span>
          </div>
          <strong>{focus.title}</strong>
          <p>{focus.detail}</p>
        </div>
        <div className="today-move-actions">
          {focus.actionHref.startsWith("tel:") ? (
            <a className="btn primary" href={focus.actionHref}>{focus.actionLabel} <Arrow /></a>
          ) : (
            <Link className="btn primary" href={focus.actionHref} prefetch={false}>{focus.actionLabel} <Arrow /></Link>
          )}
          {focus.kind === "visit" && <DirectionsLink address={focus.directionAddress} />}
        </div>
      </section>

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
                      className={`today-job-row${job.complete ? " is-complete" : ""}${job.isNext ? " is-next" : ""}`}
                      prefetch={false}
                    >
                      <span className="today-job-time">{job.time}</span>
                      <span className="today-row-copy">
                        <strong>{job.name}</strong>
                        <span>{job.address}</span>
                      </span>
                      <span className="today-job-status">{job.isNext ? copy.nextStop : job.status}</span>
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
