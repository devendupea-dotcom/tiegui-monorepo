"use client";

import Link from "next/link";
import { useId, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useLocale } from "next-intl";
import { trapDialogFocus } from "@/lib/dialog-focus";
import { buildWorkspaceHref, workspaceNavigationContext } from "@/lib/workspace-tools";
import { createPaths } from "@/lib/today-actions";
import { QUICK_ADD_LEAD_EVENT } from "@/lib/workspace-quick-add";
import { navIcons } from "./client-portal-nav";

export default function DailyCreateButton({ orgId, canInvoice = false, canAddLead = true }: { orgId: string; canInvoice?: boolean; canAddLead?: boolean }) {
  const es = useLocale().startsWith("es");
  const id = useId();
  const context = workspaceNavigationContext(useSearchParams(), orgId);
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [date, setDate] = useState("");
  const [open, setOpen] = useState(false);
  // Only dismissals return to New. Add lead and navigation take focus themselves.
  function dismiss() {
    dialog.current?.close();
    trigger.current?.focus({ preventScroll: true });
  }

  const calendar = (action: "schedule" | "block") =>
    createPaths[action] + (date ? "&quickDate=" + encodeURIComponent(date) : "");
  const choices = [
    ["calendar", es ? "Agendar trabajo" : "Schedule job", calendar("schedule")],
    ["dispatch", es ? "Bloquear tiempo" : "Block time", calendar("block")],
    ["estimates", es ? "Nuevo presupuesto" : "New estimate", createPaths.estimate],
    ["invoices", es ? "Nueva factura" : "New invoice", createPaths.newInvoice],
    ["fieldNotes", es ? "Notas de campo" : "Field notes", createPaths.fieldNotes],
  ] as const;

  return (
    <>
      <button type="button" className="daily-new" aria-haspopup="dialog" aria-expanded={open}
        aria-controls={id} ref={trigger} onClick={(event) => {
          event.currentTarget.focus({ preventScroll: true });
          setDate(document.querySelector<HTMLElement>("[data-calendar-day]")?.dataset.calendarDay || "");
          dialog.current?.showModal();
          setOpen(true);
        }}>
        <svg aria-hidden="true" viewBox="0 0 20 20"><path d="M10 4v12M4 10h12" /></svg>
        {es ? "Nuevo" : "New"}
      </button>
      <dialog className="daily-create" ref={dialog} id={id} aria-labelledby={id + "-title"}
        onKeyDown={trapDialogFocus}
        onCancel={(event) => { event.preventDefault(); dismiss(); }}
        onClose={(event) => { if (!event.currentTarget.open) setOpen(false); }}
        onClick={(event) => { if (event.target === event.currentTarget) dismiss(); }}>
        <div>
          <div className="daily-create-head">
            <h2 id={id + "-title"}>{es ? "Nuevo" : "New"}</h2>
            <button type="button" aria-label={es ? "Cerrar" : "Close"} onClick={dismiss}>
              <svg aria-hidden="true" viewBox="0 0 24 24"><path d="m6 6 12 12M6 18 18 6" /></svg>
            </button>
          </div>
          {canAddLead && <button type="button" onClick={() => {
            dialog.current?.close();
            window.dispatchEvent(new CustomEvent(QUICK_ADD_LEAD_EVENT, { detail: { trigger: trigger.current } }));
          }}>{navIcons.jobs}{es ? "Agregar lead" : "Add lead"}</button>}
          {choices.map(([icon, label, href]) => (icon === "invoices" && !canInvoice) || (icon === "fieldNotes" && !canAddLead) ? null : (
            <Link key={icon} href={buildWorkspaceHref(href, context)} prefetch={false}
              onClick={() => dialog.current?.close()}>{navIcons[icon]}{label}</Link>
          ))}
        </div>
      </dialog>
    </>
  );
}
