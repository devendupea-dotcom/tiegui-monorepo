"use client";

import type { EstimateStatus } from "@prisma/client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";

export default function JobEstimateReview({
  jobId,
  estimateId,
  estimateHref,
  estimateNumber,
  title,
  totalLabel,
  status,
  approved,
  expired,
  linkRevoked,
  approvalDate,
  decisionName,
  decisionNote,
  customerEmail,
  canSend,
  sendIssues,
}: {
  jobId: string;
  estimateId: string;
  estimateHref: string;
  estimateNumber: string;
  title: string;
  totalLabel: string;
  status: EstimateStatus;
  approved: boolean;
  expired: boolean;
  linkRevoked: boolean;
  approvalDate?: string;
  decisionName: string | null;
  decisionNote: string | null;
  customerEmail: string;
  canSend: boolean;
  sendIssues: string[];
}) {
  const router = useRouter();
  const [email, setEmail] = useState(customerEmail);
  const [sending, setSending] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const sendLock = useRef(false);
  const shared = status === "SENT" || status === "VIEWED";
  const awaiting = shared && !expired && !linkRevoked;
  const statusLabel = approved
    ? "Approved"
    : status === "DECLINED"
      ? "Changes requested"
      : expired || status === "EXPIRED"
        ? "Expired"
        : shared
          ? linkRevoked
            ? "Link revoked"
            : "Awaiting approval"
          : status === "CONVERTED"
            ? "Converted"
            : "Draft";

  useEffect(() => {
    if (!awaiting) return;
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    const interval = window.setInterval(refreshWhenVisible, 15_000);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [awaiting, router]);

  async function emailEstimate() {
    if (sendLock.current) return;
    sendLock.current = true;
    setSending(true);
    setError("");
    setMessage("");
    try {
      const endpoint = `/api/jobs/${encodeURIComponent(jobId)}/estimates/${encodeURIComponent(estimateId)}/send`;
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ recipientEmail: email }),
        signal: AbortSignal.timeout(25_000),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.ok) {
        throw new Error(
          payload?.error ||
            "Couldn't confirm the email. Check the estimate status and try again.",
        );
      }
      setMessage(payload.message);
      startRefresh(() => router.refresh());
    } catch (cause) {
      setError(
        cause instanceof Error && cause.name !== "TimeoutError"
          ? cause.message
          : "Couldn't confirm the email. Check the estimate status and try again.",
      );
    } finally {
      setSending(false);
      sendLock.current = false;
    }
  }

  return (
    <section
      className="card job-estimate-review"
      id="job-estimate-review"
      aria-labelledby="job-estimate-review-title"
    >
      <header className="job-handoff-section-heading">
        <h2 id="job-estimate-review-title">Customer estimate</h2>
        <span
          className={`badge status-${approved ? "approved" : status.toLowerCase()}`}
        >
          {statusLabel}
        </span>
      </header>
      <div className="job-estimate-review-summary">
        <div>
          <h3>{title}</h3>
          <span className="muted">{estimateNumber}</span>
        </div>
        <strong>{totalLabel}</strong>
      </div>
      <div className="job-estimate-review-decision" role="status">
        {approved ? (
          <>
            <strong>
              {decisionName
                ? `Approved by ${decisionName}`
                : "Estimate approved"}
            </strong>
            {approvalDate ? <p className="muted">{approvalDate}</p> : null}
          </>
        ) : awaiting ? (
          <p className="muted">
            {status === "VIEWED"
              ? "Customer viewed the estimate."
              : "The approval link is ready for the customer."}
          </p>
        ) : null}
        {decisionNote && (approved || status === "DECLINED") ? (
          <p>{decisionNote}</p>
        ) : null}
      </div>
      {status === "DRAFT" && canSend ? (
        expired || sendIssues.length ? (
          <p className="muted">
            {expired
              ? "Update the valid-through date before emailing."
              : sendIssues.join(" ")}
          </p>
        ) : (
          <details className="job-workspace-tools job-estimate-send">
            <summary>Send estimate</summary>
            <form
              className="auth-form"
              onSubmit={(event) => {
                event.preventDefault();
                void emailEstimate();
              }}
            >
              <label>
                Customer email
                <input
                  type="email"
                  autoComplete="email"
                  required
                  maxLength={320}
                  value={email}
                  disabled={sending || refreshing}
                  onChange={(event) => setEmail(event.currentTarget.value)}
                />
              </label>
              <button
                className="btn primary"
                type="submit"
                disabled={sending || refreshing}
              >
                {sending ? "Sending…" : "Send approval email"}
              </button>
              <p className="muted">
                The customer gets a secure link to review and approve on their
                phone.
              </p>
            </form>
          </details>
        )
      ) : null}
      {message ? (
        <p className="form-status" role="status">
          {message}
        </p>
      ) : null}
      {error ? (
        <p className="form-status error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="job-estimate-review-actions">
        <Link className="btn secondary" href={estimateHref}>
          Open estimate
        </Link>
        {awaiting ? (
          <button
            type="button"
            className="btn secondary"
            disabled={refreshing}
            onClick={() => startRefresh(() => router.refresh())}
          >
            {refreshing ? "Checking…" : "Check for approval"}
          </button>
        ) : null}
      </div>
    </section>
  );
}
