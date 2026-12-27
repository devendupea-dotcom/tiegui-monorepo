"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useLocale } from "next-intl";
import styles from "./claude-panel.module.css";

type Connection = { connected: boolean; mask: string | null; revision: string | null };
type Opinion = { answer: string; truncated: boolean };
type Result = ({ ok: true } & (Connection | Opinion)) | { ok: false; error: string };
type Action = "GET" | "PUT" | "DELETE" | "POST";

function describeError(code: string, es: boolean) {
  switch (code) {
    case "insecure":
      return es ? "Abre TieGui con HTTPS en un navegador actualizado." : "Open TieGui over HTTPS in a current browser.";
    case "unauthorized":
    case "forbidden":
      return es ? "Vuelve a iniciar sesión para verificar tu cuenta." : "Sign in again to verify your account.";
    case "not_connected":
    case "stale":
      return es ? "Tu conexión cambió. Revísala antes de continuar." : "Your connection changed. Check it before continuing.";
    case "invalid_key":
      return es ? "Anthropic rechazó la clave. Usa una clave de API activa." : "Anthropic rejected the key. Use an active API key.";
    case "access_denied":
      return es ? "Esta clave no tiene acceso a Opus. Revisa los permisos en Anthropic." : "This key cannot access Opus. Check your permissions in Anthropic.";
    case "billing":
      return es ? "Revisa el saldo y la facturación de esta clave en Anthropic." : "Check this key’s credits and billing in Anthropic.";
    case "rate_limit":
      return es ? "Demasiadas consultas. Espera antes de volver a intentarlo." : "Too many requests. Wait before trying again.";
    case "invalid_request":
      return es ? "Comprueba los datos y vuelve a intentarlo." : "Check your entry and try again.";
    case "refused":
      return es ? "Claude rechazó la solicitud. Prueba con otra pregunta." : "Claude declined this request. Try a different question.";
    case "invalid_text":
      return es ? "Revisa el texto y quita cualquier dato confidencial." : "Review your text and remove any sensitive information.";
    case "timeout":
      return es ? "La solicitud tardó demasiado. No se reintentó." : "The request timed out. It was not retried.";
    default:
      return es ? "No se pudo completar la solicitud. Inténtalo más tarde." : "Couldn’t complete the request. Try again later.";
  }
}

export default function ClaudePanel({ actorId }: { actorId: string }) {
  const es = useLocale().startsWith("es");
  const keyInput = useRef<HTMLInputElement>(null);
  const consentInput = useRef<HTMLInputElement>(null);
  const answerHeading = useRef<HTMLHeadingElement>(null);
  const notice = useRef<HTMLParagraphElement>(null);
  const pending = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState<Action | null>("GET");
  const [connection, setConnection] = useState<Connection | null>(null);
  const [change, setChange] = useState<"replace" | "disconnect" | null>(null);
  const [error, setError] = useState("");
  const [text, setText] = useState("");
  const [review, setReview] = useState(false);
  const [consent, setConsent] = useState(false);
  const [opinion, setOpinion] = useState<Opinion | null>(null);

  const clearDraft = useCallback(() => {
    setText("");
    setReview(false);
    setConsent(false);
    setOpinion(null);
  }, []);

  const run = useCallback(async (method: Action, body?: string) => {
    if (pending.current) return;
    if (!window.isSecureContext || typeof crypto.randomUUID !== "function") {
      setError("insecure");
      setBusy(null);
      return;
    }
    const controller = new AbortController();
    pending.current = controller;
    setBusy(method);
    setError("");
    setConsent(false);

    async function request(verb: Action, payload?: string): Promise<Result> {
      const response = await fetch("/api/me/claude", {
        method: verb,
        credentials: "same-origin",
        redirect: "error",
        cache: "no-store",
        headers: {
          "X-TieGui-Actor": actorId,
          ...(payload ? { "Content-Type": "application/json" } : {}),
        },
        body: payload,
        signal: controller.signal,
      });
      return response.json();
    }

    try {
      let result = await request(method, body);
      if (controller.signal.aborted) return;
      if (!result.ok && (
        result.error === "stale" || result.error === "not_connected" ||
        (method === "POST" && result.error === "invalid_key")
      )) {
        clearDraft();
        setChange(null);
        setConnection(null);
        setError(result.error);
        result = await request("GET");
        if (controller.signal.aborted) return;
      }
      if (!result.ok) {
        if (result.error === "unauthorized" || result.error === "forbidden") {
          clearDraft();
          setChange(null);
          setConnection(null);
        }
        setError(result.error || "unavailable");
      } else if ("answer" in result) {
        setOpinion(result);
      } else {
        clearDraft();
        setChange(null);
        setConnection(result);
      }
    } catch {
      if (!controller.signal.aborted) setError("unavailable");
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        setBusy(null);
      }
    }
  }, [actorId, clearDraft]);

  useEffect(() => {
    const reset = () => {
      pending.current?.abort();
      pending.current = null;
      if (keyInput.current) keyInput.current.value = "";
      clearDraft();
      setConnection(null);
      setChange(null);
    };
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) void run("GET");
    };
    void run("GET");
    window.addEventListener("pagehide", reset);
    window.addEventListener("pageshow", restore);
    return () => {
      window.removeEventListener("pagehide", reset);
      window.removeEventListener("pageshow", restore);
      pending.current?.abort();
      pending.current = null;
    };
  }, [run, clearDraft]);

  useEffect(() => {
    if (error && !busy) notice.current?.focus();
    else if (change === "replace") keyInput.current?.focus();
    else if (opinion) answerHeading.current?.focus();
    else if (review && !busy) consentInput.current?.focus();
  }, [error, busy, change, opinion, review]);

  function connect() {
    const input = keyInput.current;
    if (!input?.reportValidity() || !connection) return;
    const payload = JSON.stringify({ key: input.value.trim(), revision: connection.revision });
    input.value = "";
    void run("PUT", payload);
  }

  const connected = connection?.connected;
  const disabled = busy !== null;
  const cancel = es ? "Cancelar" : "Cancel";

  return (
    <div className={`${styles.panel} sentry-block`} data-sentry-block="">
      <header>
        <p className={styles.label}>{es ? "Configuración personal" : "Personal settings"}</p>
        <h1>{es ? "Conexiones de IA" : "AI connections"}</h1>
      </header>
      <section className={`card ${styles.card}`} aria-labelledby="claude-title">
        <div className={styles.row}>
          <h2 id="claude-title">Claude Opus 5.6</h2>
          <span className={styles.status} role="status">
            {connection ? connected
              ? <>{es ? "Clave guardada" : "Key saved"} <bdi>{connection.mask}</bdi></>
              : es ? "Sin conexión" : "Not connected"
              : disabled ? es ? "Verificando…" : "Checking…" : es ? "No disponible" : "Unavailable"}
          </span>
        </div>
        <p>{es
          ? "Solo tú puedes usar esta conexión. Anthropic cobra cada consulta a la organización asociada a tu clave de API."
          : "Only you can use this connection. Anthropic bills each request to the organization behind your API key."}</p>

        {error && <p ref={notice} role="alert" tabIndex={-1} className={styles.alert}>{describeError(error, es)}</p>}
        {!connection && !disabled && (
          <div className={styles.row}>
            <button type="button" className="btn secondary" onClick={() => void run("GET")}>
              {es ? "Volver a verificar" : "Check again"}
            </button>
          </div>
        )}
        {connection && (!connected || change === "replace") && (
          <>
            <label htmlFor="claude-key">{es ? "Clave de API de Anthropic" : "Anthropic API key"}</label>
            <input type="password" id="claude-key" ref={keyInput} className={styles.field}
              required autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false}
              data-1p-ignore data-lpignore="true" disabled={disabled} aria-describedby="claude-check" />
            <p id="claude-check" className={styles.hint}>
              {es ? "Verificamos el acceso sin generar texto. " : "We check access without generating text. "}
              <a href="https://platform.claude.com/settings/keys" target="_blank" rel="noopener noreferrer">
                {es ? "Ver mis claves en Anthropic ↗" : "View my keys in Anthropic ↗"}
              </a>
            </p>
            <div className={styles.row}>
              <button type="button" className="btn primary" disabled={disabled} onClick={connect}>
                {busy === "PUT" ? es ? "Verificando…" : "Checking…" : connected
                  ? es ? "Guardar nueva clave" : "Save new key"
                  : es ? "Conectar Claude" : "Connect Claude"}
              </button>
              {connected && <button type="button" className="btn secondary" disabled={disabled}
                onClick={() => { setChange(null); setError(""); }}>{cancel}</button>}
            </div>
          </>
        )}
        {connected && !change && (
          <div className={styles.row}>
            <button type="button" className="btn secondary" disabled={disabled}
              onClick={() => { setChange("replace"); setError(""); setConsent(false); }}>
              {es ? "Cambiar clave" : "Replace key"}
            </button>
            <button type="button" className="btn secondary" disabled={disabled}
              onClick={() => { setChange("disconnect"); setError(""); setConsent(false); }}>
              {es ? "Desconectar" : "Disconnect"}
            </button>
          </div>
        )}
        {connected && change === "disconnect" && (
          <>
            <p>{es
              ? "Se borrarán la clave guardada en TieGui y el borrador. La clave seguirá activa en Anthropic."
              : "This removes your saved key and draft from TieGui. The key stays active in Anthropic."}</p>
            <div className={styles.row}>
              <button type="button" className="btn primary" disabled={disabled}
                onClick={() => void run("DELETE", JSON.stringify({ revision: connection.revision }))}>
                {es ? "Confirmar desconexión" : "Confirm disconnect"}
              </button>
              <button type="button" className="btn secondary" disabled={disabled}
                onClick={() => { setChange(null); setError(""); }}>{cancel}</button>
            </div>
          </>
        )}
      </section>

      {connected && !change && (
        <section className={`card ${styles.card}`} aria-labelledby="claude-ask" aria-busy={busy === "POST"}>
          <h2 id="claude-ask">{es ? "Pide una segunda opinión" : "Get a second opinion"}</h2>
          <p>{es
            ? "Escribe una pregunta o pega un borrador sin datos de clientes ni claves. Solo se enviará este texto a Anthropic. La respuesta es privada."
            : "Type a question or paste a draft. Leave out customer details and keys. Only this text goes to Anthropic. Your reply stays private."}</p>
          <div className={styles.row}>
            <label htmlFor="claude-text">{es ? "Tu texto" : "Your text"}</label>
            <span className={styles.hint}>{text.length} / 6000</span>
          </div>
          <textarea id="claude-text" className={styles.field} rows={6} dir="auto" maxLength={6000}
            autoComplete="off" spellCheck={false} readOnly={review} value={text}
            onChange={event => setText(event.target.value)} />
          {opinion ? (
            <div id="claude-answer" role="status" className={styles.answer}>
              <h3 tabIndex={-1} ref={answerHeading}>{es ? "Respuesta de Claude" : "Claude’s reply"}</h3>
              <p dir="auto">{opinion.answer}</p>
              {opinion.truncated && <strong>{es ? "Se alcanzó el límite de respuesta." : "Reply cut short at the output limit."}</strong>}
            </div>
          ) : review && (
            <label className={styles.consent}>
              <input type="checkbox" ref={consentInput} id="claude-consent" checked={consent} disabled={disabled}
                onChange={event => setConsent(event.target.checked)} />
              <span>{es
                ? "Autorizo el envío del texto anterior a Claude Opus y el cobro de la consulta a la organización de mi clave"
                : "I agree to send the text above to Claude Opus and authorize Anthropic to bill the organization behind my key"}{" "}
                <bdi>{connection.mask}</bdi> {es ? "(hasta 2048 tokens de respuesta)." : "(up to 2,048 output tokens)."}</span>
            </label>
          )}
          <div className={styles.row}>
            {!review ? (
              <button type="button" className="btn primary" disabled={!text.trim() || disabled}
                onClick={() => { setError(""); setReview(true); }}>
                {es ? "Revisar texto" : "Review text"}
              </button>
            ) : (
              <>
                {!opinion && <button type="button" className="btn primary" disabled={disabled || !consent}
                  onClick={() => {
                    if (consent && connection.revision) {
                      void run("POST", JSON.stringify({
                        text, confirmed: true, revision: connection.revision, requestId: crypto.randomUUID(),
                      }));
                    }
                  }}>
                  {busy === "POST" ? es ? "Consultando…" : "Asking…" : es ? "Consultar a Claude" : "Ask Claude"}
                </button>}
                <button type="button" className="btn secondary" disabled={disabled}
                  onClick={() => { setReview(false); setConsent(false); setError(""); setOpinion(null); }}>
                  {es ? "Editar texto" : "Edit text"}
                </button>
              </>
            )}
            {text && <button type="button" className="btn secondary" disabled={disabled}
              onClick={() => { clearDraft(); setError(""); }}>{es ? "Borrar" : "Clear"}</button>}
          </div>
        </section>
      )}
    </div>
  );
}
