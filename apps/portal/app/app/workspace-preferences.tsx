"use client";

import { useId, useRef, useState } from "react";
import { useLocale } from "next-intl";
import { trapDialogFocus } from "@/lib/dialog-focus";
import ThemeToggle from "./theme-toggle";
import LocaleToggle from "./locale-toggle";
import AccentPicker from "./accent-picker";

export default function WorkspacePreferences({ accountId, initials }: { accountId?: string; initials?: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const id = useId();
  const spanish = useLocale().startsWith("es");
  const title = spanish ? "Preferencias" : "Preferences";

  function openPreferences() {
    const panel = dialog.current;
    if (!panel || panel.open) return;
    panel.showModal();
    setOpen(true);
    closeButton.current?.focus({ preventScroll: true });
  }

  return (
    <div className="workspace-preferences">
      <button
        ref={trigger}
        type="button"
        className="workspace-preferences-trigger"
        aria-label={title}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={`${id}-dialog`}
        onClick={openPreferences}
      >
        {initials ? <span className="daily-avatar" data-initials={initials} aria-hidden="true" /> : <>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
          <path d="M4 7h5m4 0h7M4 17h9m4 0h3" />
          <circle cx="11" cy="7" r="2" />
          <circle cx="15" cy="17" r="2" />
        </svg>
        <span>{title}</span>
        </>}
      </button>
      <dialog
        ref={dialog}
        id={`${id}-dialog`}
        className="workspace-preferences-panel"
        aria-labelledby={`${id}-title`}
        onKeyDown={trapDialogFocus}
        onClose={() => {
          setOpen(false);
          trigger.current?.focus({ preventScroll: true });
        }}
        onClick={(event) => {
          if (event.target !== event.currentTarget) return;
          const bounds = event.currentTarget.getBoundingClientRect();
          if (
            event.clientX < bounds.left || event.clientX > bounds.right ||
            event.clientY < bounds.top || event.clientY > bounds.bottom
          ) {
            event.currentTarget.close();
          }
        }}
      >
        <header className="workspace-preferences-header">
          <h2 id={`${id}-title`}>{title}</h2>
          <button ref={closeButton} type="button" onClick={() => dialog.current?.close()}>
            {spanish ? "Listo" : "Done"}
          </button>
        </header>
        <div className="workspace-preferences-body">
          <p>{spanish ? "Apariencia" : "Appearance"}</p>
          <ThemeToggle accountId={accountId} />
          {accountId && <AccentPicker key={accountId} accountId={accountId} />}
          <p>{spanish ? "Idioma" : "Language"}</p>
          <LocaleToggle />
        </div>
      </dialog>
    </div>
  );
}
