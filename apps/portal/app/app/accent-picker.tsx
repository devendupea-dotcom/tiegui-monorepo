"use client";

import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { useLocale } from "next-intl";
import { defaultWorkspaceAccent, parseWorkspaceAccent, workspaceAccentStorageKey, workspaceAccents, type WorkspaceAccent } from "@/lib/workspace-accent";
import styles from "./accent-picker.module.css";

const ACCENT_CHANGE = "tiegui-workspace-accent-change";
const labels = {
  orange: ["Orange", "Naranja"],
  red: ["Red", "Rojo"],
  gold: ["Gold", "Dorado"],
  ocean: ["Ocean", "Océano"],
  forest: ["Forest", "Bosque"],
  iris: ["Iris", "Iris"],
} as const;

function serverAccent(): WorkspaceAccent {
  return defaultWorkspaceAccent;
}

export default function AccentPicker({ accountId }: { accountId: string }) {
  const spanish = useLocale().startsWith("es");
  const id = useId();
  const pickerRef = useRef<HTMLFieldSetElement>(null);
  const [temporaryAccent, setTemporaryAccent] = useState<WorkspaceAccent | null>(null);
  const storageKey = workspaceAccentStorageKey(accountId);

  const readAccent = useCallback(() => {
    try {
      return parseWorkspaceAccent(window.localStorage.getItem(storageKey));
    } catch {
      return defaultWorkspaceAccent;
    }
  }, [storageKey]);
  const subscribe = useCallback((onChange: () => void) => {
    function handleStorage(event: StorageEvent) {
      if (event.key === null || event.key === storageKey) onChange();
    }
    window.addEventListener("storage", handleStorage);
    window.addEventListener(ACCENT_CHANGE, onChange);
    return () => {
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener(ACCENT_CHANGE, onChange);
    };
  }, [storageKey]);
  const savedAccent = useSyncExternalStore(subscribe, readAccent, serverAccent);
  const accent = temporaryAccent ?? savedAccent;

  useEffect(() => {
    const scope = pickerRef.current?.closest<HTMLElement>("[data-workspace-appearance]");
    if (!scope) return;
    scope.dataset.workspaceAccent = accent;
    return () => { delete scope.dataset.workspaceAccent; };
  }, [accent]);

  function changeAccent(next: WorkspaceAccent) {
    try {
      window.localStorage.setItem(storageKey, next);
      setTemporaryAccent(null);
      window.dispatchEvent(new Event(ACCENT_CHANGE));
    } catch {
      setTemporaryAccent(next);
    }
  }

  const descriptionId = `${id}-description`;
  return (
    <fieldset ref={pickerRef} className={styles.picker} aria-describedby={descriptionId}>
      <legend>{spanish ? "Color de acento" : "Accent color"}</legend>
      <div className={styles.options}>
        {workspaceAccents.map((option) => (
          <label className={styles.option} key={option} data-accent-swatch={option}>
            <input type="radio" name={id} value={option} checked={accent === option} onChange={() => changeAccent(option)} />
            <span className={styles.swatch} aria-hidden="true" />
            <span>{labels[option][spanish ? 1 : 0]}</span>
          </label>
        ))}
      </div>
      <p id={descriptionId} className={styles.help}>
        {temporaryAccent
          ? (spanish ? "Este navegador solo puede aplicar el color en esta pestaña." : "Your browser can only apply this color in this tab.")
          : (spanish ? "Solo para tu cuenta en este navegador." : "Just for your account in this browser.")}
      </p>
    </fieldset>
  );
}
