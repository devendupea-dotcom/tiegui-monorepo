export const CONTRACT_TITLE_LIMIT = 120;
export const CONTRACT_BODY_LIMIT = 60_000;
export const CONTRACTS_PER_INVOICE_LIMIT = 5;
export const CONTRACT_CONSENT =
  "I have reviewed this contract and the invoice summary above. I agree to these terms and consent to signing electronically. My typed name is my electronic signature.";

export type ContractTemplateItem = {
  id: string;
  title: string;
  body: string;
  pdfName: string | null;
};
export type InvoiceContractSnapshot = {
  invoiceNumber: string;
  businessName: string;
  customerName: string;
  issueDate: string;
  dueDate: string;
  subtotal: string;
  tax: string;
  total: string;
  lines: {
    description: string;
    quantity: string;
    unitPrice: string;
    total: string;
  }[];
};
export type InvoiceContractItem = {
  id: string;
  title: string;
  body: string;
  createdAt: string;
  signedAt: string | null;
  signerName: string | null;
  signerEmail: string | null;
  signatureHash: string | null;
  contentHash: string;
  consentText: string | null;
  invoiceSnapshot: InvoiceContractSnapshot;
  stale: boolean;
  pdfName: string | null;
  pdfHash: string | null;
};
export function normalizeContractText(input: {
  title?: unknown;
  body?: unknown;
  hasPdf?: boolean;
}) {
  const title = typeof input.title === "string" ? input.title.trim() : "";
  const body =
    typeof input.body === "string"
      ? input.body.replace(/\r\n?/g, "\n").trim()
      : "";
  if (!title || title.length > CONTRACT_TITLE_LIMIT)
    throw new Error(
      `Give the contract a title of up to ${CONTRACT_TITLE_LIMIT} characters.`,
    );
  if ((!body && !input.hasPdf) || body.length > CONTRACT_BODY_LIMIT)
    throw new Error(
      `Enter your contract wording or upload a PDF (text limit: ${CONTRACT_BODY_LIMIT.toLocaleString("en-US")} characters).`,
    );
  return { title, body };
}
export const CONTRACT_PDF_LIMIT = 3 * 1024 * 1024;
export function validateContractPdf(
  file: { size: number; type: string },
  bytes: Uint8Array,
) {
  if (!file.size || file.size > CONTRACT_PDF_LIMIT)
    throw new Error("Choose a PDF of up to 3MB.");
  if (
    file.type !== "application/pdf" ||
    new TextDecoder().decode(bytes.slice(0, 5)) !== "%PDF-" ||
    !new TextDecoder().decode(bytes.slice(-1024)).includes("%%EOF")
  )
    throw new Error(
      "This file isn't a readable PDF. Export it as a PDF and try again.",
    );
}
export function canonicalContractJson(value: unknown): string {
  return JSON.stringify(value, (_key, item) =>
    item && typeof item === "object" && !Array.isArray(item)
      ? Object.fromEntries(
          Object.entries(item).sort(([a], [b]) => a.localeCompare(b)),
        )
      : item,
  );
}
export function normalizeContractSigner(input: {
  name?: unknown;
  email?: unknown;
  consent?: unknown;
}) {
  const name = typeof input.name === "string" ? input.name.trim() : "";
  const email =
    typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
  if (name.length < 2 || name.length > 160)
    throw new Error("Enter your full name (2–160 characters).");
  if (email.length > 240 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    throw new Error("Enter your email address.");
  if (input.consent !== true)
    throw new Error(
      "Confirm your agreement and consent to electronic signing.",
    );
  return { name, email };
}
