import type { KeyboardEvent } from "react";

/** Keep Tab at the dialog edges, including browsers that otherwise focus chrome. */
export function trapDialogFocus(event: KeyboardEvent<HTMLElement>): void {
  if (event.key !== "Tab" || event.ctrlKey || event.metaKey || event.altKey)
    return;
  const elements = Array.from(
    event.currentTarget.querySelectorAll<HTMLElement>(
      "a[href], button, input, select, textarea, summary, [tabindex]",
    ),
  ).filter(
    (element) =>
      element.tabIndex >= 0 &&
      !element.matches(":disabled, [inert] *") &&
      !element.closest("details:not([open]) > :not(summary)") &&
      element.getClientRects().length > 0,
  );
  const first = elements[0],
    last = elements[elements.length - 1];
  if (!first || !last) {
    event.preventDefault();
    return;
  }
  // WebKit can skip every link and button in a menu when full keyboard
  // access is off. Cycle these explicitly while preserving native form
  // navigation (including radio groups and other composite controls).
  if (elements.every(element => element.matches("a[href], button"))) {
    const index = elements.findIndex(element => element === document.activeElement);
    const next = index < 0 ? (event.shiftKey ? last : first)
      : elements[(index + (event.shiftKey ? -1 : 1) + elements.length) % elements.length];
    event.preventDefault();
    next?.focus();
  } else if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}
