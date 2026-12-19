import type { Prisma } from "@prisma/client";
import {
  deriveInvoiceCollectionsAgingBucket,
  deriveInvoiceCollectionsQueueState,
  isInvoiceCollectionsAgingFilter,
  isInvoiceCollectionsQueueFilter,
  type InvoiceCollectionsCadenceSettings,
} from "./invoice-collections";

export const INVOICE_REGISTER_PAGE_SIZE = 40;
export const INVOICE_REGISTER_SEARCH_LIMIT = 100;
export const INVOICE_REGISTER_ORDER = [
  { dueDate: "asc" },
  { updatedAt: "desc" },
  { id: "asc" },
] satisfies Prisma.InvoiceOrderByWithRelationInput[];

export function normalizeInvoiceRegisterSearch(value: string) {
  return value
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, INVOICE_REGISTER_SEARCH_LIMIT);
}

export function buildInvoiceRegisterWhere(
  base: Prisma.InvoiceWhereInput,
  query: string,
): Prisma.InvoiceWhereInput {
  const normalized = normalizeInvoiceRegisterSearch(query);
  if (!normalized) return base;
  const match = { contains: normalized, mode: "insensitive" as const };
  return {
    AND: [
      base,
      {
        OR: [
          { invoiceNumber: match },
          { customer: { is: { OR: [{ name: match }, { email: match }] } } },
          { sourceJob: { is: { customerName: match } } },
          {
            legacyLead: {
              is: { OR: [{ contactName: match }, { businessName: match }] },
            },
          },
        ],
      },
    ],
  };
}

export function getInvoiceRegisterPage(requested: string, count: number) {
  const parsed = /^\d{1,9}$/.test(requested) ? Number(requested) : 1;
  const pageCount = Math.max(1, Math.ceil(count / INVOICE_REGISTER_PAGE_SIZE));
  const page = Math.max(1, Math.min(parsed, pageCount));
  const offset = (page - 1) * INVOICE_REGISTER_PAGE_SIZE;
  return {
    page,
    pageCount,
    offset,
    count,
    first: count ? offset + 1 : 0,
    last: Math.min(count, offset + INVOICE_REGISTER_PAGE_SIZE),
  };
}

type CollectionFilterRow = Omit<
  Parameters<typeof deriveInvoiceCollectionsQueueState>[0],
  "settings" | "now"
>;
export function matchesInvoiceRegisterCollectionFilters(
  row: CollectionFilterRow,
  input: {
    queue: string;
    aging: string;
    settings: InvoiceCollectionsCadenceSettings;
    now: Date;
  },
) {
  if (isInvoiceCollectionsQueueFilter(input.queue)) {
    const expected = { due: "due_now", upcoming: "upcoming", maxed: "maxed" }[
      input.queue
    ];
    if (
      deriveInvoiceCollectionsQueueState({
        ...row,
        settings: input.settings,
        now: input.now,
      }).stage !== expected
    )
      return false;
  }
  if (isInvoiceCollectionsAgingFilter(input.aging)) {
    const expected = {
      current: "current",
      "1_30": "days_1_30",
      "31_60": "days_31_60",
      "61_plus": "days_61_plus",
    }[input.aging];
    if (
      deriveInvoiceCollectionsAgingBucket({ ...row, now: input.now }) !==
      expected
    )
      return false;
  }
  return true;
}
