import Link from "next/link";
import type { ReactNode } from "react";
import { buildDirectionsHref } from "@/lib/lead-location";
import type { TodayWorkspace } from "@/lib/today-actions";
import TodayActions from "./today-actions";
import TodayRefresh from "./today-refresh";
import DailyCreateButton from "./daily-create-button";
import DailyTodayDisclosure from "./daily-today-disclosure";
import FollowUpActions from "./follow-up-actions";
import { splitTodayVisits, uniqueTodayItems } from "./daily-today-items";
import "./today.css";

export type Task = {
  id: string;
  name: string;
  preview: string;
  href: string;
  actionLabel: string;
  actionHref: string;
  activityLabel: string;
  statusLabel?: string;
  reminder?: { kind: "lead" | "estimate"; dueAt: string; canEdit: boolean; callHref?: string };
};

type Quotes = { rows: Task[]; count: number; href: string };
type Breakdown = { calls: number; replies: number; reminders: number };
type Visit = {
  id: string;
  name: string;
  address: string;
  customer?: string | null;
  time: string;
  status: string;
  complete: boolean;
  isNext: boolean;
  href: string;
};
type Invoice = {
  id: string;
  name: string;
  number: string;
  amount: string;
  due: string;
  href: string;
};

export type OwnerTodayProps = {
  workspace: TodayWorkspace;
  mobile: boolean;
  workQueueHref?: string;
  orgName: string;
  locale: string;
  dateLabel: string;
  prioritizeVisit: boolean;
  pipeline: { label: string; href: string };
  copy: Record<
    "title" | "attention" | "nextStop" | "schedule" | "overdue" | "overdueHint"
    | "inbox" | "calendar" | "emptyAttention" | "emptySchedule"
    | "paymentAction"
    | "countShown" | "jobsShown" | "openInvoice",
    string
  >;
  counts: { attention: number; jobs: number; overdue: string; invoices: number };
  links: Record<"inbox" | "calendar" | "invoices", string>;
  leads: Task[];
  jobs: Visit[];
  invoices: Invoice[];
  quotes: Quotes;
  breakdown: Breakdown;
};

const icons = {
  arrow: "M4 12h16m-7-7 7 7-7 7",
  next: "m9 5 7 7-7 7",
  reply: "m10 5-7 7 7 7v-4c5 0 8 0 11 4 0-7-4-10-11-10V5Z",
  invoice: "M5 3h14v19l-4-3-3 3-3-3-4 3V3Zm4 5h6m-6 4h6m-6 4h3",
  clock: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v5l3 2",
  pin: "M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0ZM15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z",
  directions: "m3 11 18-8-8 18-2-8-8-2Z",
};

function Icon({ name }: { name: keyof typeof icons }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={icons[name]} />
    </svg>
  );
}

export function TaskRow({ task, primary, invoice = false, orgId, spanish }: {
  task: Task; primary: boolean; invoice?: boolean; orgId: string; spanish: boolean;
}) {
  const initials = task.name.trim().split(/\s+/).slice(0, 2).map(word => Array.from(word)[0]).join("").toLocaleUpperCase();
  const phone = task.actionHref.startsWith("tel:");
  const label = primary && !invoice && !phone && !task.reminder
    ? <><Icon name="reply" />{task.actionLabel}</>
    : <>{task.actionLabel}<Icon name="arrow" /></>;
  const action = primary ? "day-action day-primary" : "day-action";
  const record = (
    <span className="day-record">
      <span className="day-person"><strong>{task.name}</strong><small>{task.activityLabel}</small></span>
      <span className="day-preview">{task.preview}</span>
      {task.statusLabel && <small>{task.statusLabel}</small>}
    </span>
  );
  return (
    <article className="day-task" data-invoice={invoice || undefined} data-reminder={task.reminder?.kind}>
      <span aria-hidden="true" className="day-face">{invoice ? <Icon name="invoice" /> : task.reminder ? <Icon name="clock" /> : initials}</span>
      {task.reminder ? (
        <div>
          <Link className="day-thread" href={task.href} prefetch={false}>{record}</Link>
          <div className="day-follow-actions">
            <Link className={action} href={task.actionHref} prefetch={false}>{label}</Link>
            {task.reminder.callHref && <a className="day-action" href={task.reminder.callHref}>{spanish ? "Llamar" : "Call"}</a>}
            {task.reminder.canEdit && (
              <FollowUpActions key={task.reminder.dueAt} orgId={orgId} spanish={spanish} dueAt={task.reminder.dueAt}
                {...(task.reminder.kind === "lead" ? { leadId: task.id } : { estimateId: task.id })} />
            )}
          </div>
        </div>
      ) : phone ? (
        <div>
          <Link className="day-thread" href={task.href} prefetch={false}>{record}</Link>
          <a className={action} href={task.actionHref} aria-label={task.actionLabel + " · " + task.name}>{label}</a>
        </div>
      ) : (
        <Link className="day-thread" href={task.actionHref} prefetch={false}>
          {record}
          <span className={action}>{label}</span>
        </Link>
      )}
    </article>
  );
}

function VisitCard({ visit, label, spanish }: { visit: Visit; label: string; spanish: boolean }) {
  // Never load a map or send an address before the user chooses directions.
  const directions = buildDirectionsHref(visit.address);
  return (
    <article className="day-stop">
      <div className="day-stop-meta">
        {directions && (
          <svg className="day-stop-art" aria-hidden="true" focusable="false" viewBox="0 0 420 90" preserveAspectRatio="xMidYMid slice">
            {/* Decorative street pattern only. Directions are opened explicitly below. */}
            <g transform="rotate(-12 210 45)" fill="none">
              <path fill="#c5dfc5" d="M-25-58H88V40H-25ZM287-70h68V26h-68zM195 85h108v65H195zM390-10h65v55h-65z" />
              <path stroke="#fff" strokeWidth="5" d="M-20 7h480M-20 43h485M-20 82h485M-20 115h485M46-64v225M93-65v210M156-70v230M210-70v230M270-70v230M321-70v230M375-70v230M413-70v230" />
              <path stroke="#fff" strokeWidth="11" d="M-10 130C115 111 66 43 158 43H295Q330 43 364-48" />
              <path stroke="#acd7e1" strokeWidth="16" d="M-40 73C28 69 94 67 123 15S188-16 232-43" />
            </g>
            <path d="M210 66c8-11 17-19 17-29a17 17 0 0 0-34 0c0 10 9 18 17 29Z" fill="currentColor" stroke="#fff" strokeWidth="2.5" />
            <path d="m202 37 8-7 8 7v8h-6v-5h-4v5h-6Z" fill="#fff" />
          </svg>
        )}
        <strong>{label}</strong>
        <span>{visit.time}</span>
      </div>
      <Link href={visit.href} prefetch={false} className="day-stop-link">
        <span><strong>{visit.name}</strong>{visit.customer && <small>{visit.customer}</small>}<small><Icon name="pin" />{visit.address}</small></span>
        <Icon name="next" />
      </Link>
      {directions && (
        <a className="day-directions" href={directions} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">
          <Icon name="directions" />{spanish ? "Cómo llegar" : "Directions"}
        </a>
      )}
    </article>
  );
}

type DailyListProps = Pick<OwnerTodayProps, "orgName" | "locale" | "dateLabel" | "leads" | "jobs"> & {
  workspace: TodayWorkspace;
  mobile: boolean;
  workQueueHref?: string;
  createOrgId?: string;
  canInvoice?: boolean;
  prioritizeVisit?: boolean;
  labels: Pick<OwnerTodayProps["copy"], "title" | "attention" | "schedule" | "calendar" | "nextStop" | "emptyAttention" | "emptySchedule" | "inbox">;
  leadCount: number;
  visitCount: number;
  inbox: string;
  calendar: string;
  moreLeads?: string;
  moreVisits?: string;
  moreLeadsHref?: string;
  quotes?: Quotes;
  breakdown?: Breakdown;
  billing?: {
    rows: Invoice[];
    count: number;
    total: string;
    totalLabel: string;
    action: string;
    href: string;
    openInvoice: string;
  };
  children?: ReactNode;
};

export function DailyTodayList({
  orgName, locale, dateLabel, workspace, mobile, workQueueHref, createOrgId, canInvoice = false, prioritizeVisit, labels, leads, jobs,
  leadCount, visitCount, inbox, calendar, moreLeads, moreLeadsHref, moreVisits, billing, children, quotes, breakdown,
}: DailyListProps) {
  const spanish = locale.startsWith("es");
  const messages = uniqueTodayItems(leads);
  const invoices = uniqueTodayItems(billing?.rows ?? []);
  const { next, rest } = splitTodayVisits(jobs);
  const tasks: { task: Task; invoice: boolean }[] = [
    ...messages.map(task => ({ task, invoice: false })),
    ...(quotes?.rows ?? []).map(task => ({ task, invoice: false })),
    ...invoices.map(row => ({
      invoice: true,
      task: {
        id: row.id, name: row.name, preview: row.amount + " · " + row.number,
        activityLabel: row.due, href: row.href, actionHref: row.href,
        actionLabel: billing?.openInvoice ?? row.number,
      },
    })),
  ];
  const [first, ...remaining] = tasks;
  const attentionCount = leadCount + (quotes?.count ?? 0) + (billing?.count ?? 0);
  const remainingCount = attentionCount - 1;
  const categories = [
    [breakdown?.reminders, spanish ? "Seguimientos" : "Follow-ups"],
    [breakdown?.calls, spanish ? "Llamadas perdidas" : "Missed calls"],
    [breakdown?.replies, spanish ? "Por responder" : "Replies needed"],
    [quotes?.count, spanish ? "Presupuestos" : "Estimates"],
    [billing?.count, spanish ? "Facturas vencidas" : "Overdue invoices"],
  ].filter(([count]) => count);
  const summary = [
    remainingCount > 0 && (spanish ? remainingCount + " más por revisar" : remainingCount + " more to review"),
    billing && billing.count > 0 && (spanish ? "Vencido: " + billing.total : billing.total + " overdue"),
  ].filter(Boolean).join(" · ");
  return (
    <div className="daily-today" data-workspace-no-fade>
      <TodayRefresh />
      <header className="day-heading">
        <div><h1>{labels.title}</h1><p>{dateLabel}</p></div>
        {createOrgId && <DailyCreateButton orgId={createOrgId} canInvoice={canInvoice} canAddLead={canInvoice || workspace.allowWorkerLeadCreate !== false} />}
      </header>
      <TodayActions key={workspace.orgId} workspace={workspace} mobile={mobile}
        paymentsAnchor={billing?.count === 0} workQueueHref={workQueueHref} />
      <div className="day-columns" data-priority-visit={prioritizeVisit || undefined}>
        <section id="today-attention" aria-labelledby="day-needs-title">
          <div className="day-subhead">
            <h2 id="day-needs-title">{labels.attention}<span>{attentionCount}</span></h2>
          </div>
          {categories.length > 1 && <ul className="day-breakdown">
            {categories.map(([count, text]) => <li key={text}>{text} <strong>{count}</strong></li>)}
          </ul>}
          {first ? (
            <TaskRow key={first.task.id} task={first.task} primary={!prioritizeVisit} invoice={first.invoice} orgId={workspace.orgId} spanish={spanish} />
          ) : (
            <div className="day-empty">
              <strong>{labels.emptyAttention}</strong>
              <Link href={inbox} prefetch={false}>{labels.inbox}<Icon name="arrow" /></Link>
            </div>
          )}
          {(remaining.length > 0 || moreLeads || (billing && billing.count > invoices.length) || (quotes && quotes.count > quotes.rows.length)) && (
            <DailyTodayDisclosure summary={summary} less={spanish ? "Mostrar menos" : "Show less"}>
              {remaining.map(({ task, invoice }) => (
                <TaskRow key={(invoice ? "invoice-" : task.reminder?.kind ?? "lead") + task.id} task={task} invoice={invoice} primary={false} orgId={workspace.orgId} spanish={spanish} />
              ))}
              {moreLeads && <Link className="day-more" href={moreLeadsHref ?? inbox} prefetch={false}>{moreLeads}<Icon name="arrow" /></Link>}
              {quotes && quotes.count > quotes.rows.length && <Link className="day-more" href={quotes.href} prefetch={false}>
                {spanish ? "Seguimientos de presupuestos" : "All estimate follow-ups"} ({quotes.count})<Icon name="arrow" />
              </Link>}
            </DailyTodayDisclosure>
          )}
          {billing && billing.count > 0 && (
            <Link id="today-payments" className="day-total" href={billing.href} prefetch={false} aria-label={billing.action + " · " + billing.totalLabel + " · " + billing.total}>
              <span>{billing.totalLabel}</span><strong>{billing.total}</strong><Icon name="next" />
            </Link>
          )}
        </section>
        <section id="today-schedule" aria-labelledby="day-schedule-title">
          <div className="day-subhead">
            <h2 id="day-schedule-title">{labels.schedule}<span>{visitCount}</span></h2>
            <Link href={calendar} prefetch={false}>{labels.calendar}<Icon name="arrow" /></Link>
          </div>
          {next && <VisitCard visit={next} label={labels.nextStop} spanish={spanish} />}
          {rest.map(visit => (
            <Link key={visit.id} className="day-visit" href={visit.href} prefetch={false}>
              <span>{visit.time}</span>
              <span><strong>{visit.name}</strong><small>{visit.customer ? visit.customer + " · " : ""}{visit.address} · {visit.status}</small></span>
              <Icon name="next" />
            </Link>
          ))}
          {!next && !rest.length && <div className="day-empty"><strong>{labels.emptySchedule}</strong></div>}
          {moreVisits && <Link className="day-more" href={calendar} prefetch={false}>{moreVisits}<Icon name="arrow" /></Link>}
        </section>
      </div>
      <footer className="day-footer" aria-label={orgName}>{children}</footer>
    </div>
  );
}

export default function OwnerTodayView({
  workspace, mobile, orgName, workQueueHref, locale, dateLabel, prioritizeVisit, pipeline, copy, counts, links, leads, jobs, invoices, quotes, breakdown,
}: OwnerTodayProps) {
  return (
    <DailyTodayList orgName={orgName} locale={locale} dateLabel={dateLabel} createOrgId={workspace.orgId} canInvoice={true}
      workspace={workspace} mobile={mobile} workQueueHref={workQueueHref}
      quotes={quotes} breakdown={breakdown} moreLeadsHref={links.inbox + "&lane=attention"}
      prioritizeVisit={prioritizeVisit} labels={copy} leads={leads} jobs={jobs}
      leadCount={counts.attention} visitCount={counts.jobs} inbox={links.inbox} calendar={links.calendar}
      moreLeads={counts.attention > leads.length ? copy.countShown : undefined}
      moreVisits={counts.jobs > jobs.length ? copy.jobsShown : undefined}
      billing={{ rows: invoices, count: counts.invoices, total: counts.overdue,
        totalLabel: copy.overdueHint, action: copy.paymentAction, href: links.invoices, openInvoice: copy.openInvoice }}
    >
      <nav className="day-shortcuts" aria-label={locale.startsWith("es") ? "Listas de trabajo" : "Work lists"}>
        {workQueueHref && <Link href={workQueueHref} prefetch={false}>{locale.startsWith("es") ? "Cola de trabajo" : "Work queue"}</Link>}
        <Link href={pipeline.href} prefetch={false}>{pipeline.label}</Link>
        <Link href={links.inbox} prefetch={false}>{copy.inbox}</Link>
      </nav>
    </DailyTodayList>
  );
}
