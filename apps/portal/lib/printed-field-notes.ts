import {
  normalizeParsedFieldNotes,
  parseQuoteAmountToCents,
} from "./field-notes";

// Extract explicit labels only. Leave missing data blank and keep the original
// transcription available for checking unlabelled or ambiguous lines.
export function parsePrintedNotes(text: string) {
  const lines = text
    .slice(0, 8000)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const values = (label: RegExp) =>
    lines.flatMap((line) => {
      const match = /^([^:]{1,32})\s*:\s*(.+)$/.exec(line);
      return match && label.test(match[1]!.trim()) ? [match[2]!.trim()] : [];
    });
  const first = (label: RegExp) => values(label)[0] || "";
  const dimensions = values(
    /^(?:qty|quantity|size|area|length|measurements?)$/i,
  );
  const measurements = dimensions.map((line) => {
    const match = /^(\d+(?:\.\d+)?)\s*([a-z²\s.]+)$/i.exec(line);
    return match
      ? { value: match[1], unit: match[2]?.trim() }
      : { value: line };
  });
  const prices = values(/^(?:unit price|rate|price per unit)$/i);
  const quotes = values(
    /^(?:quote|quoted amount|estimate|subtotal|total|amount)$/i,
  );
  const data = normalizeParsedFieldNotes({
    customer_name: first(/^(?:customer|customer name|client|name|owner)$/i),
    project_type: first(/^(?:job|project|project type|service|work)$/i),
    site_address: first(/^(?:site|site address|address|location)$/i),
    measurements,
    materials: values(/^materials?$/i).map((name) => ({ name })),
    scope_of_work: lines.join("\n"),
    labor_notes: values(/^labou?r(?: notes)?$/i).join("\n"),
    quote_amount: quotes.length === 1 && !prices.length ? quotes[0] : "",
    timeline: first(/^(?:timeline|date|schedule)$/i),
    follow_up: values(/^(?:follow[ -]?up|next step)$/i).join("\n"),
  });
  const single =
    measurements.length === 1 && !quotes.length ? measurements[0] : undefined;
  const rate =
    single && prices.length === 1 ? parseQuoteAmountToCents(prices[0]!) : null;
  return {
    data,
    quantity: single?.unit ? single.value : "",
    unit: single?.unit || "",
    rate,
  };
}

export function lineTotalCents(quantity: string, price: string) {
  const cents = parseQuoteAmountToCents(price);
  if (!/^\d{1,6}(?:\.\d{1,2})?$/.test(quantity.trim()) || !cents) return null;
  const total = Math.round(Number(quantity) * 100) * cents;
  if (
    !Number.isSafeInteger(total) ||
    total < 50 ||
    total >= 100_000_000_000_000
  )
    return null;
  return Math.round(total / 100);
}
