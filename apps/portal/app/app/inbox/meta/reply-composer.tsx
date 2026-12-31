"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  byteLength,
  draftChanged,
  newDraft,
  postReply,
  prepareReply,
  type ReplyDraft,
  type ReplyMode,
  type ReplyOutcome,
  type ReplyTarget,
} from "./reply-state";
import styles from "./meta.module.css";

const copy: Record<Exclude<ReplyMode, "live" | "practice"> | ReplyOutcome | "sending", [string, string]> = {
  sending: ["Sending…", "Enviando…"],
  accepted: [
    "Meta accepted your reply. Delivery is unconfirmed.",
    "Meta aceptó tu respuesta. La entrega sigue sin confirmar.",
  ],
  simulated: [
    "Practice reply saved. Nothing was sent to Meta.",
    "Respuesta de práctica guardada. No se envió nada a Meta.",
  ],
  paused: [
    "Live messaging is paused. Internal review only.",
    "Los mensajes están en pausa. Solo revisión interna.",
  ],
  disabled: [
    "Replies are turned off for this account.",
    "Las respuestas están desactivadas para esta cuenta.",
  ],
  expired: [
    "The reply window closed. Wait for a new customer message.",
    "El plazo para responder terminó. Espera un mensaje nuevo del cliente.",
  ],
  unavailable: [
    "Replies are unavailable for this conversation.",
    "No hay respuestas disponibles para esta conversación.",
  ],
  uncertain: [
    "Reply unconfirmed. Check the conversation before retrying.",
    "Respuesta sin confirmar. Revisa la conversación antes de volver a intentarlo.",
  ],
  failed: [
    "Reply failed. Review your draft and try again.",
    "No se pudo responder. Revisa el borrador e intenta de nuevo.",
  ],
  limited: [
    "Too many attempts. Wait a moment before trying again.",
    "Demasiados intentos. Espera un momento antes de volver a intentar.",
  ],
  forbidden: [
    "Check your account and workspace permissions before replying.",
    "Revisa tu cuenta y los permisos del espacio antes de responder.",
  ],
  invalid: ["Check the text and length of your reply.", "Revisa el texto y la longitud de tu respuesta."],
  stale: [
    "The conversation changed. Review the latest messages before replying.",
    "La conversación cambió. Revisa los mensajes nuevos antes de responder.",
  ],
};

export default function ReplyComposer({
  target,
  participant,
  es,
  livePaused,
  deadline,
}: {
  target: ReplyTarget;
  participant: string;
  es: boolean;
  livePaused: boolean;
  deadline: string | null;
}) {
  const router = useRouter();
  const hintId = useId();
  const [draft, setDraft] = useState<ReplyDraft>(() => newDraft(target));
  const [elapsed, setElapsed] = useState<number | null>(null);
  const request = useRef<AbortController | null>(null);
  const { mode, maxBytes, expiresAt } = target;

  // No persistent storage or background sends. A changed actor, workspace or
  // thread remounts this component, even if two contacts share a display name.
  useEffect(
    () => () => {
      request.current?.abort();
      request.current = null;
    },
    [],
  );
  useEffect(() => {
    if (expiresAt === null) return;
    const timer = window.setTimeout(() => setElapsed(expiresAt), Math.max(0, expiresAt - Date.now()));
    return () => window.clearTimeout(timer);
  }, [expiresAt]);

  const practice = mode === "practice";
  const sending = draft.status === "sending";
  const uncertain = draft.status === "uncertain";
  const changed = draftChanged(draft, target);
  const modeChanged = !!draft.text && draft.mode !== mode && (mode === "practice" || mode === "live");
  const review = changed || draft.status === "stale";
  const blocked =
    mode !== "live" && !practice
      ? mode
      : livePaused && !practice
        ? "paused"
        : expiresAt !== null && elapsed === expiresAt
          ? "expired"
          : null;
  const bytes = byteLength(draft.text);
  const overLimit = bytes > maxBytes;
  const disabled = sending || !!blocked || !bytes || overLimit || review;
  const status = sending ? "sending" : blocked || (uncertain ? "uncertain" : review ? "stale" : draft.status);
  const success = status === "accepted" || status === "simulated";
  const locale = es ? 1 : 0;
  const label = es ? `Responder a ${participant}` : `Reply to ${participant}`;

  async function send() {
    if (request.current || disabled) return;
    const attempt = prepareReply(draft, target, () => crypto.randomUUID());
    if (!attempt) {
      router.refresh();
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setDraft({ ...draft, attempt, status: "sending" });
    const timeout = window.setTimeout(() => controller.abort(), 30_000);
    const result = await postReply(attempt, controller.signal);
    window.clearTimeout(timeout);
    if (request.current !== controller) return;
    request.current = null;
    if (result === "accepted" || result === "simulated") {
      setDraft({ ...newDraft(target), status: result });
      router.refresh();
    } else {
      setDraft({ ...draft, attempt, status: result });
      if (
        ["stale", "uncertain", "expired", "paused", "disabled", "unavailable", "forbidden"].includes(result)
      )
        router.refresh();
    }
  }

  return (
    <section className={styles.composer} aria-label={label}>
      {(!blocked || !!draft.text) && (
        <div className={styles.composeField}>
          <textarea
            aria-label={label}
            aria-describedby={hintId + " " + hintId + "-count"}
            aria-invalid={overLimit}
            dir="auto"
            rows={2}
            placeholder={label}
            value={draft.text}
            readOnly={sending || !!blocked || uncertain || modeChanged}
            onChange={(event) => {
              const text = event.currentTarget.value;
              setDraft(
                !draft.text || !text
                  ? newDraft(target, text)
                  : {
                      ...draft,
                      text,
                      status: draft.status === "stale" ? "stale" : undefined,
                      attempt: undefined,
                    },
              );
            }}
          />
          <span id={hintId + "-count"} className={styles.counter} data-over={overLimit}>
            {bytes} / {maxBytes} bytes
          </span>
        </div>
      )}
      <div className={styles.composeActions}>
        <div id={hintId} className={styles.hint}>
          {blocked === "uncertain" && !sending ? (
            <p role="status">
              {es
                ? "Respuesta sin confirmar. Espera la verificación de TieGui antes de enviar otro mensaje."
                : "Reply unconfirmed. Ask TieGui to verify it before sending again."}
            </p>
          ) : modeChanged && !uncertain && !sending ? (
            <p role="alert">
              {es
                ? "Cambió el modo de envío. Inicia una respuesta nueva."
                : "Reply mode changed. Start a new reply."}
            </p>
          ) : (
            status && (
              <p role={success || sending || !draft.text ? "status" : "alert"} data-success={success}>
                {sending && practice ? (es ? "Simulando…" : "Simulating…") : copy[status][locale]}
              </p>
            )
          )}
          {!blocked && (!success || (practice && livePaused)) && (
            <p>
              {practice
                ? livePaused
                  ? es
                    ? "Mensajes en pausa · Solo práctica"
                    : "Live messaging paused · Practice only"
                  : es
                    ? "Práctica · No se enviará a Meta"
                    : "Practice only · No live messages"
                : deadline
                  ? es
                    ? `Responde antes de ${deadline}`
                    : `Reply by ${deadline}`
                  : es
                    ? "Respuesta directa"
                    : "Direct reply"}
            </p>
          )}
          {overLimit && <p role="alert">{es ? "Acorta el mensaje." : "Shorten your reply."}</p>}
        </div>
        {!sending && (uncertain || modeChanged) && (
          <button type="button" className={styles.secondary} onClick={() => setDraft(newDraft(target))}>
            {es ? "Borrar borrador" : "Clear draft"}
          </button>
        )}
        {!blocked && !sending && review && !uncertain && !modeChanged ? (
          <button
            type="button"
            className={styles.secondary}
            onClick={() => (changed ? setDraft(newDraft(target, draft.text)) : router.refresh())}
          >
            {changed ? (es ? "Ya revisé" : "I’ve reviewed") : es ? "Actualizar" : "Refresh"}
          </button>
        ) : (
          !blocked &&
          !modeChanged &&
          !(uncertain && review) && (
            <button
              type="button"
              className={styles.primary}
              disabled={disabled}
              aria-busy={sending}
              onClick={send}
            >
              {uncertain
                ? es
                  ? "Reintentar respuesta"
                  : "Retry same reply"
                : practice
                  ? es
                    ? "Simular respuesta"
                    : "Simulate reply"
                  : es
                    ? "Enviar respuesta"
                    : "Send reply"}
              <svg
                viewBox="0 0 20 20"
                width="16"
                height="16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M2 3 18 10 2 17 5 10 2 3ZM5 10h8" />
              </svg>
            </button>
          )
        )}
      </div>
    </section>
  );
}
