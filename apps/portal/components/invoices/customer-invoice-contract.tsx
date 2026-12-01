"use client";
import { useEffect, useRef, useState } from "react";
import {
  CONTRACT_CONSENT,
  type InvoiceContractItem,
} from "@/lib/invoice-contracts";
import { formatDateForDisplay } from "@/lib/calendar/dates";
const money = (value: string) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(
    Number(value),
  );
export default function CustomerInvoiceContract({ token }: { token: string }) {
  const [contract, setContract] = useState<InvoiceContractItem | null>(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [name, setName] = useState(""),
    [email, setEmail] = useState(""),
    [consent, setConsent] = useState(false),
    [reviewedPdf, setReviewedPdf] = useState(false),
    [signing, setSigning] = useState(false);
  const lock = useRef(false);
  const acceptedHeading = useRef<HTMLHeadingElement>(null);
  const focusAccepted = useRef(false);
  const endpoint = `/api/invoice-contract/${encodeURIComponent(token)}`;
  useEffect(() => {
    const c = new AbortController();
    setLoading(true);
    fetch(endpoint, { signal: c.signal, cache: "no-store" })
      .then(async (r) => {
        const p = await r.json();
        if (!r.ok || !p.ok)
          throw new Error(p.error || "Couldn't load this contract.");
        setContract(p.contract);
      })
      .catch((e) => {
        if (!c.signal.aborted)
          setError(
            e instanceof Error ? e.message : "Couldn't load this contract.",
          );
      })
      .finally(() => {
        if (!c.signal.aborted) setLoading(false);
      });
    return () => c.abort();
  }, [endpoint]);
  useEffect(() => {
    if (contract?.signedAt && focusAccepted.current) {
      acceptedHeading.current?.focus();
      focusAccepted.current = false;
    }
  }, [contract?.signedAt]);
  async function sign(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current || !contract || contract.signedAt || contract.stale)
      return;
    lock.current = true;
    setSigning(true);
    setError("");
    try {
      const r = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          email,
          consent,
          reviewedPdf,
          contentHash: contract.contentHash,
        }),
      });
      const p = await r.json().catch(() => null);
      if (!r.ok || !p?.ok)
        throw new Error(
          p?.error ||
            "Signature confirmation wasn't received. Refresh to check the record before trying again.",
        );
      focusAccepted.current = true;
      setContract(p.contract);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Couldn't confirm your signature.",
      );
    } finally {
      lock.current = false;
      setSigning(false);
    }
  }
  if (loading)
    return (
      <main className="estimate-share-page contract-customer-page">
        <section className="card estimate-share-card">
          <p role="status">Preparing your agreement…</p>
        </section>
      </main>
    );
  if (!contract)
    return (
      <main className="estimate-share-page contract-customer-page">
        <section className="card estimate-share-card">
          <h1>Contract unavailable</h1>
          <p className="muted" role="alert">
            {error || "Ask the business for a new signing link."}
          </p>
          <button
            type="button"
            className="btn secondary"
            onClick={() => window.location.reload()}
          >
            Try again
          </button>
        </section>
      </main>
    );
  const invoice = contract.invoiceSnapshot;
  return (
    <main className="estimate-share-page contract-customer-page">
      <section className="card estimate-share-card contract-review-card">
        <header className="contract-review-header">
          <div>
            <p className="contract-eyebrow">{invoice.businessName}</p>
            <h1>{contract.title}</h1>
            <p className="muted">
              Prepared for {invoice.customerName} · Invoice{" "}
              {invoice.invoiceNumber}
            </p>
          </div>
          <span
            className={`badge ${contract.signedAt ? "status-paid" : contract.stale ? "status-overdue" : "status-draft"}`}
          >
            {contract.signedAt
              ? "Accepted & signed"
              : contract.stale
                ? "Update needed"
                : "Ready for your review"}
          </span>
        </header>
        <section className="contract-invoice-summary">
          <div>
            <span className="muted">Invoice total</span>
            <strong>{money(invoice.total)}</strong>
          </div>
          <div>
            <span className="muted">Issued</span>
            <strong>{formatDateForDisplay(invoice.issueDate)}</strong>
          </div>
          <div>
            <span className="muted">Due</span>
            <strong>{formatDateForDisplay(invoice.dueDate)}</strong>
          </div>
        </section>
        {!contract.signedAt && !contract.stale ? (
          <nav className="contract-review-nav" aria-label="Agreement sections">
            <a href="#contract-document">Review agreement</a>
            <a className="contract-go-sign" href="#sign-agreement">
              Sign to accept ↓
            </a>
          </nav>
        ) : null}
        <details className="workspace-report">
          <summary>
            <span>
              <strong>Review invoice items</strong>
              <span className="muted">
                The invoice summary included with this agreement.
              </span>
            </span>
          </summary>
          <div className="workspace-report-content contract-invoice-lines">
            {invoice.lines.map((l, i) => (
              <div key={i}>
                <span>
                  {l.description}
                  <small>
                    {l.quantity} × {money(l.unitPrice)}
                  </small>
                </span>
                <strong>{money(l.total)}</strong>
              </div>
            ))}
            <div>
              <span>Subtotal</span>
              <strong>{money(invoice.subtotal)}</strong>
            </div>
            <div>
              <span>Tax</span>
              <strong>{money(invoice.tax)}</strong>
            </div>
            <div>
              <strong>Total</strong>
              <strong>{money(invoice.total)}</strong>
            </div>
          </div>
        </details>
        {contract.pdfName ? (
          <section className="contract-pdf-review" id="contract-document">
            <div>
              <p className="contract-eyebrow">YOUR CONTRACT DOCUMENT</p>
              <h2>{contract.pdfName}</h2>
              <p className="muted">
                Open and read the full PDF before accepting. This exact file is
                preserved with your signature.
              </p>
            </div>
            <div className="quick-links">
              <a
                className="btn primary"
                href={`${endpoint}/pdf`}
                target="_blank"
                rel="noreferrer"
              >
                Open contract PDF ↗
              </a>
              <a
                className="btn secondary"
                href={`${endpoint}/pdf?download=1`}
                download
              >
                Download original PDF
              </a>
            </div>
          </section>
        ) : null}
        {contract.body ? (
          <section
            className="contract-wording"
            id={contract.pdfName ? undefined : "contract-document"}
          >
            <p className="contract-eyebrow">
              {contract.pdfName ? "ADDITIONAL TERMS" : "THE AGREEMENT"}
            </p>
            <div className="contract-document-text">{contract.body}</div>
          </section>
        ) : null}
        {contract.signedAt ? (
          <section className="contract-signature-record" role="status">
            <p className="contract-eyebrow">ACCEPTED & SIGNED</p>
            <h2 ref={acceptedHeading} tabIndex={-1}>
              Agreement accepted.
            </h2>
            <p className="contract-signature-name">{contract.signerName}</p>
            <p>{contract.signerEmail}</p>
            <p className="muted">
              Signed {new Date(contract.signedAt).toLocaleString()}
            </p>
            <p className="muted">{contract.consentText}</p>
            <dl className="contract-proof">
              <dt>Document fingerprint</dt>
              <dd>{contract.contentHash}</dd>
              {contract.pdfHash ? (
                <>
                  <dt>Original PDF SHA-256</dt>
                  <dd>{contract.pdfHash}</dd>
                </>
              ) : null}
              <dt>Signature record</dt>
              <dd>{contract.signatureHash}</dd>
            </dl>
            <button
              type="button"
              className="btn secondary contract-print-button"
              onClick={() => window.print()}
            >
              Print / save signature record
            </button>
          </section>
        ) : contract.stale ? (
          <section className="contract-signature-record">
            <h2>An updated agreement is needed</h2>
            <p className="muted">
              The invoice changed after this contract was prepared. Ask the
              business to send a fresh contract before signing.
            </p>
          </section>
        ) : (
          <section className="contract-accept-section" id="sign-agreement">
            <h2 tabIndex={-1}>Sign here to accept.</h2>
            <p className="muted">
              Confirm your details and acceptance below. A copy of this
              agreement and your signature record will stay with the invoice.
            </p>
            <form className="auth-form" onSubmit={sign}>
              <div className="grid two-col">
                <label>
                  Your full name
                  <input
                    name="signerName"
                    autoComplete="name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    minLength={2}
                    maxLength={160}
                    placeholder="Type your full name"
                    required
                    disabled={signing}
                  />
                </label>
                <label>
                  Your email
                  <input
                    type="email"
                    name="signerEmail"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    maxLength={240}
                    placeholder="you@example.com"
                    required
                    disabled={signing}
                  />
                </label>
              </div>
              <div className="contract-signature-line">
                <span className="contract-signature-name">
                  {name.trim() || "Your signature"}
                </span>
                <span className="muted">
                  Electronic signature · Your typed name
                </span>
              </div>
              {contract.pdfName ? (
                <label className="contract-consent">
                  <input
                    type="checkbox"
                    checked={reviewedPdf}
                    onChange={(e) => setReviewedPdf(e.target.checked)}
                    required
                    disabled={signing}
                  />
                  <span>
                    I have opened and reviewed the attached PDF contract.
                  </span>
                </label>
              ) : null}
              <label className="contract-consent">
                <input
                  type="checkbox"
                  checked={consent}
                  onChange={(e) => setConsent(e.target.checked)}
                  required
                  disabled={signing}
                />
                <span>{CONTRACT_CONSENT}</span>
              </label>
              {error ? (
                <p className="form-status" role="alert">
                  {error}
                </p>
              ) : null}
              <button
                type="submit"
                className="btn primary contract-accept-button"
                disabled={
                  signing ||
                  !consent ||
                  Boolean(contract.pdfName && !reviewedPdf)
                }
              >
                {signing
                  ? "Recording your signature…"
                  : "Accept & sign contract"}
              </button>
              <p className="muted contract-signing-note">
                Your signature accepts the agreement. Payment is handled
                separately.
              </p>
            </form>
          </section>
        )}
        {error && (contract.signedAt || contract.stale) ? (
          <p className="form-status" role="alert">
            {error}
          </p>
        ) : null}
        <footer className="contract-review-footer">
          {invoice.businessName} · Invoice {invoice.invoiceNumber}
          <span>
            This record preserves the contract and invoice summary presented for
            acceptance.
          </span>
        </footer>
      </section>
    </main>
  );
}
