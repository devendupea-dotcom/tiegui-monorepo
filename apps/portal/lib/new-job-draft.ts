import {
  JOB_ADDRESS_MAX,
  JOB_CUSTOMER_NAME_MAX,
  JOB_NOTES_MAX,
  JOB_PROJECT_TYPE_MAX,
} from "./job-records";

const required = {
  customerName: { label: "Customer name", max: JOB_CUSTOMER_NAME_MAX },
  address: { label: "Project location", max: JOB_ADDRESS_MAX },
  projectType: { label: "Project type", max: JOB_PROJECT_TYPE_MAX },
} as const;

type RequiredField = keyof typeof required;

export function buildNewJobDraft(orgId: string, fields: FormData) {
  const values = {} as Record<RequiredField, string>;
  for (const field of Object.keys(required) as RequiredField[]) {
    const raw = fields.get(field);
    const value = typeof raw === "string" ? raw.trim() : "";
    const { label, max } = required[field];
    if (!value) return { ok: false, field, error: `Enter a ${label.toLowerCase()}.` } as const;
    if (value.length > max) {
      return { ok: false, field, error: `${label} must be ${max} characters or less.` } as const;
    }
    values[field] = value;
  }
  const rawNotes = fields.get("notes");
  const notes = typeof rawNotes === "string" ? rawNotes.trim() : "";
  if (notes.length > JOB_NOTES_MAX) {
    return { ok: false, field: "notes", error: `Notes must be ${JOB_NOTES_MAX} characters or less.` } as const;
  }
  return { ok: true, draft: { ...values, orgId, notes, status: "DRAFT" } } as const;
}
