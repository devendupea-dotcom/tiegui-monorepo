"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

export default function JobVisitConfirmation({
  jobId,
  eventId,
  version,
  customerEmail,
  sentEmail,
}: {
  jobId: string;
  eventId: string;
  version: string;
  customerEmail: string;
  sentEmail: string | null;
}) {
  const router = useRouter();
  const [email, setEmail] = useState(customerEmail);
  const [sending, setSending] = useState(false);
  const [recipient, setRecipient] = useState<string | null>(null);
  const [error, setError] = useState("");
  const lock = useRef(false);
  const confirmedTo = recipient || sentEmail;

  async function sendConfirmation() {
    if (lock.current) return;
    lock.current = true;
    setSending(true);
    setError("");
    try {
      const endpoint = `/api/jobs/${encodeURIComponent(jobId)}/visits/${encodeURIComponent(eventId)}/confirmation`;
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(25_000),
        body: JSON.stringify({ version, recipientEmail: email }),
      });
      const result = await response.json().catch(() => null);
      if (
        !response.ok ||
        !result?.ok ||
        typeof result.recipientEmail !== "string"
      ) {
        throw new Error(
          result?.error ||
            "Couldn't confirm the email. The visit is still booked. Try again.",
        );
      }
      setRecipient(result.recipientEmail);
      router.refresh();
    } catch (cause) {
      setError(
        cause instanceof Error && cause.name !== "TimeoutError"
          ? cause.message
          : "Couldn't confirm the email. The visit is still booked. Try again.",
      );
    } finally {
      lock.current = false;
      setSending(false);
    }
  }

  return (
    <section
      className="job-visit-confirmation"
      aria-labelledby="job-visit-confirmation-title"
    >
      <h2 id="job-visit-confirmation-title">Visit confirmation</h2>
      {confirmedTo ? (
        <p className="form-status" role="status">
          Confirmation emailed to {confirmedTo}.
        </p>
      ) : (
        <form
          className="auth-form"
          aria-busy={sending}
          onSubmit={(event) => {
            event.preventDefault();
            void sendConfirmation();
          }}
        >
          <label>
            Customer email
            <input
              type="email"
              value={email}
              required
              autoComplete="email"
              maxLength={320}
              disabled={sending}
              onChange={(event) => setEmail(event.currentTarget.value)}
            />
          </label>
          <button type="submit" className="btn primary" disabled={sending}>
            {sending ? "Sending…" : "Send confirmation"}
          </button>
          {error ? (
            <p className="form-status error" role="alert">
              {error}
            </p>
          ) : null}
        </form>
      )}
    </section>
  );
}
