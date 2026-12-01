"use client";

import { useRef, type CSSProperties, type ReactNode } from "react";
import {
  spamBlockConfirmationField,
  spamBlockConfirmationFormValue,
} from "@/lib/spam-block-confirmation";

export function ConfirmSpamSubmit({ children, message, style }: {
  children: ReactNode;
  message: string;
  style?: CSSProperties;
}) {
  const submitter = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button
        className="btn secondary"
        type="button"
        style={style}
        onClick={() => {
          const button = submitter.current;
          if (button?.form && window.confirm(message)) {
            button.value = spamBlockConfirmationFormValue;
            try {
              button.form.requestSubmit(button);
            } finally {
              button.value = "";
            }
          }
        }}
      >
        {children}
      </button>
      <button
        ref={submitter}
        hidden
        type="submit"
        name={spamBlockConfirmationField}
        value=""
      />
    </>
  );
}
