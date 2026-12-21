"use client";

import { useLocale } from "next-intl";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useOutboxOwner } from "../../offline-sync-bootstrap";
import {
  getPendingJobNotes,
  newJobNote,
  replayOfflineOutbox,
  submitJobNote,
  subscribeOfflineOutbox,
  type JobNote,
} from "../_lib/offline-outbox";

type Attempt = { note: JobNote; voice: boolean };

export function useJobNoteEditor(jobId: string, offline: boolean) {
  const userId = useOutboxOwner();
  const router = useRouter();
  const es = useLocale().startsWith("es");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [pendingAttempt, setRetry] = useState<Attempt | null>(null);
  const retry = pendingAttempt?.voice || pendingAttempt?.note.body === text.trim() ? pendingAttempt : null;
  const [message, setMessage] = useState("");
  const locked = useRef(false);

  async function save(transcript?: string) {
    if (locked.current) return;
    const body = (transcript ?? text).trim();
    const attempt = retry ?? {
      note: newJobNote(userId, jobId, body),
      voice: transcript !== undefined,
    };
    if (!attempt.note.body) {
      setMessage(es ? "Escribe una nota." : "Enter a note.");
      return;
    }
    locked.current = true;
    setBusy(true);
    setMessage("");
    try {
      const result = await submitJobNote(attempt.note, offline);
      if (result === "unconfirmed" || result === "rejected") {
        // Keep the original text and token even when a retry itself fails.
        // A late rejection doesn't rule out a successful earlier attempt.
        setRetry(attempt);
        setMessage(result === "rejected"
          ? (es ? "No se pudo guardar. Revisa la nota y tu acceso." : "Couldn’t save. Check the note and your access.")
          : (es ? "Sin confirmar. Puedes reintentar sin duplicar la nota." : "Save unconfirmed. You can retry without duplicating the note."));
        return;
      }
      setRetry(null);
      if (!attempt.voice) setText("");
      if (result === "saved") {
        setMessage(es ? "Nota guardada." : "Note saved.");
        router.refresh();
      }
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  function edit(value: string) {
    setText(value);
    if (!pendingAttempt) setMessage("");
  }

  function dismissTranscript() {
    setRetry(null);
    setMessage("");
  }

  return { text, edit, save, busy, retry, dismissTranscript, message: pendingAttempt && !retry ? "" : message, es, userId };
}

export function JobNoteStatus({ editor, jobId, offline, showHistory = false }: {
  editor: ReturnType<typeof useJobNoteEditor>;
  jobId: string;
  offline: boolean;
  showHistory?: boolean;
}) {
  const { userId, es, message, busy, retry } = editor;
  const router = useRouter();
  const [pending, setPending] = useState({ count: 0, failed: false });
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState(false);

  useEffect(() => {
    if (!userId || !offline) return;
    let revision = 0;
    async function refresh() {
      const current = ++revision;
      const next = await getPendingJobNotes(userId, jobId).catch(() => null);
      if (next && current === revision) setPending(next);
    }
    void refresh();
    const unsubscribe = subscribeOfflineOutbox((_, syncedJobs) => {
      void refresh();
      if (showHistory && syncedJobs.includes(jobId)) router.refresh();
    });
    return () => { revision++; unsubscribe(); };
  }, [userId, jobId, offline, router, showHistory]);

  async function sync() {
    if (syncing) return;
    setSyncing(true);
    setSyncError(false);
    try {
      const result = await replayOfflineOutbox(userId, undefined, jobId);
      setSyncError(result.failed > 0 || !navigator.onLine);
    } catch {
      setSyncError(true);
    } finally {
      setSyncing(false);
    }
  }

  return (
    <>
      {message && <p role={retry ? "alert" : "status"} className="form-status">{message}</p>}
      {retry?.voice && (
        <div className="stack-cell">
          <label className="job-note-input">
            <span>{es ? "Transcripción sin confirmar" : "Unconfirmed transcript"}</span>
            <textarea value={retry.note.body} readOnly rows={3} />
          </label>
          {retry.note.body.length > 4000 && (
            <p className="muted">{es ? "Copia la transcripción y guárdala en partes de hasta 4000 caracteres." : "Copy the transcript and save it in parts of up to 4,000 characters."}</p>
          )}
          <button type="button" className="btn secondary" disabled={busy} onClick={editor.dismissTranscript}>
            {es ? "Descartar transcripción" : "Discard transcript"}
          </button>
        </div>
      )}
      {offline && pending.count > 0 && !busy && (
        <div className="job-field-action-row">
          <p className="form-status" role="status">
            {pending.failed || syncError
              ? (es ? "Sin confirmar. Revisa tu conexión y acceso." : "Sync unconfirmed. Check your connection and access.")
              : (es ? "Notas pendientes de sincronizar" : "Notes waiting to sync")}
            {" ("}{pending.count}{")"}
          </p>
          <button type="button" className="btn secondary" disabled={syncing} onClick={() => void sync()}>
            {syncing ? (es ? "Sincronizando…" : "Syncing…") : (es ? "Sincronizar" : "Sync now")}
          </button>
        </div>
      )}
    </>
  );
}

export function JobNoteForm({ jobId, offline, initialKey, action, children, result }: {
  jobId: string;
  offline: boolean;
  initialKey: string;
  action: (formData: FormData) => Promise<void>;
  children: ReactNode;
  result: "saved" | "error" | null;
}) {
  const editor = useJobNoteEditor(jobId, offline);
  const { es, retry, busy, text, edit } = editor;
  return (
    <form action={action} className="auth-form" style={{ marginTop: 12 }}
      onSubmit={event => { event.preventDefault(); void editor.save(); }}>
      {children}
      <input type="hidden" name="noteKey" value={initialKey} />
      <label>
        {es ? "Nota" : "Note"}
        <textarea name="body" required rows={6} maxLength={4000} value={text}
          readOnly={busy} onChange={event => edit(event.currentTarget.value)}
          placeholder={es ? "Ejemplo: El cliente aprobó el riego. El equipo llega el jueves a las 8:30." : "Example: Customer approved irrigation add-on. Crew arriving at 8:30 AM Thursday."} />
      </label>
      <button type="submit" className="btn primary" disabled={busy}>
        {busy ? (es ? "Guardando…" : "Saving…") : retry ? (es ? "Reintentar" : "Retry save") : (es ? "Agregar nota" : "Add note")}
      </button>
      <JobNoteStatus editor={editor} jobId={jobId} offline={offline} showHistory />
      {result && !busy && !text && !editor.message && (
        <p className="form-status">{result === "saved"
          ? (es ? "Nota guardada." : "Note saved.")
          : (es ? "No se pudo guardar la nota." : "Couldn’t save the note.")}</p>
      )}
    </form>
  );
}
