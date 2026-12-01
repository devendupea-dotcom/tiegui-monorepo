"use client";

import type { ButtonHTMLAttributes } from "react";
import { useFormStatus } from "react-dom";
import { useLocale } from "next-intl";

type PendingSubmitButtonProps = Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  "type"
> & {
  pendingLabel?: string;
};

/** Reads the containing server-action form's actual pending state. */
export default function PendingSubmitButton({
  children,
  disabled,
  pendingLabel,
  className = "btn primary",
  ...props
}: PendingSubmitButtonProps) {
  const { pending } = useFormStatus();
  const locale = useLocale();
  const label = pendingLabel || (locale === "es" ? "Guardando…" : "Saving…");
  return (
    <button
      {...props}
      type="submit"
      className={className}
      disabled={disabled || pending}
      aria-busy={pending}
      aria-label={pending ? label : props["aria-label"]}
    >
      {pending ? label : children}
    </button>
  );
}
