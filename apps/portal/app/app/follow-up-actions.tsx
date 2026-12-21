"use client";

import { useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import styles from "./follow-up-actions.module.css";

type Props = {
  orgId: string;
  dueAt: string;
  spanish: boolean;
  onChange?: (next: string | null) => void;
} & ({ leadId: string; estimateId?: never } | { estimateId: string; leadId?: never });

export default function FollowUpActions(props: Props) {
  const { orgId, dueAt, spanish: es, onChange } = props;
  const router = useRouter();
  const id = useId();
  const busy = useRef(false);
  const [pending, setPending] = useState(false);
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [finished, setFinished] = useState(false);
  const snooze = useRef<HTMLButtonElement>(null);

  async function update(days?: number) {
    if (busy.current || finished) return;
    busy.current = true;
    setPending(true);
    setNotice("");
    const date = new Date(Math.max(Date.now(), Date.parse(dueAt)));
    if (days) date.setDate(date.getDate() + days);
    const until = days ? date.toISOString() : null;
    const path = props.estimateId
      ? "/api/estimates/" + encodeURIComponent(props.estimateId)
      : "/api/leads/" + encodeURIComponent(props.leadId!);
    try {
      const response = await fetch(path + "/follow-up", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orgId, expectedAt: dueAt, action: days ? "snooze" : "done", until }),
        signal: AbortSignal.timeout(15000),
      });
      if (response.status === 409) {
        setNotice(es ? "El recordatorio cambió. Actualiza la página." : "Reminder changed. Refresh to see the latest.");
        router.refresh();
        return;
      }
      if (!response.ok || !(await response.json()).ok) throw new Error();
      setOpen(false);
      setFinished(true);
      setNotice(days ? (es ? "Pospuesto" : "Snoozed") : (es ? "Listo" : "Done"));
      if (onChange) onChange(until);
      else router.refresh();
    } catch {
      setNotice(es ? "No se pudo confirmar. Actualiza o vuelve a intentar." : "Couldn’t confirm. Refresh or try again.");
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  return (
    <div className={styles.controls} data-follow-up-actions aria-busy={pending}>
      {!finished && <>
        <button type="button" disabled={pending} onClick={() => update()}>
          <svg width="15" height="15" viewBox="0 0 20 20" aria-hidden="true"><path d="m4 10 4 4 8-9" /></svg>
          {es ? "Listo" : "Done"}
        </button>
        <button ref={snooze} type="button" disabled={pending} aria-expanded={open} aria-controls={id}
          onClick={() => setOpen(value => !value)}>
          <svg width="15" height="15" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8" /><path d="M10 5v5l3 2" /></svg>
          {es ? "Posponer" : "Snooze"}
        </button>
        <div id={id} hidden={!open} className={styles.choices} onKeyDown={event => {
          if (event.key === "Escape") {
            event.stopPropagation();
            setOpen(false);
            snooze.current?.focus();
          }
        }}>
          {[1, 3, 7].map(days => (
            <button type="button" key={days} disabled={pending} onClick={() => update(days)}>
              {days === 1 ? (es ? "1 día" : "1 day") : days + (es ? " días" : " days")}
            </button>
          ))}
        </div>
      </>}
      <span role="status">{pending ? (es ? "Guardando…" : "Saving…") : notice}</span>
    </div>
  );
}
