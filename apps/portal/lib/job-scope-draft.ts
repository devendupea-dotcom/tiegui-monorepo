export const jobScopePhotoLimit = 3;
export const jobScopeNoteLimit = 4000;
export const jobScopeTextLimit = 4000;
export const jobScopeMeasurementLimit = 10;
export const jobScopeMeasurementLength = 240;
export const jobScopeNextStepLimit = 320;

export type JobScopeDraft = {
  scope: string;
  missingMeasurements: string[];
  nextStep: string;
};

export type SavedJobScopeDraft = JobScopeDraft & { id: string };

export const jobScopeSchema = {
  type: "object",
  properties: {
    scope: { type: "string" },
    missingMeasurements: { type: "array", items: { type: "string" } },
    nextStep: { type: "string" },
  },
  required: ["scope", "missingMeasurements", "nextStep"],
  additionalProperties: false,
} as const;

export function readJobScopeDraft(value: unknown): JobScopeDraft | null {
  if (!value || typeof value !== "object") return null;
  const { scope, missingMeasurements, nextStep } = value as Record<
    string,
    unknown
  >;
  if (
    typeof scope !== "string" ||
    !scope.trim() ||
    scope.length > jobScopeTextLimit ||
    typeof nextStep !== "string" ||
    !nextStep.trim() ||
    nextStep.length > jobScopeNextStepLimit ||
    !Array.isArray(missingMeasurements) ||
    missingMeasurements.length > jobScopeMeasurementLimit ||
    missingMeasurements.some(
      (item) =>
        typeof item !== "string" ||
        !item.trim() ||
        item.length > jobScopeMeasurementLength,
    )
  )
    return null;
  return {
    scope: scope.trim(),
    missingMeasurements: [
      ...new Set(missingMeasurements.map((item: string) => item.trim())),
    ],
    nextStep: nextStep.trim(),
  };
}
