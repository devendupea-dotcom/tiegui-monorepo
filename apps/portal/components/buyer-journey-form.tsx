"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

export default function BuyerJourneyForm({
  endpoint,
  stages,
  currentStage,
  staff,
  reviewId,
  completed,
  privateClips = false,
}: {
  endpoint: string;
  stages: { key: string; label: string }[];
  currentStage: string;
  staff?: boolean;
  reviewId?: string;
  completed?: boolean;
  privateClips?: boolean;
}) {
  const router = useRouter();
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
    if (!response.ok || !result?.ok)
      throw new Error(result?.error || "Unable to save. Please try again.");
    return result;
  }

  return (
    <form
      className="auth-form journey-form"
      onSubmit={async (event) => {
        event.preventDefault();
        if (lock.current) return;
        const form = event.currentTarget;
        const data = new FormData(form);
        const advance = data.has("advance");
        const stage = advance ? currentStage : String(data.get("stage"));
        const text = String(data.get("text") || "").trim();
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
                "Choose an MP4, MOV, or WebM clip up to 12 MB. Trim a longer video before uploading.",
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
                throw new Error("Could not prepare the private clip.");
              for (
                let start = 0, part = 0;
                start < video.size;
                start += chunkSize, part++
              ) {
                setMessage(
                  `Uploading clip · ${Math.min(100, Math.floor((start / video.size) * 100))}%`,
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
                    body?.error ||
                      "Video upload interrupted. Try posting again.",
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
                  "Video upload failed. Check your connection and try again.",
                );
            }
            entry.uploaded = true;
            setMessage("Publishing update…");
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
              ? "Update saved and email sent."
              : result.emailState === "FAILED" ||
                  result.emailState === "NOT_AVAILABLE"
                ? "Update saved in the project room. Email could not be sent."
                : "Update saved in the project room.",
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
          Journey step
          <select name="stage" defaultValue={currentStage}>
            {stages.map((stage) => (
              <option key={stage.key} value={stage.key}>
                {stage.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          {reviewId ? "Review note for the buyer" : "Project update"}
          <textarea
            name="text"
            rows={4}
            maxLength={2000}
            required
            placeholder={
              staff
                ? "What changed? What happens next?"
                : "For example: My lender told me the financing was approved."
            }
          />
        </label>
        {staff && !reviewId ? (
          <label>
            Progress video (optional)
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
                ? "MP4, MOV, or WebM up to 12 MB. Trim longer clips; MP4 works best on phones."
                : "MP4 recommended for phones. Up to 100 MB."}
            </small>
          </label>
        ) : null}
        {staff && !completed ? (
          <label className="journey-advance">
            <input name="advance" type="checkbox" /> Mark the current step
            complete
          </label>
        ) : null}
        <button className="btn primary" type="submit">
          {busy
            ? "Saving…"
            : reviewId
              ? "Record review"
              : staff
                ? "Post update"
                : "Send update for review"}
        </button>
      </fieldset>
      {message ? <p role="status">{message}</p> : null}
      {error ? (
        <p role="alert" className="form-status">
          {error}
        </p>
      ) : null}
    </form>
  );
}
