"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useLocale } from "next-intl";
import { trapDialogFocus } from "@/lib/dialog-focus";
import { tourTopics, type TourTopic } from "@/lib/tour-topics";
import type { TodayWorkspace } from "@/lib/today-actions";
import { navIcons } from "./client-portal-nav";
import { todayActionIcon } from "./today-actions";
import styles from "./tour-dialog.module.css";

function buttonIcon(icon: TourTopic["items"][number]["icon"]) {
  switch (icon) {
    case "addLead": case "schedule": case "estimate": case "fieldNotes":
    case "block": case "newInvoice": case "invoices": case "all":
      return todayActionIcon(icon);
    case "preferences": return navIcons.settings;
    case "company": return <svg viewBox="0 0 24 24"><path d="M3 21h18M6 21V4h10v17M16 10h4v11M9 8h1m2 0h1M9 12h1m2 0h1M10 21v-5h2v5" /></svg>;
    case "language": return <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/></svg>;
    case "bell": return <svg viewBox="0 0 24 24"><path d="M5 10a7 7 0 0 1 14 0c0 5 2 5 2 7H3c0-2 2-2 2-7Zm5 10q2 3 4 0"/></svg>;
    case "search": return <svg viewBox="0 0 24 24"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg>;
    case "new": return <svg viewBox="0 0 24 24"><path d="M4 12h16M12 4v16"/></svg>;
    default: return navIcons[icon];
  }
}

type Props = { workspace: TodayWorkspace; hq: boolean; marker?: string; onClose: () => void };

export default function TourDialog({ workspace, hq, marker, onClose }: Props) {
  const es = useLocale().startsWith("es");
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const id = useId();
  const [index, setIndex] = useState(0);
  const steps = tourTopics(workspace, hq, es);
  const current = steps[index];
  const last = index === steps.length - 1;

  useEffect(() => {
    const panel = dialog.current;
    if (!panel || panel.open) return;
    panel.showModal();
    if (marker) document.cookie = marker + "=; Path=/; Max-Age=0; SameSite=Lax";
  }, [marker]);

  useEffect(() => {
    body.current?.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, [index]);

  if (!current) return null;

  return (
    <dialog className={styles.dialog} data-app-tour ref={dialog} aria-labelledby={id}
      onKeyDown={trapDialogFocus} onClose={onClose}>
      <header className={styles.header}>
        <span>{es ? "Recorrido" : "App tour"} · {index + 1} {es ? "de" : "of"} {steps.length}</span>
        <button type="button" data-tour-skip onClick={() => dialog.current?.close()}>
          {es ? "Omitir" : "Skip tour"}
        </button>
      </header>
      <div className={styles.progress} aria-hidden="true">
        {steps.map((step, i) => <span key={step.title} data-filled={i <= index || undefined} />)}
      </div>
      <div className={styles.body} ref={body}>
        <h2 ref={heading} id={id} tabIndex={-1}>{current.title}</h2>
        <p>{current.intro}</p>
        <ul>
          {current.items.map(({ icon, label, detail }) => (
            <li key={icon}>
              <span className={styles.icon} data-glass="sample" aria-hidden="true">{buttonIcon(icon)}</span>
              <div><strong>{label}</strong><p>{detail}</p></div>
            </li>
          ))}
        </ul>
      </div>
      <footer className={styles.footer}>
        {index > 0 && <button type="button" data-glass="" data-tour-back onClick={() => setIndex(index - 1)}>
          {es ? "Atrás" : "Back"}
        </button>}
        <button type="button" data-glass="primary" data-tour-next
          onClick={() => last ? dialog.current?.close() : setIndex(index + 1)}>
          {last ? (es ? "Finalizar" : "Finish") : (es ? "Siguiente" : "Next")}
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d={last ? "m4 12 5 5L20 6" : "M4 12h16m-7-7 7 7-7 7"} />
          </svg>
        </button>
      </footer>
    </dialog>
  );
}
