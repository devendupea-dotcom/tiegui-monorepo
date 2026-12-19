"use client";

import { useId, useState, type ReactNode } from "react";

export default function DailyTodayDisclosure({
  summary, less, children,
}: { summary: string; less: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="day-disclosure">
      <button type="button" aria-expanded={open} aria-controls={id}
        onClick={() => setOpen(!open)}>
        {open ? less : summary}
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
          <path d="m5 9 7 7 7-7" />
        </svg>
      </button>
      <div id={id}>{children}</div>
    </div>
  );
}
