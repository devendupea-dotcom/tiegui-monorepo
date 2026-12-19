"use client";

import { useLayoutEffect, useState } from "react";
import { useTranslations } from "next-intl";

type ThemePreference = "system" | "light" | "dark";

const LEGACY_MODE_KEY = "tiegui-theme";
const accents = ["orange", "red", "gold"] as const;
type Accent = (typeof accents)[number];
const DEFAULT_ACCENT: Accent = "orange";

function readStorage(key: string) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function saveStorage(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Keep the current selection usable when the browser blocks storage.
  }
}

function parseMode(value: string | null): ThemePreference {
  return value === "light" || value === "dark" ? value : "system";
}

function parseAccent(value: string | null): Accent {
  return accents.find((accent) => accent === value) ?? DEFAULT_ACCENT;
}

function resolveSystemTheme(): "light" | "dark" {
  if (typeof window === "undefined") {
    return "light";
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function resolveTheme(preference: ThemePreference): "light" | "dark" {
  return preference === "system" ? resolveSystemTheme() : preference;
}

function applyMode(preference: ThemePreference) {
  const resolved = resolveTheme(preference);
  const root = document.documentElement;
  root.dataset.theme = resolved;
  root.style.colorScheme = resolved;
  root.classList.toggle("dark", resolved === "dark");
}

export default function ThemeToggle({ userId }: { userId: string }) {
  const t = useTranslations("themeToggle");
  const storageKey = `tiegui-appearance:${userId}`;
  const [mode, setMode] = useState<ThemePreference>("system");
  const [accent, setAccent] = useState<Accent>(DEFAULT_ACCENT);

  useLayoutEffect(() => {
    const modeKey = `${storageKey}:mode`;
    const accentKey = `${storageKey}:accent`;
    const legacyMode = parseMode(readStorage(LEGACY_MODE_KEY));
    const root = document.documentElement;

    function loadPreferences() {
      const currentMode = parseMode(readStorage(modeKey) ?? legacyMode);
      const currentAccent = parseAccent(readStorage(accentKey));
      setMode(currentMode);
      setAccent(currentAccent);
      applyMode(currentMode);
      root.dataset.accent = currentAccent;
    }

    function handleStorage(event: StorageEvent) {
      if (event.key === null || event.key === modeKey || event.key === accentKey) {
        loadPreferences();
      }
    }

    loadPreferences();
    window.addEventListener("storage", handleStorage);
    return () => {
      window.removeEventListener("storage", handleStorage);
      delete root.dataset.accent;
      applyMode(legacyMode);
    };
  }, [storageKey]);

  useLayoutEffect(() => {
    if (mode !== "system") return;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const updateSystemMode = () => applyMode("system");
    media.addEventListener("change", updateSystemMode);
    return () => media.removeEventListener("change", updateSystemMode);
  }, [mode]);

  function updateMode(next: ThemePreference) {
    setMode(next);
    saveStorage(`${storageKey}:mode`, next);
    applyMode(next);
  }

  function updateAccent(next: Accent) {
    setAccent(next);
    saveStorage(`${storageKey}:accent`, next);
    document.documentElement.dataset.accent = next;
  }

  return (
    <>
      <div className="theme-toggle" role="group" aria-label={t("groupLabel")}>
        {(["system", "light", "dark"] as const).map((option) => (
          <button
            key={option}
            type="button"
            className={`theme-toggle-btn ${mode === option ? "active" : ""}`}
            aria-pressed={mode === option}
            onClick={() => updateMode(option)}
          >
            {t(option === "system" ? "auto" : option)}
          </button>
        ))}
      </div>
      <label className="workspace-accent-control">
        {t("accentLabel")}
        <select value={accent} onChange={(event) => updateAccent(parseAccent(event.target.value))}>
          {accents.map((option) => (
            <option key={option} value={option}>{t(option)}</option>
          ))}
        </select>
      </label>
    </>
  );
}
