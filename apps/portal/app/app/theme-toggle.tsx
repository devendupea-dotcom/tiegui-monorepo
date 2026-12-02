"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";

type ThemePreference = "system" | "light" | "dark";

const STORAGE_KEY = "tiegui-theme";

function resolveSystemTheme(): "light" | "dark" {
  if (typeof window === "undefined") {
    return "light";
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

function resolveTheme(preference: ThemePreference): "light" | "dark" {
  return preference === "system" ? resolveSystemTheme() : preference;
}

function applyTheme(preference: ThemePreference) {
  const resolved = resolveTheme(preference);
  const root = document.documentElement;
  root.dataset.theme = resolved;
  root.style.colorScheme = resolved;
  root.classList.toggle("dark", resolved === "dark");
}

export default function ThemeToggle({ accountId }: { accountId?: string }) {
  const t = useTranslations("themeToggle");
  const storageKey = accountId ? `${STORAGE_KEY}:${encodeURIComponent(accountId)}` : STORAGE_KEY;
  const [preference, setPreference] = useState<ThemePreference>("system");
  const preferenceRef = useRef<ThemePreference>("system");

  useEffect(() => {
    let stored: string | null = null;
    try {
      stored = window.localStorage.getItem(storageKey) ?? window.localStorage.getItem(STORAGE_KEY);
    } catch {
      /* The current tab can still switch themes when storage is unavailable. */
    }
    const nextPreference: ThemePreference =
      stored === "light" || stored === "dark" || stored === "system"
        ? stored
        : "system";

    preferenceRef.current = nextPreference;
    setPreference(nextPreference);
    applyTheme(nextPreference);

    const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
    const handleSystemChange = () => {
      if (preferenceRef.current === "system") {
        applyTheme("system");
      }
    };

    mediaQuery.addEventListener("change", handleSystemChange);
    return () => {
      mediaQuery.removeEventListener("change", handleSystemChange);
    };
  }, [storageKey]);

  function updatePreference(next: ThemePreference) {
    preferenceRef.current = next;
    setPreference(next);
    applyTheme(next);
    try {
      window.localStorage.setItem(storageKey, next);
    } catch {
      /* Keep the selected theme for this tab. */
    }
  }

  return (
    <div className="theme-toggle" role="group" aria-label={t("groupLabel")}>
      <button
        type="button"
        className={`theme-toggle-btn ${preference === "system" ? "active" : ""}`}
        aria-pressed={preference === "system"}
        onClick={() => updatePreference("system")}
      >
        {t("auto")}
      </button>
      <button
        type="button"
        className={`theme-toggle-btn ${preference === "light" ? "active" : ""}`}
        aria-pressed={preference === "light"}
        onClick={() => updatePreference("light")}
      >
        {t("light")}
      </button>
      <button
        type="button"
        className={`theme-toggle-btn ${preference === "dark" ? "active" : ""}`}
        aria-pressed={preference === "dark"}
        onClick={() => updatePreference("dark")}
      >
        {t("dark")}
      </button>
    </div>
  );
}
