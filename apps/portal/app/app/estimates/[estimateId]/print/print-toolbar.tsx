"use client";

export default function PrintToolbar({ backHref }: { backHref: string }) {
  return (
    <div className="invoice-print-toolbar">
      <a className="btn secondary" href={backHref}>Back to estimate</a>
      <button className="btn primary" type="button" onClick={() => window.print()}>
        Print / Save PDF
      </button>
    </div>
  );
}
