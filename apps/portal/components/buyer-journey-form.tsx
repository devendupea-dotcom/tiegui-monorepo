"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";

export default function BuyerJourneyForm({
  endpoint,
  stages,
  currentStage,
  staff,
  reviewId,
  completed,
  privateClips = false,
  locale = "en",
}: {
  endpoint: string;
  stages: { key: string; label: string }[];
  currentStage: string;
  staff?: boolean;
  reviewId?: string;
  completed?: boolean;
  privateClips?: boolean;
  locale?: "en" | "es";
}) {
  const router = useRouter();
  const errorId = useId();
  const tr = (en: string, es: string) => locale === "es" ? es : en;
  const lock = useRef(false);
  const attempt = useRef<{
    id: string;
    fingerprint: string;
    uploaded: boolean;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function request(body: object) {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const result = await response.json().catch(() => null);
    if (!response.ok || !result?.ok) {
      const fallback = tr("Unable to save. Please try again.", "No se pudo guardar. Inténtalo de nuevo.");
      if (locale === "es" && response.status === 429) {
        throw new Error("Enviaste demasiadas novedades. Inténtalo más tarde.");
      }
      throw new Error(locale === "es" ? fallback : result?.error || fallback);
    }
    return result;
  }

  return (
    <form
      className="auth-form journey-form"
      noValidate={locale === "es"}
      onSubmit={async (event) => {
        event.preventDefault();
        if (lock.current) return;
        const form = event.currentTarget;
        const data = new FormData(form);
        const advance = data.has("advance");
        const stage = advance ? currentStage : String(data.get("stage"));
        const text = String(data.get("text") || "").trim();
        if (!text || text.length > 2000) {
          setMessage("");
          setError(tr("Enter a project update up to 2,000 characters.", "Escribe una novedad de hasta 2.000 caracteres."));
          form.querySelector("textarea")?.focus();
          return;
        }
        const file = data.get("video");
        const video = file instanceof File && file.size > 0 ? file : null;
        const fingerprint = JSON.stringify([
          stage,
          text,
          advance,
          reviewId,
          video?.name,
          video?.size,
          video?.lastModified,
        ]);
        if (attempt.current?.fingerprint !== fingerprint)
          attempt.current = {
            id: crypto.randomUUID(),
            fingerprint,
            uploaded: false,
          };
        const entry = attempt.current;
        lock.current = true;
        setBusy(true);
        setError("");
        setMessage("");
        try {
          if (video && !entry.uploaded) {
            if (privateClips && video.size > 12 * 1024 * 1024)
              throw new Error(
                tr("Choose an MP4, MOV, or WebM clip up to 12 MB. Trim a longer video before uploading.", "Elige un video MP4, MOV o WebM de hasta 12 MB. Recorta los videos largos antes de subirlos."),
              );
            const type =
              video.type ||
              (/\.mov$/i.test(video.name)
                ? "video/quicktime"
                : /\.webm$/i.test(video.name)
                  ? "video/webm"
                  : "video/mp4");
            const setup = await request({
              action: "upload",
              id: entry.id,
              type,
              size: video.size,
            });
            if (setup.mode === "chunks") {
              const chunkSize = setup.chunkSize;
              if (chunkSize !== 1024 * 1024)
                throw new Error(tr("Could not prepare the private clip.", "No se pudo preparar el video privado."));
              for (
                let start = 0, part = 0;
                start < video.size;
                start += chunkSize, part++
              ) {
                setMessage(
                  `${tr("Uploading clip", "Subiendo el video")} · ${Math.min(100, Math.floor((start / video.size) * 100))}%`,
                );
                const response = await fetch(
                  `${endpoint}?upload=${encodeURIComponent(entry.id)}&part=${part}`,
                  {
                    method: "PUT",
                    headers: { "Content-Type": "application/octet-stream" },
                    body: video.slice(start, start + chunkSize),
                  },
                );
                if (!response.ok) {
                  const body = await response.json().catch(() => null);
                  throw new Error(
                    locale !== "es" && body?.error ||
                      tr("Video upload interrupted. Try posting again.", "Se interrumpió la carga del video. Inténtalo de nuevo."),
                  );
                }
              }
            } else {
              const response = await fetch(setup.putUrl, {
                method: "PUT",
                headers: { "Content-Type": type },
                body: video,
              });
              if (!response.ok)
                throw new Error(
                  tr("Video upload failed. Check your connection and try again.", "No se pudo subir el video. Comprueba la conexión e inténtalo de nuevo."),
                );
            }
            entry.uploaded = true;
            setMessage(tr("Publishing update…", "Publicando la novedad…"));
          }
          const result = await request({
            id: entry.id,
            stage,
            text,
            advance,
            reviewId,
            video: Boolean(video),
          });
          setMessage(
            result.emailState === "SENT"
              ? tr("Update saved and email sent.", "Se guardó la novedad y se envió el correo.")
              : result.emailState === "FAILED" ||
                  result.emailState === "NOT_AVAILABLE"
                ? tr("Update saved in the project room. Email could not be sent.", "Se guardó la novedad en el espacio del proyecto. No se pudo enviar el correo.")
                : tr("Update saved in the project room.", "Se guardó la novedad en el espacio del proyecto."),
          );
          attempt.current = null;
          form.reset();
          router.refresh();
        } catch (failure) {
          setMessage("");
          setError(
            failure instanceof Error
              ? failure.message
              : "Unable to save. Please try again.",
          );
        } finally {
          lock.current = false;
          setBusy(false);
        }
      }}
    >
      <fieldset disabled={busy}>
        <label>
          {tr("Journey step", "Etapa del proyecto")}
          <select name="stage" defaultValue={currentStage}>
            {stages.map((stage) => (
              <option key={stage.key} value={stage.key}>
                {stage.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          {reviewId ? tr("Review note for the buyer", "Nota de revisión para el comprador") : tr("Project update", "Novedad del proyecto")}
          <textarea
            name="text"
            rows={4}
            maxLength={2000}
            required
            aria-describedby={error ? errorId : undefined}
            placeholder={
              staff
                ? tr("What changed? What happens next?", "¿Qué cambió? ¿Cuál es el próximo paso?")
                : tr("For example: My lender told me the financing was approved.", "Por ejemplo: Mi prestamista me confirmó que aprobaron la financiación.")
            }
          />
        </label>
        {staff && !reviewId ? (
          <label>
            {tr("Progress video (optional)", "Video del progreso (opcional)")}
            <input
              type="file"
              name="video"
              accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm"
              onChange={() => {
                attempt.current = null;
              }}
            />
            <small>
              {privateClips
                ? tr("MP4, MOV, or WebM up to 12 MB. Trim longer clips; MP4 works best on phones.", "MP4, MOV o WebM de hasta 12 MB. Recorta los videos largos. En el teléfono, usa MP4.")
                : tr("MP4 recommended for phones. Up to 100 MB.", "Se recomienda MP4 para teléfonos. Hasta 100 MB.")}
            </small>
          </label>
        ) : null}
        {staff && !completed ? (
          <label className="journey-advance">
            <input name="advance" type="checkbox" /> {tr("Mark the current step complete", "Marcar la etapa actual como completada")}
          </label>
        ) : null}
        <button className="btn primary" type="submit">
          {busy
            ? tr("Saving…", "Guardando…")
            : reviewId
              ? tr("Record review", "Guardar revisión")
              : staff
                ? tr("Post update", "Publicar novedad")
                : tr("Send update for review", "Enviar novedad para revisión")}
        </button>
      </fieldset>
      {message ? <p role="status">{message}</p> : null}
      {error ? (
        <p id={errorId} role="alert" className="form-status">
          {error}
        </p>
      ) : null}
    </form>
  );
}
