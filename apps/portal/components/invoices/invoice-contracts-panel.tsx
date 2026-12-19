"use client";
import Link from "next/link";
import { buildWorkspaceHref } from "@/lib/workspace-tools";
import SendInvoiceModal from "./send-invoice-modal";
import { useEffect, useRef, useState } from "react";
import type {
  ContractTemplateItem,
  InvoiceContractItem,
} from "@/lib/invoice-contracts";
export default function InvoiceContractsPanel({
  invoiceId,
  orgId,
  canManage,
  mobile,
  invoiceVersion,
  delivery,
}: {
  invoiceId: string;
  orgId: string;
  canManage: boolean;
  mobile: boolean;
  invoiceVersion?: string;
  delivery?: Pick<
    React.ComponentProps<typeof SendInvoiceModal>,
    | "businessName"
    | "customerName"
    | "customerEmail"
    | "invoiceNumber"
    | "onlinePaymentsAvailable"
    | "previewHref"
    | "sendHref"
  >;
}) {
  const [refresh, setRefresh] = useState(0);
  const [contracts, setContracts] = useState<InvoiceContractItem[]>([]),
    [templates, setTemplates] = useState<ContractTemplateItem[]>([]),
    [selected, setSelected] = useState(""),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [links, setLinks] = useState<Record<string, string>>({});
  const lock = useRef(false);
  const endpoint = `/api/invoices/${encodeURIComponent(invoiceId)}/contracts`;
  const libraryHref = buildWorkspaceHref("/app/settings/contracts", { orgId, mobile });
  const staleUnsigned = contracts.some(
    (contract) => contract.stale && !contract.signedAt,
  );
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    const c = new AbortController();
    setLoading(true);
    setLoaded(false);
    setError("");
    Promise.all([
      fetch(endpoint, { signal: c.signal }),
      fetch(`/api/contract-templates?orgId=${encodeURIComponent(orgId)}`, {
        signal: c.signal,
      }),
    ])
      .then(async (rs) => {
        const ps = await Promise.all(rs.map((r) => r.json()));
        for (const [i, response] of rs.entries())
          if (!response.ok || !ps[i]?.ok)
            throw new Error(ps[i]?.error || "Couldn't load invoice contracts.");
        setContracts(ps[0].contracts);
        setTemplates(ps[1].templates);
        setLoaded(true);
      })
      .catch((e) => {
        if (!c.signal.aborted)
          setError(e instanceof Error ? e.message : "Couldn't load contracts.");
      })
      .finally(() => {
        if (!c.signal.aborted) setLoading(false);
      });
    return () => c.abort();
  }, [endpoint, orgId, invoiceVersion, refresh]);
  async function act(action: "attach" | "remove" | "link", id?: string) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const r = await fetch(
        action === "remove"
          ? `${endpoint}?contractId=${encodeURIComponent(id || "")}`
          : endpoint,
        {
          method: action === "remove" ? "DELETE" : "POST",
          headers: { "Content-Type": "application/json" },
          body:
            action === "remove"
              ? undefined
              : JSON.stringify(
                  action === "attach"
                    ? { templateId: selected }
                    : { action: "link", contractId: id },
                ),
        },
      );
      const p = await r.json().catch(() => null);
      if (!r.ok || !p?.ok)
        throw new Error(p?.error || "Couldn't update the contract.");
      if (action === "attach") {
        setContracts((v) => [...v, p.contract]);
        setSelected("");
        setNotice(
          "Contract attached. Its signing link will be included when you send this invoice.",
        );
      } else if (action === "remove") {
        setContracts((v) => v.filter((c) => c.id !== id));
        setNotice(
          "Unsigned contract removed. Its signing links are no longer available.",
        );
      } else if (id) {
        setLinks((v) => ({ ...v, [id]: p.url }));
        setNotice("Secure link ready. It expires in 30 days.");
      }
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Couldn't update the contract.",
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <section className="card invoice-contracts-panel" id="invoice-agreements">
      <div className="invoice-header-row">
        <div>
          <p className="contract-eyebrow">SEND &amp; SIGN</p>
          <h2>Contracts &amp; signatures</h2>
          <p className="muted">
            Attach an agreement, then email the invoice and signing links
            together.
          </p>
        </div>
        <div className="quick-links">
          <button
            type="button"
            className="btn secondary"
            disabled={loading || busy}
            onClick={() => setRefresh((v) => v + 1)}
          >
            Refresh status
          </button>
          <Link className="btn secondary" href={libraryHref}>
            {templates.length ? "Manage contracts" : "Create a contract"}
          </Link>
        </div>
      </div>
      {loading ? (
        <p role="status">Loading invoice contracts…</p>
      ) : (
        <>
          {canManage ? (
            <form
              className="contract-attach-form"
              onSubmit={(e) => {
                e.preventDefault();
                void act("attach");
              }}
            >
              <label>
                Attach a saved contract
                <select
                  value={selected}
                  onChange={(e) => setSelected(e.target.value)}
                  disabled={busy}
                  required
                >
                  <option value="">Choose a contract…</option>
                  {templates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.title}
                      {t.pdfName ? " · PDF" : ""}
                    </option>
                  ))}
                </select>
              </label>
              <button
                className="btn primary"
                type="submit"
                disabled={busy || !selected || contracts.length >= 5}
              >
                {busy ? "Working…" : "Attach to invoice"}
              </button>
            </form>
          ) : null}
          {contracts.length ? (
            <div className="contract-attachment-list">
              {contracts.map((c) => (
                <article className="contract-attachment" key={c.id}>
                  <div className="invoice-header-row">
                    <div>
                      <strong>{c.title}</strong>
                      <p className="muted">
                        {c.pdfName ? `PDF · ${c.pdfName}` : "Contract text"}
                      </p>
                    </div>
                    <span
                      className={`badge ${c.signedAt ? "status-paid" : "status-draft"}`}
                    >
                      {c.signedAt ? "Accepted & signed" : "Awaiting signature"}
                    </span>
                  </div>
                  {c.signedAt ? (
                    <p className="contract-signed-meta">
                      Signed by {c.signerName} ·{" "}
                      {new Date(c.signedAt).toLocaleString()}
                    </p>
                  ) : null}
                  {c.stale ? (
                    <p className="form-status" role="alert">
                      {c.signedAt
                        ? "This signed record refers to an earlier version of the invoice. Its original summary is preserved."
                        : "The invoice has changed. Remove this unsigned contract and attach a fresh copy before sending."}
                    </p>
                  ) : null}
                  <details>
                    <summary>Review attached wording</summary>
                    <p className="contract-document-text">
                      {c.body ||
                        "See the attached PDF in the secure signing view."}
                    </p>
                  </details>
                  <div className="quick-links">
                    {canManage ? (
                      <button
                        type="button"
                        className="btn secondary"
                        disabled={busy || (!c.signedAt && c.stale)}
                        onClick={() => void act("link", c.id)}
                      >
                        {c.signedAt
                          ? "Create record link"
                          : "Create signing link"}
                      </button>
                    ) : null}
                    {canManage && !c.signedAt ? (
                      <button
                        type="button"
                        className="btn secondary"
                        disabled={busy}
                        onClick={() => void act("remove", c.id)}
                      >
                        Remove
                      </button>
                    ) : null}
                    {links[c.id] ? (
                      <a
                        className="btn secondary"
                        href={links[c.id]}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {c.signedAt
                          ? "View signed record ↗"
                          : "Review & sign ↗"}
                      </a>
                    ) : null}
                  </div>
                  {links[c.id] ? (
                    <label className="contract-link-field">
                      Secure link
                      <input
                        value={links[c.id]}
                        readOnly
                        onFocus={(e) => e.currentTarget.select()}
                      />
                      <span className="muted">
                        Only share this link with the customer. It provides
                        access to this contract.
                      </span>
                    </label>
                  ) : null}
                </article>
              ))}
            </div>
          ) : (
            <div className="contract-empty">
              <span aria-hidden="true">✎</span>
              <div>
                <strong>No agreements attached</strong>
                <p className="muted">
                  Attach up to five contracts. Secure links go out with the
                  invoice email, and signed copies stay here.
                </p>
              </div>
            </div>
          )}
        </>
      )}
      {delivery ? (
        <div className="invoice-send-ready">
          <div>
            <strong>
              {contracts.length
                ? `Invoice PDF + ${contracts.length} ${contracts.length === 1 ? "agreement" : "agreements"}`
                : "Invoice PDF"}
            </strong>
            <p className="muted">
              {staleUnsigned
                ? "Replace the outdated unsigned agreement before sending."
                : "Review the recipient and included documents before sending."}
            </p>
          </div>
          <SendInvoiceModal
            {...delivery}
            buttonLabel={
              contracts.some((contract) => !contract.signedAt)
                ? "Review email & request signature"
                : "Review invoice email"
            }
            contracts={contracts}
            deliveryBlocked={!loaded || loading || busy || staleUnsigned}
          />
        </div>
      ) : null}
      {error ? (
        <p className="form-status" role="alert">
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
