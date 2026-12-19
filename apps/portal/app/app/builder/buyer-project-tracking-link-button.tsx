"use client";

import { useState } from "react";

type TrackingLinkResponse = {
  ok?: boolean;
  error?: string;
  tracking?: {
    url?: string;
  };
};

export default function BuyerProjectTrackingLinkButton({
  buyerProjectId,
  locale = "en",
}: {
  buyerProjectId: string;
  locale?: "en" | "es";
}) {
  const tr = (en: string, es: string) => (locale === "es" ? es : en);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [trackingUrl, setTrackingUrl] = useState<string | null>(null);

  async function handleCopyTrackingText() {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    setError(null);

    try {
      const response = await fetch(
        `/api/buyer-projects/${encodeURIComponent(buyerProjectId)}/tracking-link`,
        { method: "POST" },
      );
      const payload = (await response
        .json()
        .catch(() => null)) as TrackingLinkResponse | null;
      const url = payload?.tracking?.url || "";
      if (!response.ok || !payload?.ok || !url) {
        throw new Error(
          locale === "es"
            ? "No se pudo crear el enlace privado."
            : payload?.error || "Failed to create tracking link.",
        );
      }

      setTrackingUrl(url);
      try {
        await navigator.clipboard.writeText(url);
        setNotice(tr("Private link copied.", "Se copió el enlace privado."));
      } catch {
        setNotice(
          tr(
            "Your link is ready. Open it or copy it below.",
            "Abre o copia el enlace privado de abajo.",
          ),
        );
      }
    } catch (copyError) {
      setError(
        locale === "es"
          ? "No se pudo crear el enlace privado."
          : copyError instanceof Error
            ? copyError.message
            : "Could not create the private link.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack-cell">
      <button
        className="btn primary"
        type="button"
        disabled={busy}
        onClick={() => void handleCopyTrackingText()}
      >
        {busy
          ? tr("Preparing…", "Preparando…")
          : tr("Copy private project link", "Copiar enlace privado")}
      </button>
      {notice ? (
        <span role="status" className="form-status">
          {notice}
        </span>
      ) : null}
      {error ? (
        <span role="alert" className="form-status error">
          {error}
        </span>
      ) : null}
      {trackingUrl ? (
        <>
          <a
            className="btn secondary"
            href={trackingUrl}
            rel="noopener noreferrer"
            target="_blank"
          >
            {tr("Open buyer view ↗", "Ver como comprador ↗")}
          </a>
          <input
            onFocus={(event) => event.currentTarget.select()}
            aria-label={tr(
              "Generated private project link",
              "Enlace privado del proyecto",
            )}
            readOnly
            value={trackingUrl}
          />
        </>
      ) : null}
    </div>
  );
}
