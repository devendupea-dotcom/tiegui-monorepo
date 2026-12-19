import type { LeadStatus, Prisma } from "@prisma/client";
import { activeBookingEventStatuses, bookingEventTypes } from "@/lib/booking-read-model";

export const HQ_INBOX_PAGE_SIZE = 50;
export const HQ_INBOX_FILTER_KEYS = ["q", "status", "assignedToUserId", "orgId", "priority", "due", "contacted", "sort"] as const;
type InboxFilters = Partial<Record<(typeof HQ_INBOX_FILTER_KEYS)[number], string>>;

const activeBooking = {
  type: { in: bookingEventTypes },
  status: { in: activeBookingEventStatuses },
} satisfies Prisma.EventWhereInput;

export const withoutActiveBooking = { events: { none: activeBooking } } satisfies Prisma.LeadWhereInput;

export function inboxStatusWhere(status: LeadStatus): Prisma.LeadWhereInput {
  if (status === "DNC") return { status };
  if (status === "BOOKED") {
    return { OR: [{ status }, { status: { not: "DNC" }, events: { some: activeBooking } }] };
  }
  return { status, ...withoutActiveBooking };
}

export function inboxSearchWhere(search: string): Prisma.LeadWhereInput {
  const literal = search.replace(/[\\%_]/g, "\\$&");
  const digits = /^\+?[\d\s().-]+$/.test(search) ? search.replace(/\D/g, "") : "";
  return {
    OR: [
      { contactName: { contains: literal, mode: "insensitive" } },
      { businessName: { contains: literal, mode: "insensitive" } },
      { customer: { email: { contains: literal, mode: "insensitive" } } },
      ...(digits.length >= 3 ? [{ phoneE164: { contains: digits } }] : []),
    ],
  };
}

export function inboxRequestedPage(value: string): number {
  if (!/^\d{1,9}$/.test(value)) return 1;
  return Math.max(1, Number(value));
}

export function inboxPageWindow(total: number, requested: number) {
  const pages = Math.max(1, Math.ceil(total / HQ_INBOX_PAGE_SIZE));
  const page = Math.min(pages, requested);
  const skip = (page - 1) * HQ_INBOX_PAGE_SIZE;
  return { pages, page, skip, start: total ? skip + 1 : 0, end: Math.min(total, skip + HQ_INBOX_PAGE_SIZE) };
}

export function hqInboxHref(filters: InboxFilters, page = 1): string {
  const params = new URLSearchParams();
  for (const key of HQ_INBOX_FILTER_KEYS) {
    const value = filters[key];
    if (value) params.set(key, value);
  }
  if (page > 1) params.set("page", String(page));
  const query = params.toString();
  return query ? `/hq/inbox?${query}` : "/hq/inbox";
}

export function safeInboxReturn(value: unknown): string {
  if (typeof value !== "string" || !/^\/hq\/inbox(?:\?|$)/.test(value) || value.length > 1_200) return "/hq/inbox";
  const query = new URLSearchParams(value.slice("/hq/inbox".length));
  const filters = Object.fromEntries(HQ_INBOX_FILTER_KEYS.map(key => [key, (query.get(key) ?? "").slice(0, 100)]));
  return hqInboxHref(filters, inboxRequestedPage(query.get("page") ?? ""));
}

export function hqLeadDetailHref(leadId: string, inboxReturn: string, params: Record<string, string> = {}): string {
  const query = new URLSearchParams(params);
  if (inboxReturn !== "/hq/inbox") query.set("back", inboxReturn);
  const suffix = query.toString();
  return `/hq/leads/${encodeURIComponent(leadId)}${suffix ? `?${suffix}` : ""}`;
}
