"use client";

import { useId, useRef } from "react";
import PendingSubmitButton from "@/components/forms/pending-submit-button";

export default function DeleteLeadDialog({
  action,
  title,
  description,
  cancel,
}: {
  action: () => Promise<void>;
  title: string;
  description: string;
  cancel: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const body = useId();

  return (
    <>
      <button className="btn secondary" type="button" onClick={() => dialog.current?.showModal()}>
        {title}
      </button>
      <dialog ref={dialog} aria-labelledby={heading} aria-describedby={body} className="card" style={{ maxWidth: "min(32rem, 92vw)" }}>
        <h2 id={heading}>{title}</h2>
        <p id={body}>{description}</p>
        <form action={action} className="quick-links">
          <button className="btn secondary" type="button" autoFocus onClick={() => dialog.current?.close()}>
            {cancel}
          </button>
          <PendingSubmitButton className="btn secondary text-danger">{title}</PendingSubmitButton>
        </form>
      </dialog>
    </>
  );
}
