"use client";

import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState, useTransition } from "react";
import {
  PORTAL_LOCALE_COOKIE,
  PORTAL_LOCALE_STORAGE_KEY,
  type PortalLocale,
} from "@/lib/i18n-shared";

function setLocalePersistence(locale: PortalLocale): boolean {
  const maxAgeSeconds = 60 * 60 * 24 * 365;
  let cookieSaved = false;
  try {
    document.cookie = `${PORTAL_LOCALE_COOKIE}=${locale}; path=/; max-age=${maxAgeSeconds}; samesite=lax`;
    cookieSaved = document.cookie.split(";").some(value => value.trim() === `${PORTAL_LOCALE_COOKIE}=${locale}`);
  } catch { /* Keep the current language when cookies are unavailable. */ }
  try { window.localStorage.setItem(PORTAL_LOCALE_STORAGE_KEY, locale); } catch { /* Cookie persistence can still support language changes. */ }
  return cookieSaved;
}

export default function LocaleToggle({ fullNames = false, quickSwitch = false }: { fullNames?: boolean; quickSwitch?: boolean }) {
  const router = useRouter();
  const locale = useLocale() as PortalLocale;
  const t = useTranslations("localeToggle");
  const [pending, startTransition] = useTransition();
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setLocalePersistence(locale);
    document.documentElement.lang = locale;
  }, [locale]);

  function applyLocale(nextLocale: PortalLocale) {
    if (pending || nextLocale === locale) {
      return;
    }
    if (!setLocalePersistence(nextLocale)) {
      setNotice(locale === "es" ? "Permite las cookies de este sitio para cambiar el idioma." : "Allow cookies for this site to change language.");
      return;
    }
    setNotice(null);
    startTransition(() => router.refresh());
  }

  const target = locale === "en" ? "es" : "en";
  const label = target === "es" ? "Cambiar a Español" : "Switch to English";

  return (
    <div className="workspace-locale-control">
      {quickSwitch ? (
        <button
          type="button"
          className="daily-language-switch"
          aria-label={label}
          title={label}
          lang={target}
          aria-busy={pending}
          onClick={() => applyLocale(target)}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
            <circle cx="12" cy="12" r="9.5" />
            <ellipse cx="12" cy="12" rx="4" ry="9.5" />
            <path d="M2.5 12h19" />
          </svg>
          <span>{target === "es" ? "Español" : "English"}</span>
        </button>
      ) : (
        <div className="locale-toggle" role="group" aria-label={t("groupLabel")}>
          {(["en", "es"] as const).map((language) => (
            <button
              key={language}
              type="button"
              className={`locale-toggle-btn ${locale === language ? "active" : ""}`}
              aria-pressed={locale === language}
              lang={fullNames ? language : undefined}
              onClick={() => applyLocale(language)}
            >
              {fullNames
                ? (language === "en" ? "English" : "Español")
                : t(language === "en" ? "englishShort" : "spanishShort")}
            </button>
          ))}
        </div>
      )}
      {notice && <p className="workspace-locale-notice" role="status">{notice}</p>}
    </div>
  );
}
