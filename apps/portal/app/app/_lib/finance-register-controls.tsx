"use client";

import type { FinanceRegisterPage } from "@/lib/finance-register-page";

export default function FinanceRegisterControls({
  page,
  label,
  locale,
  loading,
  onPage,
}: {
  page: FinanceRegisterPage | null;
  label: string;
  locale: string;
  loading: boolean;
  onPage: (value: number) => void;
}) {
  if (!page?.total) return null;
  const es = locale.startsWith("es");
  const number = new Intl.NumberFormat(locale);
  const prev = !loading && page.page > 1;
  const next = !loading && page.page < page.pageCount;
  const range = `${number.format(page.first)}–${number.format(page.last)} ${es ? "de" : "of"} ${number.format(page.total)}`;
  return (
    <div className="portal-empty-actions">
      <span role="status" className="muted">
        {es ? "Mostrando" : "Showing"} {range}
      </span>
      {page.pageCount > 1 ? (
        <nav className="portal-empty-actions" aria-label={label}>
          <button
            type="button"
            className="btn secondary"
            aria-disabled={!prev}
            onClick={() => {
              if (prev) onPage(page.page - 1);
            }}
          >
            {es ? "Anterior" : "Previous"}
          </button>
          <button
            type="button"
            className="btn secondary"
            aria-disabled={!next}
            onClick={() => {
              if (next) onPage(page.page + 1);
            }}
          >
            {es ? "Siguiente" : "Next"}
          </button>
        </nav>
      ) : null}
    </div>
  );
}
