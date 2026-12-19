"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import JobPhotoUploader from "../../job-photo-uploader";
import ScopeVoiceNote from "./scope-voice-note";
import {
  jobScopeMeasurementLength,
  jobScopeMeasurementLimit,
  jobScopeNextStepLimit,
  jobScopeNoteLimit,
  jobScopePhotoLimit,
  jobScopeTextLimit,
  readJobScopeDraft,
  type JobScopeDraft,
  type SavedJobScopeDraft,
} from "@/lib/job-scope-draft";

type Photo = { id: string; title: string };

export default function JobScopePanel({
  jobId,
  leadId,
  photos,
  initialDraft,
  initialEstimateHref,
  voiceEnabled,
  voiceSettingsHref,
}: {
  jobId: string;
  leadId: string;
  photos: Photo[];
  initialDraft: SavedJobScopeDraft | null;
  initialEstimateHref?: string;
  voiceEnabled: boolean;
  voiceSettingsHref?: string;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const router = useRouter();
  const [savedDraft, setSavedDraft] = useState(initialDraft);
  const [estimate, setEstimate] = useState(
    initialDraft && initialEstimateHref
      ? { scopeDraftId: initialDraft.id, href: initialEstimateHref }
      : null,
  );
  const [scope, setScope] = useState(initialDraft?.scope ?? "");
  const [measurementText, setMeasurementText] = useState(
    initialDraft?.missingMeasurements.join("\n") ?? "",
  );
  const [nextStep, setNextStep] = useState(initialDraft?.nextStep ?? "");
  const [showReview, setShowReview] = useState(Boolean(initialDraft));
  const [pending, setPending] = useState<"POST" | "PUT" | "ESTIMATE" | null>(
    null,
  );
  const [voiceBusy, setVoiceBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const lock = useRef(false);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const reviewId = useId();
  const endpoint = `/api/jobs/${encodeURIComponent(jobId)}/scope-draft`;
  const photoIds = selected.filter((id) =>
    photos.some((photo) => photo.id === id),
  );
  const busy = Boolean(pending) || voiceBusy;
  const reviewedDraft = readJobScopeDraft({
    scope,
    missingMeasurements: measurementText
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean),
    nextStep,
  });
  const scopeIsSaved = Boolean(
    savedDraft &&
    reviewedDraft &&
    reviewedDraft.scope === savedDraft.scope &&
    reviewedDraft.nextStep === savedDraft.nextStep &&
    JSON.stringify(reviewedDraft.missingMeasurements) ===
      JSON.stringify(savedDraft.missingMeasurements),
  );
  const estimateHref =
    scopeIsSaved && estimate?.scopeDraftId === savedDraft?.id
      ? estimate?.href
      : null;

  async function submit(method: "POST" | "PUT") {
    if (lock.current || busy) return;
    const data =
      method === "POST"
        ? { photoIds, note }
        : { baseDraftId: savedDraft?.id ?? null, draft: reviewedDraft };
    setNotice("");
    setError("");
    if (method === "PUT" && "draft" in data && !data.draft) {
      setError(
        "Enter the scope and next step. Keep the measurement list to ten short items.",
      );
      return;
    }
    lock.current = true;
    setPending(method);
    try {
      const response = await fetch(endpoint, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
        signal: AbortSignal.timeout(55_000),
      });
      const payload = await response.json().catch(() => null);
      const result: JobScopeDraft | null = readJobScopeDraft(payload?.draft);
      if (!response.ok || !payload?.ok || !result) {
        throw new Error(
          payload?.error || "Couldn't finish the scope draft. Try again.",
        );
      }
      setScope(result.scope);
      setMeasurementText(result.missingMeasurements.join("\n"));
      setNextStep(result.nextStep);
      setShowReview(true);
      if (method === "PUT") {
        setSavedDraft({ ...result, id: payload.draft.id });
        setNotice("Scope draft saved to this job.");
      } else {
        setNotice("Draft ready to review.");
        window.requestAnimationFrame(() => reviewHeading.current?.focus());
      }
    } catch (cause) {
      setError(
        cause instanceof Error && cause.name !== "TimeoutError"
          ? cause.message
          : "This is taking too long. Your edits are still here. Try again.",
      );
    } finally {
      lock.current = false;
      setPending(null);
    }
  }

  async function createEstimate() {
    if (lock.current || busy || !scopeIsSaved || !savedDraft) return;
    lock.current = true;
    setPending("ESTIMATE");
    setError("");
    setNotice("");
    try {
      const response = await fetch(`${endpoint}/estimate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scopeDraftId: savedDraft.id }),
        signal: AbortSignal.timeout(20_000),
      });
      const payload = await response.json().catch(() => null);
      if (
        !response.ok ||
        !payload?.ok ||
        typeof payload.redirectTo !== "string"
      ) {
        throw new Error(
          payload?.error || "Couldn't create a draft estimate. Try again.",
        );
      }
      setEstimate({ scopeDraftId: savedDraft.id, href: payload.redirectTo });
      router.push(payload.redirectTo);
    } catch (cause) {
      setError(
        cause instanceof Error && cause.name !== "TimeoutError"
          ? cause.message
          : "This is taking too long. Your scope is saved. Try again to open the estimate.",
      );
    } finally {
      lock.current = false;
      setPending(null);
    }
  }

  return (
    <section
      id="job-ai-scope"
      className="card job-scope-panel"
      aria-labelledby="job-ai-scope-title"
    >
      <header className="job-handoff-section-heading">
        <div>
          <h2 id="job-ai-scope-title">Draft a scope with AI</h2>
          <p className="muted">
            Use site photos and a voice note to draft the work, spot measurement
            gaps, and decide what to do next.
          </p>
        </div>
      </header>

      <details
        className="job-workspace-tools scope-draft-sources"
        open={!initialDraft}
      >
        <summary>Photos and site note</summary>
        <details className="job-workspace-tools scope-add-photo">
          <summary>Take or upload a site photo</summary>
          <JobPhotoUploader jobId={leadId} />
        </details>
        <form
          className="auth-form"
          onSubmit={(event) => {
            event.preventDefault();
            void submit("POST");
          }}
        >
          <fieldset className="scope-photo-options" disabled={Boolean(pending)}>
            <legend>
              Recent site photos{" "}
              <span className="muted">
                · {photoIds.length} of {jobScopePhotoLimit} selected
              </span>
            </legend>
            {photos.length ? (
              photos.map((photo) => (
                <label key={photo.id}>
                  <input
                    type="checkbox"
                    checked={photoIds.includes(photo.id)}
                    disabled={
                      !photoIds.includes(photo.id) &&
                      photoIds.length >= jobScopePhotoLimit
                    }
                    onChange={(event) => {
                      const checked = event.currentTarget.checked;
                      setSelected(
                        checked
                          ? [...photoIds, photo.id]
                          : photoIds.filter((id) => id !== photo.id),
                      );
                    }}
                  />
                  <span>{photo.title}</span>
                </label>
              ))
            ) : (
              <p className="muted">Add a site photo to get started.</p>
            )}
          </fieldset>
          {voiceEnabled ? (
            <ScopeVoiceNote
              leadId={leadId}
              disabled={Boolean(pending)}
              onBusyChange={setVoiceBusy}
              onTranscript={(text) =>
                setNote((current) =>
                  [current.trim(), text]
                    .filter(Boolean)
                    .join("\n\n")
                    .slice(0, jobScopeNoteLimit),
                )
              }
            />
          ) : (
            <p className="muted">
              Type your site note below.
              {voiceSettingsHref ? (
                <>
                  {" "}
                  Enable voice notes in{" "}
                  <a href={voiceSettingsHref}>Workspace settings</a> to record
                  here.
                </>
              ) : null}
            </p>
          )}
          <label>
            Site note or transcript
            <textarea
              value={note}
              onChange={(event) => setNote(event.target.value)}
              rows={4}
              disabled={Boolean(pending)}
              maxLength={jobScopeNoteLimit}
              placeholder="What work did you discuss? Add known dimensions and their units."
            />
          </label>
          <button
            className="btn primary"
            disabled={busy || !note.trim() || !photoIds.length}
            type="submit"
          >
            {pending === "POST" ? "Drafting scope…" : "Generate draft scope"}
          </button>
        </form>
      </details>

      {showReview ? (
        <form
          className="auth-form scope-draft-review"
          aria-labelledby={reviewId}
          onSubmit={(event) => {
            event.preventDefault();
            void submit("PUT");
          }}
        >
          <h3 id={reviewId} ref={reviewHeading} tabIndex={-1}>
            Review your draft
          </h3>
          <label>
            Draft scope
            <textarea
              rows={6}
              value={scope}
              required
              maxLength={jobScopeTextLimit}
              disabled={busy}
              onChange={(event) => setScope(event.target.value)}
            />
          </label>
          <label>
            Missing measurements
            <textarea
              rows={3}
              value={measurementText}
              disabled={busy}
              maxLength={
                jobScopeMeasurementLimit * (jobScopeMeasurementLength + 1)
              }
              placeholder="No measurement gaps flagged"
              onChange={(event) => setMeasurementText(event.target.value)}
            />
            <span className="muted">
              One measurement per line. Confirm dimensions on site.
            </span>
          </label>
          <label>
            Suggested next step
            <textarea
              rows={2}
              value={nextStep}
              required
              disabled={busy}
              maxLength={jobScopeNextStepLimit}
              onChange={(event) => setNextStep(event.target.value)}
            />
          </label>
          <div className="scope-draft-actions">
            <button
              type="submit"
              className={`btn ${scopeIsSaved ? "secondary" : "primary"}`}
              disabled={busy || !scope.trim() || !nextStep.trim()}
            >
              {pending === "PUT" ? "Saving…" : "Save scope draft"}
            </button>
            {estimateHref ? (
              <Link className="btn primary" href={estimateHref}>
                Open estimate
              </Link>
            ) : (
              <button
                type="button"
                className={`btn ${scopeIsSaved ? "primary" : "secondary"}`}
                disabled={busy || !scopeIsSaved}
                onClick={() => void createEstimate()}
              >
                {pending === "ESTIMATE"
                  ? "Creating draft estimate…"
                  : "Create draft estimate"}
              </button>
            )}
          </div>
          <p className="muted scope-draft-action-hint">
            {scopeIsSaved
              ? "Your estimate includes the job photos and editable, unpriced line items."
              : "Save your reviewed scope to create a draft estimate."}
          </p>
        </form>
      ) : null}
      {error ? (
        <p className="form-status error" role="alert">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="form-status" role="status">
          {notice}
        </p>
      ) : null}
    </section>
  );
}
