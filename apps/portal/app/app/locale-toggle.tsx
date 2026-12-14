"use client";

import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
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

export default function LocaleToggle({ fullNames = false }: { fullNames?: boolean }) {
  const router = useRouter();
  const locale = useLocale() as PortalLocale;
  const t = useTranslations("localeToggle");
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setLocalePersistence(locale);
    document.documentElement.lang = locale;
  }, [locale]);

  function applyLocale(nextLocale: PortalLocale) {
    if (nextLocale === locale) {
      return;
    }
    if (!setLocalePersistence(nextLocale)) {
      setNotice(locale === "es" ? "Permite las cookies de este sitio para cambiar el idioma." : "Allow cookies for this site to change language.");
      return;
    }
    setNotice(null);
    router.refresh();
  }

  return (
    <div className="workspace-locale-control">
    <div className="locale-toggle" role="group" aria-label={t("groupLabel")}>
      <button
        type="button"
        className={`locale-toggle-btn ${locale === "en" ? "active" : ""}`}
        aria-pressed={locale === "en"}
        lang={fullNames ? "en" : undefined}
        onClick={() => applyLocale("en")}
      >
        {fullNames ? "English" : t("englishShort")}
      </button>
      <button
        type="button"
        className={`locale-toggle-btn ${locale === "es" ? "active" : ""}`}
        aria-pressed={locale === "es"}
        lang={fullNames ? "es" : undefined}
        onClick={() => applyLocale("es")}
      >
        {fullNames ? "Español" : t("spanishShort")}
      </button>
    </div>
    {notice ? <p className="workspace-locale-notice" role="status">{notice}</p> : null}
    </div>
  );
}
