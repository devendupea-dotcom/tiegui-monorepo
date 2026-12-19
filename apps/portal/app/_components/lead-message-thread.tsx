"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { formatInTimeZone } from "date-fns-tz";
import { DEFAULT_CALENDAR_TIMEZONE, parseUtcDateTime } from "@/lib/calendar/dates";

type ThreadMessage = {
  id: string;
  direction: "INBOUND" | "OUTBOUND";
  fromNumberE164: string;
  toNumberE164: string;
  body: string;
  provider: "TWILIO";
  providerMessageSid: string | null;
  status: "QUEUED" | "SENT" | "DELIVERED" | "FAILED" | null;
  createdAt: string;
};

type ThreadTemplate = {
  id: string;
  name: string;
  body: string;
};

type LeadMessageThreadProps = {
  leadId: string;
  initialMessages: ThreadMessage[];
  templates?: ThreadTemplate[];
  senderNumber?: string | null;
  canSend?: boolean;
  readOnlyHistory?: boolean;
  composerNotice?: string | null;
};

function formatMessageTimestamp(value: string): string {
  // A fixed pattern avoids browser-specific punctuation during hydration.
  const date = parseUtcDateTime(value);
  return date ? formatInTimeZone(date, DEFAULT_CALENDAR_TIMEZONE, "MMM d, h:mm a") : "-";
}

function createClientMutationId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `sms-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export default function LeadMessageThread({
  leadId,
  initialMessages,
  templates = [],
  senderNumber = null,
  canSend = true,
  readOnlyHistory = false,
  composerNotice = null,
}: LeadMessageThreadProps) {
  const [messages, setMessages] = useState<ThreadMessage[]>(initialMessages);
  const [draft, setDraft] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setMessages(initialMessages);
  }, [initialMessages]);

  useEffect(() => {
    if (!scrollRef.current) return;
    scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages.length]);

  const orderedMessages = useMemo(
    () => [...messages].sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()),
    [messages],
  );

  async function handleSend(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const body = draft.trim();
    if (!body || submitting || submittingRef.current || !senderNumber || !canSend || readOnlyHistory) {
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    setStatus(null);

    const idempotencyKey = createClientMutationId();
    const tempId = `temp-${Date.now()}`;
    const optimisticMessage: ThreadMessage = {
      id: tempId,
      direction: "OUTBOUND",
      fromNumberE164: "",
      toNumberE164: "",
      body,
      provider: "TWILIO",
      providerMessageSid: null,
      status: "QUEUED",
      createdAt: new Date().toISOString(),
    };

    setMessages((current) => [...current, optimisticMessage]);
    setDraft("");

    try {
      const response = await fetch(`/api/leads/${leadId}/messages`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify({ body, idempotencyKey }),
      });

      const payload = (await response.json()) as {
        ok?: boolean;
        error?: string;
        notice?: string;
        deliveryState?: "SENT" | "QUEUED" | "FAILED" | "SUPPRESSED" | "NOT_LIVE";
        liveSend?: boolean;
        message?: Omit<ThreadMessage, "createdAt"> & { createdAt: string | Date };
      };

      if (!response.ok || !payload.ok || !payload.message) {
        setMessages((current) => current.filter((message) => message.id !== tempId));
        setStatus(
          payload.notice ||
            payload.error ||
            (payload.deliveryState === "SUPPRESSED"
              ? "Message blocked because the contact is opted out."
              : payload.deliveryState === "NOT_LIVE"
                ? "Messaging is not live for this workspace yet."
                : "Could not send message."),
        );
        setSubmitting(false);
        submittingRef.current = false;
        return;
      }

      const confirmedMessage: ThreadMessage = {
        ...payload.message,
        createdAt: new Date(payload.message.createdAt).toISOString(),
      };

      setMessages((current) =>
        current.map((message) => (message.id === tempId ? confirmedMessage : message)),
      );
      if (confirmedMessage.status === "FAILED") {
        setStatus(payload.notice || "Message failed to send.");
      } else if (confirmedMessage.status === "QUEUED") {
        setStatus(
          payload.notice ||
            (payload.liveSend
              ? "Message queued."
              : "Messaging is not live yet. Message saved as queued."),
        );
      } else {
        setStatus(payload.notice || "Message sent.");
      }
    } catch {
      setMessages((current) => current.filter((message) => message.id !== tempId));
      setStatus("Could not send message.");
    } finally {
      setSubmitting(false);
      submittingRef.current = false;
    }
  }

  return (
    <div className="message-thread">
      <div className="message-thread-scroll" ref={scrollRef}>
        {orderedMessages.length === 0 ? (
          <p className="muted">No messages yet.</p>
        ) : (
          orderedMessages.map((message) => (
            <div
              key={message.id}
              className={`message-row ${message.direction === "OUTBOUND" ? "outbound" : "inbound"}`}
            >
              <div className={`message-bubble ${message.direction === "OUTBOUND" ? "outbound" : "inbound"}`}>
                <p>{message.body}</p>
                <p className="message-meta">
                  {formatMessageTimestamp(message.createdAt)}
                  {message.direction === "OUTBOUND" && message.status ? ` • ${message.status}` : ""}
                </p>
              </div>
            </div>
          ))
        )}
      </div>

      {readOnlyHistory ? (
        <p className="muted">You’re viewing older messages. Open the newest page to reply.</p>
      ) : (
      <form className="message-compose" onSubmit={handleSend}>
        {senderNumber ? (
          <p className="muted">
            Sending from <code>{senderNumber}</code>
          </p>
        ) : (
          <p className="muted">No org SMS sender configured yet.</p>
        )}
        {composerNotice ? <p className="muted">{composerNotice}</p> : null}
        {templates.length > 0 ? (
          <div className="template-pills">
            {templates.map((template) => (
                <button
                  key={template.id}
                  type="button"
                  className="template-chip"
                  onClick={() => setDraft(template.body)}
                  disabled={submitting || !senderNumber || !canSend}
                >
                  {template.name}
                </button>
              ))}
          </div>
        ) : null}
        <textarea
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="Type a message"
          rows={3}
          maxLength={1600}
          disabled={submitting || !senderNumber || !canSend}
        />
        <div className="message-compose-actions">
          <span className="muted">{draft.length}/1600</span>
          <button
            className="btn primary"
            type="submit"
            disabled={submitting || !draft.trim() || !senderNumber || !canSend}
          >
            Send
          </button>
        </div>
      </form>
      )}

      {status ? <p className="form-status">{status}</p> : null}
    </div>
  );
}
