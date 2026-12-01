"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { trapDialogFocus } from "@/lib/dialog-focus";

type DeliveryContract = { id: string; title: string; signedAt: string | null };

type SendInvoiceModalProps = {
  contracts?: readonly DeliveryContract[];
  deliveryBlocked?: boolean;
  businessName: string;
  buttonClassName?: string;
  buttonLabel?: string;
  customerEmail?: string | null;
  customerName: string;
  defaultRefreshPayLink?: boolean;
  invoiceNumber: string;
  mode?: "invoice" | "reminder";
  onlinePaymentsAvailable?: boolean;
  previewHref: string;
  sendHref: string;
};

type SendInvoiceResponse = {
  error?: string;
  ok?: boolean;
  sentAt?: string;
  status?: string;
  success?: boolean;
};

type SendInvoicePayload = {
  expectedContractIds?: string[];
  message?: string;
  mode?: "invoice" | "reminder";
  refreshPayLink?: boolean;
};

export default function SendInvoiceModal({
  contracts,
  deliveryBlocked = false,
  businessName,
  buttonClassName = "btn primary",
  buttonLabel,
  customerEmail,
  customerName,
  defaultRefreshPayLink = false,
  invoiceNumber,
  mode = "invoice",
  onlinePaymentsAvailable = false,
  previewHref,
  sendHref,
}: SendInvoiceModalProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [previewContracts, setPreviewContracts] = useState<
    DeliveryContract[] | null
  >(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewAttempt, setPreviewAttempt] = useState(0);
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [refreshPayLink, setRefreshPayLink] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const sendLock = useRef(false);
  const attemptRef = useRef<{ fingerprint: string; key: string } | null>(null);
  const requestRef = useRef<AbortController | null>(null);
  const titleId = useId();
  const descriptionId = useId();

  const normalizedCustomerEmail = customerEmail?.trim() || "";
  const canSend = normalizedCustomerEmail.length > 0;
  const sendCompleted = success !== null;
  const reminderMode = mode === "reminder";
  const subject = reminderMode
    ? `Payment reminder: Invoice #${invoiceNumber} from ${businessName}`
    : `Invoice #${invoiceNumber} from ${businessName}`;
  const includedContracts = contracts ?? previewContracts;
  const loadPreview = contracts === undefined;
  const modalTitle = reminderMode ? "Send Reminder" : "Send Invoice";
  const modalDescription = reminderMode
    ? "Review the recipient and documents before emailing this payment reminder."
    : "Review the recipient and documents before emailing your customer.";
  const messagePlaceholder = reminderMode
    ? "Just a quick reminder that this invoice is still open. Let us know if you need anything."
    : "Thanks for the opportunity. Let us know if you have any questions.";
  const freshPayLinkLabel = reminderMode
    ? "Create a fresh hosted pay link before sending this reminder."
    : "Create a fresh hosted pay link before sending this email.";
  const sendButtonLabel = reminderMode
    ? "Send reminder"
    : includedContracts?.some((contract) => !contract.signedAt)
      ? "Send invoice & request signature"
      : "Send invoice";

  useEffect(() => {
    const dialog = dialogRef.current;
    const trigger = triggerRef.current;
    if (!open || !dialog) return;
    dialog.showModal();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
      if (dialog.open) dialog.close();
      trigger?.focus();
    };
  }, [open]);

  useEffect(() => () => requestRef.current?.abort(), []);

  useEffect(() => {
    if (!open || !loadPreview) return;
    const controller = new AbortController();
    async function loadDocuments() {
      try {
        const response = await fetch(sendHref, { signal: controller.signal });
        const payload = await response.json();
        if (!response.ok || !payload.ok || !Array.isArray(payload.contracts)) {
          throw new Error(
            payload.error || "Couldn't check included documents.",
          );
        }
        if (!controller.signal.aborted) setPreviewContracts(payload.contracts);
      } catch (error) {
        if (!controller.signal.aborted)
          setPreviewError(
            error instanceof Error
              ? error.message
              : "Couldn't check included documents.",
          );
      }
    }
    void loadDocuments();
    return () => controller.abort();
  }, [open, loadPreview, sendHref, previewAttempt]);

  function closeModal() {
    if (sendLock.current) {
      return;
    }

    setOpen(false);
  }

  function openModal() {
    if (success) attemptRef.current = null;
    setError(null);
    setPreviewContracts(null);
    setPreviewError(null);
    setSuccess(null);
    setRefreshPayLink(defaultRefreshPayLink);
    setOpen(true);
  }

  function handlePreviewPdf() {
    window.open(previewHref, "_blank", "noopener,noreferrer");
  }

  async function handleSendInvoice() {
    if (!canSend || !includedContracts || sendLock.current || sendCompleted) {
      return;
    }

    sendLock.current = true;
    setSending(true);
    setError(null);
    setSuccess(null);

    const body = JSON.stringify({
      expectedContractIds: includedContracts
        .map((contract) => contract.id)
        .sort(),
      message: message.trim() || undefined,
      mode,
      refreshPayLink,
    } satisfies SendInvoicePayload);
    const fingerprint = `${sendHref}:${body}`;
    if (attemptRef.current?.fingerprint !== fingerprint) {
      attemptRef.current = { fingerprint, key: createSendAttemptKey() };
    }
    const controller = new AbortController();
    requestRef.current = controller;
    const timeout = window.setTimeout(() => controller.abort(), 60_000);
    try {
      const response = await fetch(sendHref, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": attemptRef.current.key,
        },
        body,
        signal: controller.signal,
      });

      const payload = (await response
        .json()
        .catch(() => null)) as SendInvoiceResponse | null;

      if (!response.ok || !payload?.ok || !payload.success) {
        throw new Error(payload?.error || "Failed to send invoice.");
      }

      setSuccess(
        refreshPayLink
          ? `✓ ${reminderMode ? "Reminder" : "Invoice"} sent to ${normalizedCustomerEmail} with a fresh pay link`
          : `✓ ${reminderMode ? "Reminder" : "Invoice"} sent to ${normalizedCustomerEmail}`,
      );
      router.refresh();
    } catch (sendError) {
      setError(
        controller.signal.aborted
          ? "Delivery confirmation took too long. Check the invoice status or retry this same message safely."
          : sendError instanceof Error
            ? sendError.message
            : `Failed to send ${reminderMode ? "reminder" : "invoice"}.`,
      );
    } finally {
      window.clearTimeout(timeout);
      requestRef.current = null;
      sendLock.current = false;
      setSending(false);
    }
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={buttonClassName}
        disabled={deliveryBlocked}
        onClick={openModal}
      >
        {buttonLabel || modalTitle}
      </button>

      {open ? (
        <dialog
          ref={dialogRef}
          className="quicklead-backdrop"
          aria-labelledby={titleId}
          aria-describedby={descriptionId}
          onCancel={(event) => {
            event.preventDefault();
            closeModal();
          }}
          onKeyDown={trapDialogFocus}
          onClick={(event) => {
            if (event.target === event.currentTarget) closeModal();
          }}
        >
          <div
            className="quicklead-modal send-invoice-modal"
            onClick={(event) => event.stopPropagation()}
          >
            <header>
              <h2 id={titleId}>{modalTitle}</h2>
              <p id={descriptionId} className="muted">
                {modalDescription}
              </p>
            </header>

            <div className="auth-form send-invoice-modal__fields">
              <dl className="invoice-recipient">
                <div>
                  <dt>To</dt>
                  <dd>
                    <strong>{customerName}</strong>
                    <span>{normalizedCustomerEmail || "No email on file"}</span>
                  </dd>
                </div>
                <div>
                  <dt>Subject</dt>
                  <dd>{subject}</dd>
                </div>
              </dl>

              <section
                className="invoice-delivery-contents"
                aria-label="Included in this email"
              >
                <strong>Included in this email</strong>
                <ul>
                  <li>Invoice PDF</li>
                  {includedContracts?.map((contract) => (
                    <li key={contract.id}>
                      {contract.title}
                      <small>
                        {contract.signedAt
                          ? "Signed record link"
                          : "Secure signing link"}
                      </small>
                    </li>
                  ))}
                </ul>
                {previewError ? (
                  <>
                    <p role="alert">{previewError}</p>
                    <button
                      className="btn secondary"
                      type="button"
                      onClick={() => {
                        setPreviewError(null);
                        setPreviewAttempt((attempt) => attempt + 1);
                      }}
                    >
                      Try again
                    </button>
                  </>
                ) : !includedContracts ? (
                  <p role="status">Checking attached contracts…</p>
                ) : null}
              </section>

              <label>
                Add a message (optional)
                <textarea
                  rows={3}
                  maxLength={4000}
                  placeholder={messagePlaceholder}
                  value={message}
                  disabled={sending || sendCompleted}
                  onChange={(event) => setMessage(event.target.value)}
                />
              </label>

              {onlinePaymentsAvailable ? (
                <label
                  style={{ display: "flex", gap: 10, alignItems: "flex-start" }}
                >
                  <input
                    type="checkbox"
                    checked={refreshPayLink}
                    disabled={sending || sendCompleted}
                    onChange={(event) =>
                      setRefreshPayLink(event.target.checked)
                    }
                    style={{ marginTop: 4 }}
                  />
                  <span>{freshPayLinkLabel}</span>
                </label>
              ) : null}
            </div>

            {!canSend ? (
              <p className="send-invoice-modal__notice error" role="alert">
                Add a customer email before sending this invoice.
              </p>
            ) : null}
            {success ? (
              <p className="send-invoice-modal__notice success" role="status">
                {success}
              </p>
            ) : null}
            {error ? (
              <p className="send-invoice-modal__notice error" role="alert">
                {error}
              </p>
            ) : null}

            <div className="quicklead-actions invoice-compose-actions">
              <button
                type="button"
                className="btn secondary"
                onClick={closeModal}
                disabled={sending}
              >
                Close
              </button>
              <button
                type="button"
                className="btn secondary"
                onClick={handlePreviewPdf}
                disabled={sending}
              >
                Preview PDF
              </button>
              <button
                type="button"
                className="btn primary"
                onClick={() => void handleSendInvoice()}
                disabled={
                  !canSend || !includedContracts || sending || sendCompleted
                }
              >
                {sendCompleted
                  ? "Sent"
                  : sending
                    ? "Sending..."
                    : sendButtonLabel}
              </button>
            </div>
          </div>
        </dialog>
      ) : null}
    </>
  );
}

function createSendAttemptKey(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }

  return `invoice-send-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}
