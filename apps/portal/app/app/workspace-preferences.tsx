"use client";

import { useEffect, useRef } from "react";
import { useLocale } from "next-intl";
import ThemeToggle from "./theme-toggle";
import LocaleToggle from "./locale-toggle";
import AccentPicker from "./accent-picker";

export default function WorkspacePreferences({ accountId }: { accountId?: string }) {
  const detailsRef = useRef<HTMLDetailsElement>(null);
  const spanish = useLocale().startsWith("es");

  useEffect(() => {
    const closeOutside = (event: Event) => {
      const details = detailsRef.current;
      if (
        details?.open &&
        event.target instanceof Node &&
        !details.contains(event.target)
      )
        details.open = false;
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
    };
  }, []);

  return (
    <details
      ref={detailsRef}
      className="workspace-preferences"
      onKeyDown={(event) => {
        if (event.key === "Escape" && detailsRef.current?.open) {
          event.preventDefault();
          event.stopPropagation();
          detailsRef.current.open = false;
          detailsRef.current.querySelector("summary")?.focus();
        }
      }}
    >
      <summary aria-label={spanish ? "Preferencias" : "Preferences"}>
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          aria-hidden="true"
        >
          <path d="M4 7h5m4 0h7M4 17h9m4 0h3" />
          <circle cx="11" cy="7" r="2" />
          <circle cx="15" cy="17" r="2" />
        </svg>
        <span>{spanish ? "Preferencias" : "Preferences"}</span>
      </summary>
      <div className="workspace-preferences-panel">
        <p>{spanish ? "Apariencia" : "Appearance"}</p>
        <ThemeToggle accountId={accountId} />
        {accountId && <AccentPicker key={accountId} accountId={accountId} />}
        <p>{spanish ? "Idioma" : "Language"}</p>
        <LocaleToggle />
      </div>
    </details>
  );
}
