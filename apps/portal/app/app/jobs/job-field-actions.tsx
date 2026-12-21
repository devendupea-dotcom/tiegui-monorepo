"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { JobNoteStatus, useJobNoteEditor } from "./job-note-editor";

type JobFieldActionsProps = {
  jobId: string;
  voiceNotesEnabled: boolean;
  offlineModeEnabled: boolean;
};

export default function JobFieldActions({ jobId, voiceNotesEnabled, offlineModeEnabled }: JobFieldActionsProps) {
  const router = useRouter();
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaChunksRef = useRef<BlobPart[]>([]);
  const permissionRequest = useRef<symbol | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recordStartedAtRef = useRef<number>(0);
  const editor = useJobNoteEditor(jobId, offlineModeEnabled);
  const { es, busy: savingNote, retry: retryNote } = editor;
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [retryPhoto, setRetryPhoto] = useState<File | null>(null);
  const [retryAudio, setRetryAudio] = useState<{ blob: Blob; durationSeconds: number } | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  async function uploadPhoto(file: File) {
    setUploadingPhoto(true);
    setFeedback(null);
    try {
      const formData = new FormData();
      formData.set("photoFile", file);

      const response = await fetch(`/api/jobs/${jobId}/photos`, {
        method: "POST",
        body: formData,
      });

      const payload = (await response.json().catch(() => null)) as
        | {
            ok?: boolean;
            error?: string;
          }
        | null;

      if (!response.ok || !payload?.ok) {
        setRetryPhoto(file);
        setFeedback(es ? "No se pudo guardar. Inténtalo de nuevo." : payload?.error || "Couldn't save - retry.");
        return;
      }

      setRetryPhoto(null);
      setFeedback(es ? "Foto subida." : "Photo uploaded.");
      router.refresh();
    } catch {
      setRetryPhoto(file);
      setFeedback(es ? "No se pudo guardar. Inténtalo de nuevo." : "Couldn't save - retry.");
    } finally {
      setUploadingPhoto(false);
      if (photoInputRef.current) {
        photoInputRef.current.value = "";
      }
    }
  }

  async function transcribeAndSave(blob: Blob, durationSeconds: number) {
    setTranscribing(true);
    setFeedback(null);

    try {
      const file = new File([blob], "voice-note.webm", { type: blob.type || "audio/webm" });
      const formData = new FormData();
      formData.set("jobId", jobId);
      formData.set("audio", file);
      formData.set("durationSeconds", String(Math.max(1, Math.round(durationSeconds))));

      const response = await fetch("/api/transcribe", {
        method: "POST",
        body: formData,
      });
      const payload = (await response.json().catch(() => null)) as
        | {
            ok?: boolean;
            text?: string;
            error?: string;
          }
        | null;

      if (!response.ok || !payload?.ok || !payload.text?.trim()) {
        setRetryAudio({ blob, durationSeconds });
        setFeedback(es ? "Transcripción fallida. Vuelve a intentarlo." : payload?.error || "Transcription failed. Tap Retry.");
        return;
      }

      await editor.save(payload.text.trim());
      setRetryAudio(null);
    } catch {
      setRetryAudio({ blob, durationSeconds });
      setFeedback(es ? "Transcripción fallida. Vuelve a intentarlo." : "Transcription failed. Tap Retry.");
    } finally {
      setTranscribing(false);
    }
  }

  function releaseRecording() {
    permissionRequest.current = null;
    const recorder = mediaRecorderRef.current;
    mediaRecorderRef.current = null;
    if (recorder) {
      recorder.onstop = null;
      recorder.onerror = null;
      recorder.ondataavailable = null;
      if (recorder.state !== "inactive") recorder.stop();
    }
    mediaStreamRef.current?.getTracks().forEach((track) => track.stop());
    mediaStreamRef.current = null;
    mediaChunksRef.current = [];
  }

  useEffect(() => () => releaseRecording(), [jobId]);

  function stopRecording() {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      recorder.stop();
    }
  }

  async function startRecording() {
    if (!voiceNotesEnabled || recording || transcribing || savingNote || retryNote || permissionRequest.current || mediaRecorderRef.current) return;
    if (typeof window === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setFeedback(es ? "No se puede grabar en este dispositivo." : "Voice recording is not supported on this device.");
      return;
    }

    setFeedback(null);
    const request = Symbol();
    permissionRequest.current = request;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (permissionRequest.current !== request) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      mediaStreamRef.current = stream;
      mediaChunksRef.current = [];
      recordStartedAtRef.current = Date.now();

      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          mediaChunksRef.current.push(event.data);
        }
      };

      recorder.onstop = () => {
        const startedAt = recordStartedAtRef.current || Date.now();
        const durationSeconds = Math.max(1, (Date.now() - startedAt) / 1000);
        const blob = new Blob(mediaChunksRef.current, { type: recorder.mimeType || "audio/webm" });
        mediaChunksRef.current = [];
        mediaRecorderRef.current = null;
        setRecording(false);
        for (const track of stream.getTracks()) {
          track.stop();
        }
        mediaStreamRef.current = null;
        if (blob.size > 0) {
          void transcribeAndSave(blob, durationSeconds);
        } else {
          setFeedback(es ? "No se capturó audio. Inténtalo de nuevo." : "No audio captured. Try again.");
        }
      };

      recorder.onerror = () => {
        releaseRecording();
        setRecording(false);
        setFeedback(es ? "Se detuvo la grabación. Inténtalo de nuevo." : "Recording stopped. Please try again.");
      };
      recorder.start();
      permissionRequest.current = null;
      setRecording(true);
    } catch {
      if (permissionRequest.current !== request) return;
      releaseRecording();
      setFeedback(es ? "No se pudo iniciar la grabación." : "Could not start microphone recording.");
      setRecording(false);
    }
  }

  return (
    <section className="job-field-actions">
      <h3>{es ? "En campo" : "Field Actions"}</h3>
      <div className="job-field-actions-grid">
        <label className="job-note-input">
          <span>{es ? "Nota rápida" : "Quick note"}</span>
          <textarea
            value={editor.text}
            readOnly={savingNote}
            onChange={(event) => editor.edit(event.currentTarget.value)}
            rows={3}
            maxLength={4000}
            placeholder={es ? "¿Qué pasó y cuál es el siguiente paso?" : "Add a quick field update (what happened + next step). Example: Homeowner approved estimate, crew arriving Fri 9:00 AM."}
          />
        </label>
        <div className="job-field-action-row">
          <button
            type="button"
            className="btn primary"
            onClick={() => void editor.save()}
            disabled={savingNote || transcribing || recording || (!retryNote && !editor.text.trim())}
          >
            {savingNote ? (es ? "Guardando…" : "Saving…")
              : retryNote?.voice ? (es ? "Reintentar nota de voz" : "Retry voice note")
              : retryNote ? (es ? "Reintentar" : "Retry save")
              : (es ? "Guardar nota" : "Save Note")}
          </button>

          <input
            ref={photoInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="job-photo-input"
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              if (!file) return;
              void uploadPhoto(file);
            }}
            disabled={uploadingPhoto}
          />
          <button
            type="button"
            className="btn secondary"
            onClick={() => photoInputRef.current?.click()}
            disabled={uploadingPhoto}
          >
            {uploadingPhoto ? (es ? "Subiendo…" : "Uploading…") : (es ? "Agregar foto" : "Add Photo")}
          </button>
          {voiceNotesEnabled ? (
            <button
              type="button"
              className="btn secondary"
              onClick={() => {
                if (recording) {
                  stopRecording();
                } else {
                  void startRecording();
                }
              }}
              disabled={transcribing || savingNote || Boolean(retryNote)}
            >
              {recording ? (es ? "Detener" : "Stop Mic") : transcribing ? (es ? "Transcribiendo…" : "Transcribing…") : (es ? "Grabar" : "Mic")}
            </button>
          ) : null}
        </div>
        {(retryPhoto || (retryAudio && !retryNote)) && !savingNote && !uploadingPhoto && !recording && !transcribing ? (
          <button
            type="button"
            className="btn secondary"
            onClick={() => {
              if (retryPhoto) {
                void uploadPhoto(retryPhoto);
                return;
              }
              if (retryAudio) {
                void transcribeAndSave(retryAudio.blob, retryAudio.durationSeconds);
              }
            }}
          >
            {es ? "Reintentar" : "Retry"}
          </button>
        ) : null}
        <JobNoteStatus editor={editor} jobId={jobId} offline={offlineModeEnabled} />
        {feedback ? <p className="form-status">{feedback}</p> : null}
      </div>
    </section>
  );
}
