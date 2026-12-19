function escapeCsvValue(value: unknown): string {
  if (value === null || value === undefined) {
    return "";
  }

  // Spreadsheet programs may evaluate even quoted cells as formulas.
  const text = String(value);
  const raw = typeof value === "string" && (/^[\s\uFEFF]*[=+@-]/u.test(text) || /^[\t\r\n]/.test(text))
    ? `'${text}`
    : text;
  if (raw.includes('"') || raw.includes(",") || raw.includes("\n") || raw.includes("\r")) {
    return `"${raw.replace(/"/g, '""')}"`;
  }
  return raw;
}

export function toCsvRows<T extends Record<string, unknown>>(rows: T[], columns: string[]): string {
  const header = columns.map(escapeCsvValue).join(",");
  const lines = rows.map((row) => columns.map((column) => escapeCsvValue(row[column])).join(","));
  return [header, ...lines].join("\n");
}
