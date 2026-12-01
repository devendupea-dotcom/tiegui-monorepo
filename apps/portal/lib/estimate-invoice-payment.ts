export type EstimateInvoicePaymentState = "paid" | "partial" | "unpaid" | "no-balance";

export type EstimateInvoicePayment = {
  id: string;
  invoiceNumber: string;
  balanceDue: number;
  state: EstimateInvoicePaymentState;
};

// Approval and invoice delivery are separate from actual money received.
export function estimateInvoicePaymentState(input: {
  total: number;
  amountPaid: number;
  balanceDue: number;
}): EstimateInvoicePaymentState {
  if (input.balanceDue > 0) return input.amountPaid > 0 ? "partial" : "unpaid";
  if (input.total <= 0) return "no-balance";
  if (input.amountPaid >= input.total) return "paid";
  return input.amountPaid > 0 ? "partial" : "unpaid";
}
