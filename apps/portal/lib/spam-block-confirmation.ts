export const spamBlockConfirmationField = "confirmSpamBlock";
export const spamBlockConfirmationFormValue = "yes";

export function isSpamBlockConfirmed(value: unknown): boolean {
  return value === true || value === spamBlockConfirmationFormValue;
}

export function isSpamBlockRequestConfirmed(value: unknown): boolean {
  return typeof value === "object" && value !== null &&
    "confirmSpamBlock" in value && value.confirmSpamBlock === true;
}
