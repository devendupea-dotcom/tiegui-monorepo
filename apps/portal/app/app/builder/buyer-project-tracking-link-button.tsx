"use client";

import { useState } from "react";

type TrackingLinkResponse = {
  ok?: boolean;
  error?: string;
  tracking?: {
    url?: string;
    smsDraft?: string;
  };
};

export default function BuyerProjectTrackingLinkButton({
  buyerProjectId,
  locale = "en",
}: {
  buyerProjectId: string;
  locale?: "en" | "es";
}) {
  const tr = (en: string, es: string) => locale === "es" ? es : en;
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
      const payload = (await response.json().catch(() => null)) as TrackingLinkResponse | null;
      const url = payload?.tracking?.url || "";
      const smsDraft = payload?.tracking?.smsDraft || url;
      if (!response.ok || !payload?.ok || !url) {
        throw new Error(locale === "es" ? "No se pudo crear el enlace privado." : payload?.error || "Failed to create tracking link.");
      }

      setTrackingUrl(url);
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(locale === "es" ? `Aquí tienes el enlace privado de tu proyecto con Endeavor Homes NW: ${url}` : smsDraft);
        setNotice(tr("Tracking text copied.", "Se copió el mensaje con el enlace."));
      } else {
        setNotice(tr("Tracking link generated below.", "El enlace privado aparece a continuación."));
      }
    } catch (copyError) {
      setError(locale === "es" ? "No se pudo copiar el mensaje. Si aparece el enlace, cópialo directamente." : copyError instanceof Error ? copyError.message : "Failed to copy tracking text.");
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
        {busy ? tr("Preparing…", "Preparando…") : tr("Copy private project link", "Copiar enlace privado")}
      </button>
      {notice ? <span role="status" className="form-status">{notice}</span> : null}
      {error ? <span role="alert" className="form-status error">{error}</span> : null}
      {trackingUrl ? (
        <input
          aria-label={tr("Generated private project link", "Enlace privado del proyecto")}
          readOnly
          value={trackingUrl}
        />
      ) : null}
    </div>
  );
}
