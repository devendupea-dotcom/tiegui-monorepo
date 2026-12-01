import type { ReactNode } from "react";

export default function DisclosureReport({
  title,
  description,
  defaultOpen = false,
  children,
}: {
  title: string;
  description: string;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  return (
    <details className="workspace-report" open={defaultOpen || undefined}>
      <summary>
        <span>
          <strong>{title}</strong>
          <span className="muted">{description}</span>
        </span>
      </summary>
      <div className="workspace-report-content">{children}</div>
    </details>
  );
}
