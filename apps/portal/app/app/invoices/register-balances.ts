import { Prisma, type BillingInvoiceStatus } from "@prisma/client";

// Presentation only. Collections reports retain their existing definition of outstanding.
export function registerBalances(
  rows: ReadonlyArray<{ status: BillingInvoiceStatus; balanceDue: Prisma.Decimal }>,
) {
  let toCollect = new Prisma.Decimal(0);
  let unsent = new Prisma.Decimal(0);
  for (const { status, balanceDue } of rows) {
    if (balanceDue.lte(0)) continue;
    if (status === "DRAFT") unsent = unsent.plus(balanceDue);
    else if (status === "SENT" || status === "PARTIAL" || status === "OVERDUE") {
      toCollect = toCollect.plus(balanceDue);
    }
  }
  return { toCollect, unsent };
}
