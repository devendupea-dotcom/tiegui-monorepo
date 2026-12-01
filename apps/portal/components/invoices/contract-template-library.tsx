"use client";
import { useEffect, useRef, useState } from "react";
import {
  CONTRACT_BODY_LIMIT,
  CONTRACT_PDF_LIMIT,
  CONTRACT_TITLE_LIMIT,
  type ContractTemplateItem,
} from "@/lib/invoice-contracts";
type Props = {
  orgId: string;
  canManage: boolean;
  onCreated?: (template: ContractTemplateItem) => void;
};
export default function ContractTemplateLibrary({
  orgId,
  canManage,
  onCreated,
}: Props) {
  const [templates, setTemplates] = useState<ContractTemplateItem[]>([]),
    [loading, setLoading] = useState(true),
    [title, setTitle] = useState(""),
    [body, setBody] = useState(""),
    [file, setFile] = useState<File | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const lock = useRef(false),
    fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const c = new AbortController();
    setLoading(true);
    fetch(`/api/contract-templates?orgId=${encodeURIComponent(orgId)}`, {
      signal: c.signal,
    })
      .then(async (r) => {
        const p = await r.json();
        if (!r.ok || !p.ok)
          throw new Error(p.error || "Couldn't load contracts.");
        setTemplates(p.templates);
      })
      .catch((e) => {
        if (!c.signal.aborted)
          setError(e instanceof Error ? e.message : "Couldn't load contracts.");
      })
      .finally(() => {
        if (!c.signal.aborted) setLoading(false);
      });
    return () => c.abort();
  }, [orgId]);
  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current || !canManage) return;
    lock.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const data = new FormData();
      data.set("orgId", orgId);
      data.set("title", title);
      data.set("body", body);
      if (file) data.set("pdf", file);
      const r = await fetch("/api/contract-templates", {
        method: "POST",
        body: data,
      });
      const p = await r.json().catch(() => null);
      if (!r.ok || !p?.ok)
        throw new Error(p?.error || "Couldn't save the contract.");
      setTemplates((v) => [p.template, ...v]);
      setTitle("");
      setBody("");
      setFile(null);
      if (fileRef.current) fileRef.current.value = "";
      setNotice("Contract saved. It is ready to attach to an invoice.");
      onCreated?.(p.template);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save the contract.");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function archive(id: string) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      const r = await fetch(
        `/api/contract-templates?orgId=${encodeURIComponent(orgId)}&id=${encodeURIComponent(id)}`,
        { method: "DELETE" },
      );
      const p = await r.json();
      if (!r.ok || !p.ok)
        throw new Error(p.error || "Couldn't archive contract.");
      setTemplates((v) => v.filter((t) => t.id !== id));
      setNotice("Template archived. Attached and signed copies are preserved.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't archive contract.");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <div className="contract-library">
      {canManage ? (
        <form className="auth-form contract-composer" onSubmit={save}>
          <div>
            <p className="contract-eyebrow">YOUR WORDS. YOUR AGREEMENT.</p>
            <h2>Create a contract</h2>
            <p className="muted">
              Paste your contract, upload a PDF, or use both. Save it once and
              reuse it with your invoices.
            </p>
          </div>
          <label>
            Contract title
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={CONTRACT_TITLE_LIMIT}
              placeholder="Project agreement"
              required
              disabled={busy}
            />
          </label>
          <label>
            Contract wording{file ? " or additional terms (optional)" : ""}
            <textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              maxLength={CONTRACT_BODY_LIMIT}
              rows={10}
              placeholder="Enter the contract wording you want your customer to review and accept…"
              required={!file}
              disabled={busy}
            />
          </label>
          <label className="contract-file-field">
            Upload an existing PDF
            <input
              ref={fileRef}
              type="file"
              accept="application/pdf,.pdf"
              disabled={busy}
              onChange={(e) => {
                const f = e.currentTarget.files?.[0] || null;
                setError("");
                if (
                  f &&
                  (f.size > CONTRACT_PDF_LIMIT ||
                    f.size === 0 ||
                    f.type !== "application/pdf")
                ) {
                  setError("Choose a PDF of up to 3MB.");
                  e.currentTarget.value = "";
                  setFile(null);
                  return;
                }
                setFile(f);
              }}
            />
            <span className="muted">
              PDF · Up to 3MB · Stored privately with the contract.
            </span>
          </label>
          {file ? (
            <div className="contract-selected-file">
              <span>{file.name}</span>
              <button
                className="btn secondary"
                type="button"
                disabled={busy}
                onClick={() => {
                  setFile(null);
                  if (fileRef.current) fileRef.current.value = "";
                }}
              >
                Remove PDF
              </button>
            </div>
          ) : null}
          <div className="contract-signature-hint">
            <span aria-hidden="true">✎</span>
            <div>
              <strong>“Sign here to accept” is included</strong>
              <p className="muted">
                Customers enter their name and email, confirm agreement, and
                sign from a secure link.
              </p>
            </div>
          </div>
          <button className="btn primary" type="submit" disabled={busy}>
            {busy ? "Saving contract…" : "Save contract template"}
          </button>
        </form>
      ) : null}
      <section className="contract-library-list">
        <div>
          <p className="contract-eyebrow">READY TO SEND</p>
          <h2>Your contract library</h2>
          <p className="muted">
            Attached copies stay unchanged when a template is archived.
          </p>
        </div>
        {loading ? (
          <p role="status">Loading contracts…</p>
        ) : templates.length ? (
          templates.map((t) => (
            <article className="contract-template-row" key={t.id}>
              <div>
                <strong>{t.title}</strong>
                <p className="muted">
                  {t.pdfName ? `PDF · ${t.pdfName}` : "Contract text"}
                </p>
                <details>
                  <summary>Review wording</summary>
                  <p className="contract-document-text">
                    {t.body ||
                      "The agreement is contained in the attached PDF."}
                  </p>
                </details>
                {t.pdfName ? (
                  <a
                    className="table-link"
                    target="_blank"
                    rel="noreferrer"
                    href={`/api/contract-templates/${t.id}/pdf`}
                  >
                    Open uploaded PDF ↗
                  </a>
                ) : null}
              </div>
              {canManage ? (
                <button
                  type="button"
                  className="btn secondary"
                  disabled={busy}
                  onClick={() => void archive(t.id)}
                >
                  Archive
                </button>
              ) : null}
            </article>
          ))
        ) : (
          <div className="portal-empty-state">
            <strong>Your next agreement starts here.</strong>
            <p className="muted">
              Save a contract above, then attach it from an invoice.
            </p>
          </div>
        )}
      </section>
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
    </div>
  );
}
