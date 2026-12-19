"use client";

import { useId, useRef, useState, type FormEvent, type MouseEvent } from "react";
import {
  JOB_ADDRESS_MAX,
  JOB_CUSTOMER_NAME_MAX,
  JOB_NOTES_MAX,
  JOB_PROJECT_TYPE_MAX,
  type JobDetail,
} from "@/lib/job-records";
import { buildNewJobDraft } from "@/lib/new-job-draft";
import styles from "./new-job-dialog.module.css";

const saveUnconfirmed =
  "We couldn't confirm the save. Check the job list before trying again.";

export default function NewJobDialog({
  orgId,
  homebuilder,
  disabled,
  onCreated,
}: {
  orgId: string;
  homebuilder: boolean;
  disabled?: boolean;
  onCreated: (job: JobDetail) => void;
}) {
  const titleId = useId();
  const helpId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const inFlight = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const label = homebuilder ? "New build project" : "New job";

  function open(event: MouseEvent<HTMLButtonElement>) {
    event.currentTarget.focus({ preventScroll: true });
    form.current?.reset();
    setError(null);
    dialog.current?.showModal();
    title.current?.focus();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;

    const draft = buildNewJobDraft(orgId, new FormData(event.currentTarget));
    if (!draft.ok) {
      setError(draft.error);
      const field = event.currentTarget.elements.namedItem(draft.field);
      if (field instanceof HTMLElement) field.focus();
      return;
    }

    inFlight.current = true;
    setPending(true);
    setError(null);
    let created: JobDetail | null = null;
    try {
      const response = await fetch("/api/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(draft.draft),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.ok || !result.job?.id) {
        setError(
          response.status === 401
            ? "Your session ended. Sign in again before saving."
            : response.status === 403
              ? "You don't have permission to create a job in this workspace."
              : response.status === 400 && typeof result?.error === "string"
                ? result.error
                : saveUnconfirmed,
        );
      } else {
        created = result.job;
      }
    } catch {
      setError(saveUnconfirmed);
    } finally {
      inFlight.current = false;
      setPending(false);
    }
    if (created) {
      dialog.current?.close();
      onCreated(created);
    }
  }

  return (
    <>
      <button className="btn primary" type="button" aria-haspopup="dialog" disabled={disabled} onClick={open}>{label}</button>
      <dialog
        className={styles.dialog}
        ref={dialog}
        aria-labelledby={titleId}
        aria-describedby={helpId}
        onCancel={(event) => { if (inFlight.current) event.preventDefault(); }}
      >
        <form className={styles.form} ref={form} onSubmit={submit} aria-busy={pending}>
          <header>
            <h2 id={titleId} ref={title} tabIndex={-1}>{label}</h2>
            <p id={helpId} className="muted">
              Save an internal draft. Add scheduling, costs, and an estimate later. Nothing is sent to the customer.
            </p>
          </header>
          <label>
            Customer name
            <input name="customerName" autoComplete="section-project name" required maxLength={JOB_CUSTOMER_NAME_MAX} readOnly={pending} />
          </label>
          <label>
            Project location
            <input name="address" autoComplete="off" required maxLength={JOB_ADDRESS_MAX} readOnly={pending} />
            <small className="muted">Street address, or city and ZIP if the site isn’t set yet.</small>
          </label>
          <label>
            Project type
            <input name="projectType" required maxLength={JOB_PROJECT_TYPE_MAX} readOnly={pending} placeholder={homebuilder ? "Manufactured home" : "Patio installation"} />
          </label>
          <label>
            Internal notes (optional)
            <textarea name="notes" rows={2} maxLength={JOB_NOTES_MAX} readOnly={pending} />
          </label>
          {error ? <p className={styles.error} role="alert">{error}</p> : null}
          <footer className={styles.actions}>
            <button type="button" className="btn secondary" disabled={pending} onClick={() => dialog.current?.close()}>Cancel</button>
            <button type="submit" className="btn primary" disabled={pending}>{pending ? "Saving…" : "Save draft"}</button>
          </footer>
        </form>
      </dialog>
    </>
  );
}
