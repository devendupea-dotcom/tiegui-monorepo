import type { JobStatus } from "@prisma/client";

export function getJobNextAction(input: {
  status: JobStatus;
  hasVisit: boolean;
  visitStarted: boolean;
  canWork: boolean;
  canScheduleVisit?: boolean;
  canAddPhotos: boolean;
  hasBeforePhoto: boolean;
  hasAfterPhoto: boolean;
  hasDraftInvoice: boolean;
  hasInvoice: boolean;
  canDraftInvoice: boolean;
}) {
  if (input.status === "COMPLETED") {
    if (input.canWork && input.hasDraftInvoice) return "send-invoice";
    if (input.hasInvoice) return "view-invoice";
    if (input.canDraftInvoice) return "draft-invoice";
    return input.canWork ? "open-invoices" : null;
  }
  if (
    !input.hasVisit &&
    input.canScheduleVisit &&
    ["DRAFT", "ESTIMATING", "SCHEDULED"].includes(input.status)
  )
    return "schedule-visit";
  if (
    !input.canWork ||
    !input.hasVisit ||
    input.status === "ON_HOLD" ||
    input.status === "CANCELLED"
  )
    return null;
  if (input.visitStarted) {
    if (input.canAddPhotos && !input.hasBeforePhoto) return "add-before-photo";
    if (input.canAddPhotos && !input.hasAfterPhoto) return "add-after-photo";
    return "finish-visit";
  }
  return "start-visit";
}

export type JobNextAction = NonNullable<ReturnType<typeof getJobNextAction>>;
