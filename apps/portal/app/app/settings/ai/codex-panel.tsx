"use client";

import { useEffect, useRef, useState } from "react";
import { useLocale } from "next-intl";
import styles from "./codex-panel.module.css";
import { containsCredential, copyReviewedDraft } from "@/lib/codex-draft";

type Stage = "edit" | "review" | "copying" | "copied" | "manual";

export default function CodexPanel() {
  const es = useLocale().startsWith("es");
  const field = useRef<HTMLTextAreaElement>(null);
  const generation = useRef(0);
  const [draft, setDraft] = useState("");
  const [stage, setStage] = useState<Stage>("edit");
  const blocked = containsCredential(draft);
  const locked = stage !== "edit";
  const copying = stage === "copying";

  function clearDraft() {
    generation.current++;
    setDraft("");
    setStage("edit");
  }

  useEffect(() => {
    const invalidate = () => { generation.current++; };
    window.addEventListener("pagehide", clearDraft);
    return () => {
      window.removeEventListener("pagehide", clearDraft);
      invalidate();
    };
  }, []);

  async function copyDraft() {
    if (!locked || copying || blocked || !draft.trim()) return;
    const attempt = ++generation.current;
    setStage("copying");
    const result = await copyReviewedDraft(draft, locked);
    if (attempt !== generation.current) return;
    setStage(result === "blocked" ? "edit" : result);
    if (result === "manual") {
      field.current?.focus();
      field.current?.select();
    }
  }

  return (
    <section className={`card ${styles.panel} sentry-block`} data-sentry-block=""
      id="codex-panel" aria-labelledby="codex-title">
      <h2 id="codex-title">Codex</h2>
      <p>{es
        ? "Abre Codex con tu propia cuenta. Si preparas un borrador, cópialo, pégalo en Codex y revísalo antes de enviarlo. Tu plan puede generar cargos."
        : "Open Codex with your own account. If you prepare a draft, copy it, paste it into Codex and review it before submitting. Charges may apply under your plan."}</p>
      <label htmlFor="codex-text">{es ? "Borrador para Codex (opcional)" : "Codex draft (optional)"}</label>
      <textarea id="codex-text" ref={field} dir="auto" rows={4} maxLength={12000} readOnly={locked} value={draft}
        autoComplete="off" autoCorrect="off" spellCheck={false} aria-invalid={blocked}
        aria-describedby={blocked ? "codex-warning" : "codex-hint"}
        onChange={event => { if (!locked) setDraft(event.target.value); }}
        onCopy={event => { if (blocked) event.preventDefault(); }} />
      {blocked ? (
        <p id="codex-warning" role="alert">
          {es ? "Quita las claves y credenciales antes de copiar." : "Remove keys and credentials before copying."}
        </p>
      ) : (
        <p id="codex-hint" className={styles.hint}>{es
          ? "Omite los datos de clientes y las claves. Solo tú puedes enviar el texto desde Codex."
          : "Leave out customer details and keys. You decide what to send in Codex."}</p>
      )}
      <div className={styles.actions}>
        {locked ? (
          <>
            <button type="button" className="btn primary" onClick={copyDraft} disabled={copying || blocked}>
              {es ? "Copiar borrador" : "Copy draft"}
            </button>
            <button type="button" className="btn secondary" disabled={copying}
              onClick={() => { setStage("edit"); field.current?.focus(); }}>
              {es ? "Editar borrador" : "Edit draft"}
            </button>
          </>
        ) : (
          <button type="button" className="btn primary" disabled={blocked || !draft.trim()}
            onClick={() => setStage("review")}>
            {es ? "Revisar borrador" : "Review draft"}
          </button>
        )}
        {draft && (
          <button type="button" className="btn secondary" onClick={clearDraft}>
            {es ? "Borrar borrador" : "Clear draft"}
          </button>
        )}
      </div>
      <p role="status" id="codex-status" className={styles.status}>
        {stage === "manual" && (es ? "Selecciona el borrador y cópialo manualmente." : "Select the draft and copy it manually.")}
        {stage === "copied" && (es ? "Borrador copiado." : "Draft copied.")}
        {stage === "review" && (es ? "Revisa el texto que vas a copiar." : "Review the text you’re about to copy.")}
      </p>
      <p className={styles.hint} id="codex-platform">{es
        ? "«Abrir en Codex» abre la app de escritorio. En el móvil, usa Codex web."
        : "Open in Codex launches the desktop app. On mobile, use Codex web."}</p>
      <div className={styles.actions}>
        <a className="btn secondary" href="codex://threads/new" aria-describedby="codex-platform">
          {es ? "Abrir en Codex" : "Open in Codex"}
        </a>
        <a className="btn secondary" href="https://chatgpt.com/codex" target="_blank" rel="noreferrer noopener">
          Codex web
        </a>
      </div>
    </section>
  );
}
