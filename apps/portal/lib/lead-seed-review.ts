export const leadSeedRestoreNote = "[TieGui staff decision] Keep this lead in the normal queue.";

const fixtureName = /^(?:zevv rwzuzggs|sklld ekfnlzf|viwjfr rhmiqdrg|obsbre uiysqi|bkohxb mgydv|xavsjm vrjxvf|jzvpkqxb yotfgetpq|vfzpztmi ncnbts|myiz zwbevuybs|wpgv xhkti|hdcmyw btdslz|mkrp rzdionxdm|fclclleu sgzuopv|kywnpxnx egwqyauzf)$/i;
const fixtureLabel = /^(?:test\s+only\s*[-–—:]\s*website\s+(?:intake|connection)\s+verification\b|test\s*[-–—:]\s*website\s+(?:intake|connection)\s+verification\b|qa\s+(?:sms consent|browser lead)\b|website lead vercel curl smoke\b)/i;

export function hasLeadSeedSignal(input: {
  contactName?: string | null;
  businessName?: string | null;
  businessType?: string | null;
  sourceDetail?: string | null;
  notes?: string | null;
}) {
  if ([input.contactName, input.businessName].some((value) => fixtureName.test(value?.trim() || ""))) return true;
  return [input.contactName, input.businessName, input.businessType, input.sourceDetail, ...(input.notes || "").split("\n").filter((line) => /^(?:Reason|Name):/i.test(line))]
    .some((value) => fixtureLabel.test((value || "").trim().replace(/^(?:Reason|Name):\s*/i, "")));
}

export function isLeadSeedReviewCandidate(input: Parameters<typeof hasLeadSeedSignal>[0] & {
  status: string;
  invoiceStatus: string;
  hasBooking: boolean;
  hasInvoice: boolean;
  hasEstimate: boolean;
  hasJob: boolean;
  restored: boolean;
}) {
  return !input.restored && input.status !== "BOOKED" && input.invoiceStatus !== "SENT" &&
    !input.hasBooking && !input.hasInvoice && !input.hasEstimate && !input.hasJob &&
    hasLeadSeedSignal(input);
}
