"use client";

import { useEffect, useRef, useState } from "react";

const maxBytes = 3 * 1024 * 1024;
const maxSeconds = 90;

export default function ScopeVoiceNote({
  leadId,
  disabled,
  onBusyChange,
  onTranscript,
}: {
  leadId: string;
  disabled: boolean;
  onBusyChange: (busy: boolean) => void;
  onTranscript: (text: string) => void;
}) {
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const requestRef = useRef<AbortController | null>(null);
  const stopTimer = useRef<number | null>(null);
  const active = useRef(true);
  const lock = useRef(false);
  const [phase, setPhase] = useState<
    "idle" | "permission" | "recording" | "transcribing"
  >("idle");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  function releaseMic() {
    if (stopTimer.current !== null) window.clearTimeout(stopTimer.current);
    stopTimer.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }

  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      requestRef.current?.abort();
      const recorder = recorderRef.current;
      if (recorder) {
        recorder.onstop = null;
        recorder.onerror = null;
        if (recorder.state !== "inactive") recorder.stop();
      }
      releaseMic();
    };
  }, []);

  async function transcribe(file: File, duration?: number) {
    if (!file.size || file.size > maxBytes) {
      setError("Choose a voice note under 3 MB, or record a shorter clip.");
      lock.current = false;
      onBusyChange(false);
      setPhase("idle");
      return;
    }
    lock.current = true;
    onBusyChange(true);
    setPhase("transcribing");
    setError("");
    setMessage("");
    const data = new FormData();
    data.set("jobId", leadId);
    data.set("audio", file);
    if (duration) data.set("durationSeconds", String(duration));
    const controller = new AbortController();
    requestRef.current = controller;
    const timeout = window.setTimeout(() => controller.abort(), 50_000);
    try {
      const response = await fetch("/api/transcribe", {
        method: "POST",
        body: data,
        signal: controller.signal,
      });
      const result = await response.json().catch(() => null);
      if (
        !response.ok ||
        !result?.ok ||
        typeof result.text !== "string" ||
        !result.text.trim()
      ) {
        throw new Error(
          result?.error || "Couldn't transcribe the recording. Try again.",
        );
      }
      if (!active.current) return;
      onTranscript(result.text.trim());
      setMessage("Transcript added. You can edit it below.");
    } catch (cause) {
      if (active.current)
        setError(
          controller.signal.aborted
            ? "Transcription timed out. Try again or type your note."
            : cause instanceof Error
              ? cause.message
              : "Couldn't transcribe the recording.",
        );
    } finally {
      window.clearTimeout(timeout);
      requestRef.current = null;
      lock.current = false;
      if (active.current) {
        onBusyChange(false);
        setPhase("idle");
      }
    }
  }

  function stopRecording() {
    const recorder = recorderRef.current;
    if (recorder?.state === "recording") recorder.stop();
  }

  async function record() {
    if (lock.current || disabled) return;
    if (
      typeof MediaRecorder === "undefined" ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      setError(
        "Microphone recording is unavailable here. Upload an audio file or type your note.",
      );
      return;
    }
    lock.current = true;
    onBusyChange(true);
    setPhase("permission");
    setMessage("");
    setError("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!active.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      const preferredType = ["audio/webm;codecs=opus", "audio/mp4"].find(
        (mime) => MediaRecorder.isTypeSupported(mime),
      );
      const recorder = new MediaRecorder(
        stream,
        preferredType ? { mimeType: preferredType } : undefined,
      );
      recorderRef.current = recorder;
      const chunks: Blob[] = [];
      const start = Date.now();
      recorder.ondataavailable = ({ data }) => {
        if (data.size) chunks.push(data);
      };
      recorder.onerror = () => {
        recorder.onstop = null;
        releaseMic();
        lock.current = false;
        if (active.current) {
          setPhase("idle");
          onBusyChange(false);
          setError(
            "The recording was interrupted. Try again or upload an audio file.",
          );
        }
      };
      recorder.onstop = () => {
        releaseMic();
        recorderRef.current = null;
        if (!active.current) return;
        const type = recorder.mimeType || chunks[0]?.type || "audio/webm";
        const extension = type.includes("mp4")
          ? "m4a"
          : type.includes("ogg")
            ? "ogg"
            : "webm";
        const file = new File(chunks, `site-note.${extension}`, { type });
        void transcribe(
          file,
          Math.min(
            maxSeconds,
            Math.max(1, Math.round((Date.now() - start) / 1000)),
          ),
        );
      };
      recorder.start();
      stopTimer.current = window.setTimeout(stopRecording, maxSeconds * 1000);
      setPhase("recording");
    } catch {
      releaseMic();
      lock.current = false;
      if (active.current) {
        onBusyChange(false);
        setPhase("idle");
        setError(
          "Couldn't access the microphone. Check permissions or upload an audio file.",
        );
      }
    }
  }

  return (
    <div className="scope-voice-note">
      <div className="scope-voice-actions">
        <button
          type="button"
          className="btn secondary"
          disabled={disabled || (phase !== "idle" && phase !== "recording")}
          onClick={() =>
            phase === "recording" ? stopRecording() : void record()
          }
        >
          {phase === "recording" ? "Stop recording" : "Record voice note"}
        </button>
        <label className="scope-audio-upload">
          <span>Upload audio</span>
          <input
            type="file"
            accept="audio/*,.m4a,.mp3,.wav,.webm,.ogg"
            disabled={disabled || phase !== "idle"}
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (file && !lock.current) void transcribe(file);
            }}
          />
        </label>
      </div>
      {phase !== "idle" ? (
        <p className="muted" role="status">
          {phase === "recording"
            ? "Recording · up to 90 seconds"
            : phase === "permission"
              ? "Waiting for microphone permission…"
              : "Transcribing voice note…"}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="form-status error">
          {error}
        </p>
      ) : null}
      {message ? (
        <p role="status" className="form-status">
          {message}
        </p>
      ) : null}
    </div>
  );
}
