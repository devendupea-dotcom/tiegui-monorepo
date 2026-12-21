"use client";

import Link from "next/link";
import { useId, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { managerActions, todayActionHref, todayActions, type TodayActionId, type TodayWorkspace } from "@/lib/today-actions";
import { trapDialogFocus } from "@/lib/dialog-focus";
import { QUICK_ADD_LEAD_EVENT } from "@/lib/workspace-quick-add";
import { navIcons } from "./client-portal-nav";
import styles from "./today-actions.module.css";

type Company = { id: string; name: string; portalVertical: string; endeavor: boolean };
type Props = {
  mobile: boolean;
  workQueueHref?: string;
  paymentsAnchor?: boolean;
} & ({ workspace: TodayWorkspace; companies?: never } | { workspace?: never; companies: Company[] });

const paths = {
  addLead: "M15 20a6 6 0 0 0-12 0M9 12a4 4 0 1 0 0-8 4 4 0 1 0 0 8Zm9-4v6m-3-3h6",
  schedule: "M7 3v4m10-4v4M4 10h16M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Zm7 8v5m-2.5-2.5h5",
  estimate: "M6 3h9l4 4v14H5V3h1Zm8 0v5h5M9 12h6m-6 4h4",
  fieldNotes: "M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5M7 8h10M7 12h10m-10 4h6",
  block: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v5l3 2",
  newInvoice: "M6 3h9l4 4v14H5V3h1Zm8 0v5h5M12 11v6m-3-3h6",
  invoices: "M5 3h14v18l-3.5-2.5L12 21l-3.5-2.5L5 21ZM8.5 8h7m-7 4h5",
  all: "M4 4h6v6H4zm10 0h6v6h-6zM4 14h6v6H4zm10 0h6v6h-6z",
};

export function todayActionIcon(id: TodayActionId | "all") {
  if (id === "inbox" || id === "jobs" || id === "calendar" || id === "builder") return navIcons[id];
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d={paths[id]} /></svg>;
}

function internalWorkspace(company: Company): TodayWorkspace {
  return { orgId: company.id, portalVertical: company.portalVertical, internalUser: true, role: "OWNER", endeavor: company.endeavor };
}

export default function TodayActions({ workspace, companies, mobile, workQueueHref, paymentsAnchor }: Props) {
  const t = useTranslations("appNav");
  const focus = useTranslations("dashboard.focus");
  const es = useLocale().startsWith("es");
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const [companyId, setCompanyId] = useState("");
  const [pending, setPending] = useState<TodayActionId | "all" | null>(null);
  const picker = useRef<HTMLDialogElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const company = companies?.find(row => row.id === companyId);
  const active = workspace ?? (company && internalWorkspace(company));
  const model = active && todayActions(active, mobile);
  const labels = {
    addLead: active?.endeavor && !active.internalUser ? (es ? "Añadir consulta" : "Add inquiry") : (es ? "Agregar lead" : "Add lead"),
    schedule: es ? "Agendar trabajo" : "Schedule job",
    block: es ? "Bloquear tiempo" : "Block time",
    estimate: es ? "Nuevo estimado" : focus("newEstimate"),
    newInvoice: es ? "Nueva factura" : "New invoice",
    invoices: focus("invoices"),
    fieldNotes: focus("scanNotes"),
    inbox: t("inbox"), jobs: t(active?.endeavor ? "endeavorInquiries" : "jobs"),
    calendar: t("calendar"), builder: t("endeavorProjects"),
    all: es ? "Ver todo" : "All tools",
  };
  const choose = es ? "Elegir empresa" : "Choose company";
  function pick(action: typeof pending, trigger: HTMLButtonElement) {
    trigger.focus({ preventScroll: true });
    setPending(action);
    picker.current?.showModal();
  }
  if (companies?.length === 0) return null;

  return (
    <nav className={styles.actions} aria-label={focus("quickActions")} data-today-actions="" data-workspace-no-fade>
      {companies && (
        <div className={styles.heading}>
          <h1>{es ? "Hoy en HQ" : "Today in HQ"}</h1>
          <button data-glass="" className={styles.company} type="button" aria-haspopup="dialog" onClick={event => pick(null, event.currentTarget)}>
            <span>{company?.name ?? choose}</span>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
          </button>
        </div>
      )}
      <div className={styles.grid} data-compact={model && model.actions.length <= 3 ? true : undefined}>
        {model ? model.actions.map(({ id: key, href }) => key === "addLead" && workspace ? (
          <button key={key} type="button" className={styles.tile} data-quick-action={key} aria-haspopup="dialog"
            onClick={event => window.dispatchEvent(new CustomEvent(QUICK_ADD_LEAD_EVENT, { detail: { trigger: event.currentTarget } }))}>
            {todayActionIcon(key)}<span>{labels[key]}</span>
          </button>
        ) : (
          <Link key={key} href={href} prefetch={false} className={styles.tile} data-quick-action={key}
            id={key === "invoices" && paymentsAnchor ? "today-payments" : undefined}>
            {todayActionIcon(key)}<span>{labels[key]}</span>
          </Link>
        )) : managerActions.map(key => (
          <button key={key} type="button" className={styles.tile} data-quick-action={key} aria-haspopup="dialog"
            onClick={event => pick(key, event.currentTarget)}>{todayActionIcon(key)}<span>{labels[key]}</span></button>
        ))}
        {(!model || model.tools.length > 0) && (
          <button type="button" ref={toggle} className={styles.tile} data-quick-action="all"
            aria-expanded={expanded} aria-controls={id} aria-haspopup={!model ? "dialog" : undefined}
            onClick={event => model ? setExpanded(!expanded) : pick("all", event.currentTarget)}>
            {todayActionIcon("all")}<span>{labels.all}</span>
          </button>
        )}
      </div>
      <div id={id} className={styles.tools} hidden={!expanded} onKeyDown={event => {
        if (event.key === "Escape") { setExpanded(false); toggle.current?.focus(); }
      }}>
        {expanded && model?.tools.map(tool => (
          <Link key={tool.id} href={tool.href} prefetch={false} data-quick-tool={tool.id}>
            {navIcons[tool.id]}<span>{t(tool.labelKey)}</span>
          </Link>
        ))}
        {expanded && workQueueHref && <Link href={workQueueHref} prefetch={false} data-quick-tool="queue">
          {navIcons.today}<span>{es ? "Cola de trabajo" : "Work queue"}</span>
        </Link>}
      </div>
      {companies && (
        <dialog className={styles.picker} ref={picker} aria-labelledby={id + "-title"} onKeyDown={trapDialogFocus}
          onClick={event => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
          <header>
            <h2 id={id + "-title"}>{pending ? labels[pending] : choose}</h2>
            <button type="button" data-glass="" onClick={() => picker.current?.close()}>{es ? "Cancelar" : "Cancel"}</button>
          </header>
          {pending && <p>{choose}</p>}
          <div>
            {companies.map(row => {
              // HQ has no implicit company. Resolve every destination against the chosen row.
              const href = pending && pending !== "all"
                ? todayActionHref(pending, internalWorkspace(row), mobile)
                : null;
              return href ? (
                <Link key={row.id} prefetch={false} href={href} onClick={() => picker.current?.close()}>{row.name}</Link>
              ) : (
                <button key={row.id} type="button" onClick={() => {
                  setCompanyId(row.id);
                  setExpanded(pending === "all");
                  picker.current?.close();
                }}>{row.name}</button>
              );
            })}
          </div>
        </dialog>
      )}
    </nav>
  );
}
