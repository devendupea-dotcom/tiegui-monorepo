"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useRef, useState, useTransition } from "react";
import JobPhotoUploader from "../../job-photo-uploader";
import type { JobNextAction } from "@/lib/job-next-action";
import type { VisitPhotoStage } from "@/lib/job-visit-photos";

const actionLabels = {
  "schedule-visit": "Schedule Visit",
  "start-visit": "Start visit",
  "add-before-photo": "Add before photo",
  "add-after-photo": "Add after photo",
  "finish-visit": "Mark visit done",
  "draft-invoice": "Send Invoice",
  "send-invoice": "Send Invoice",
  "view-invoice": "View invoice",
  "open-invoices": "Open invoices",
} satisfies Record<JobNextAction, string>;

export default function JobNextActionCard({
  action,
  jobId,
  orgId,
  eventId,
  estimateId,
  photoLeadId,
  savedPhotoStages,
  invoiceHref,
  scheduleHref,
}: {
  action: JobNextAction;
  jobId: string;
  orgId: string;
  eventId?: string;
  estimateId?: string;
  photoLeadId?: string;
  savedPhotoStages: { before: boolean; after: boolean };
  invoiceHref?: string;
  scheduleHref?: string;
}) {
  const router = useRouter();
  const [refreshing, startTransition] = useTransition();
  const [pending, setPending] = useState(false);
  const [photoStage, setPhotoStage] = useState<VisitPhotoStage | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const lock = useRef(false);
  const photoFormId = useId();
  const busy = refreshing || pending || uploadingPhoto;
  const workInProgress =
    action === "add-before-photo" ||
    action === "add-after-photo" ||
    action === "finish-visit";
  const showPhotoActions = workInProgress && photoLeadId && eventId;

  async function update(
    next: "start-visit" | "finish-visit" | "draft-invoice",
  ) {
    if (lock.current || busy) return;
    lock.current = true;
    setPending(true);
    setError("");
    setNotice("");
    try {
      const isInvoice = next === "draft-invoice";
      const response = await fetch(
        isInvoice
          ? `/api/estimates/${encodeURIComponent(estimateId || "")}/convert`
          : `/api/jobs/${encodeURIComponent(jobId)}/operational-status`,
        {
          method: isInvoice ? "POST" : "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            isInvoice
              ? { invoiceJobId: jobId, createInvoice: true }
              : { action: next, eventId },
          ),
        },
      );
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.ok || (isInvoice && !result.invoiceId)) {
        throw new Error(
          result?.error || "Could not update this job. Try again.",
        );
      }
      setPhotoStage(null);
      if (isInvoice) {
        startTransition(() =>
          router.push(
            `/app/invoices/${encodeURIComponent(result.invoiceId)}?orgId=${encodeURIComponent(orgId)}&fromJob=1#invoice-agreements`,
          ),
        );
      } else {
        setNotice(
          next === "start-visit" ? "Visit started." : "Visit marked done.",
        );
        startTransition(() => router.refresh());
      }
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not update this job.",
      );
    } finally {
      lock.current = false;
      setPending(false);
    }
  }

  return (
    <section
      className="job-next-action-card"
      aria-label="Next job action"
      aria-busy={busy}
    >
      <p className="fieldboard-kicker">Next action</p>
      {showPhotoActions ? (
        <div
          className="job-visit-photo-controls"
          role="group"
          aria-label="Before and after photos"
        >
          {(["before", "after"] as const).map((stage) => (
            <div key={stage}>
              <button
                type="button"
                className={`btn ${action === `add-${stage}-photo` ? "primary" : "secondary"}`}
                onClick={() =>
                  setPhotoStage((current) => (current === stage ? null : stage))
                }
                disabled={busy}
                aria-expanded={photoStage === stage}
                aria-controls={photoFormId}
              >
                {actionLabels[`add-${stage}-photo`]}
              </button>
              <span className="muted">
                {savedPhotoStages[stage] ? "Saved" : "No photo yet"}
              </span>
            </div>
          ))}
        </div>
      ) : null}
      <div id={photoFormId}>
        {showPhotoActions && photoStage ? (
          <div className="job-visit-photo-upload">
            <h3>{photoStage === "before" ? "Before photo" : "After photo"}</h3>
            <JobPhotoUploader
              key={photoStage}
              jobId={photoLeadId}
              uploadPath={`/api/jobs/${encodeURIComponent(jobId)}/visits/${encodeURIComponent(eventId)}/photos/${photoStage}`}
              onBusyChange={setUploadingPhoto}
              onUploaded={() => {
                setNotice(
                  photoStage === "before"
                    ? "Before photo saved."
                    : "After photo saved.",
                );
                setPhotoStage(null);
              }}
            />
          </div>
        ) : null}
      </div>
      <div className="job-next-action-buttons">
        {action === "schedule-visit" && scheduleHref ? (
          <Link className="btn primary" href={scheduleHref}>
            {actionLabels[action]}
          </Link>
        ) : (action === "send-invoice" ||
            action === "view-invoice" ||
            action === "open-invoices") &&
          invoiceHref ? (
          <Link className="btn primary" href={invoiceHref}>
            {actionLabels[action]}
          </Link>
        ) : workInProgress ||
          action === "start-visit" ||
          action === "draft-invoice" ? (
          <button
            className={`btn ${workInProgress && action !== "finish-visit" ? "secondary" : "primary"}`}
            disabled={busy}
            type="button"
            onClick={() =>
              void update(
                workInProgress
                  ? "finish-visit"
                  : action === "start-visit"
                    ? action
                    : "draft-invoice",
              )
            }
          >
            {pending
              ? "Saving…"
              : workInProgress
                ? actionLabels["finish-visit"]
                : actionLabels[action]}
          </button>
        ) : null}
      </div>
      {notice ? (
        <p className="form-status" role="status">
          {notice}
        </p>
      ) : null}
      {error ? (
        <p className="form-status error" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}
