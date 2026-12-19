"use client";

import Link from "next/link";
import { useLocale } from "next-intl";
import { useSearchParams } from "next/navigation";
import { buildWorkspaceHref } from "@/lib/workspace-tools";

type AppErrorProps = {
  error: Error & {
    digest?: string;
  };
  reset: () => void;
};

export default function AppError({ error, reset }: AppErrorProps) {
  const spanish = useLocale().startsWith("es");
  const params = useSearchParams();
  const context = {
    orgId: params.get("orgId"),
    mobile: params.get("mobile") === "1",
  };
  return (
    <section className="card workspace-error" role="alert">
      <span className="workspace-error-mark" aria-hidden="true">
        ↻
      </span>
      <p className="workspace-error-eyebrow">
        {spanish ? "Volvamos al trabajo" : "Let’s get you back to work"}
      </p>
      <h1>
        {spanish
          ? "Esta vista necesita otro intento."
          : "This view needs another try."}
      </h1>
      <p className="muted">
        {spanish
          ? "No pudimos cargar esta vista. Inténtalo de nuevo o abre otra parte de tu espacio."
          : "We couldn’t load this view. Try again, or open another part of your workspace."}
      </p>
      <div className="workspace-error-actions">
        <button className="btn primary" type="button" onClick={() => reset()}>
          {spanish ? "Intentar de nuevo" : "Try again"}
        </button>
        <Link
          className="btn secondary"
          href={buildWorkspaceHref("/app", context)}
        >
          {spanish ? "Volver al inicio" : "Back to your workspace"}
        </Link>
        <Link className="link" href={buildWorkspaceHref("/app/inbox", context)}>
          {spanish ? "Abrir mensajes" : "Open messages"}
        </Link>
      </div>
      {error.digest ? (
        <p className="workspace-error-reference">
          {spanish ? "Referencia de soporte" : "Support reference"}:{" "}
          {error.digest}
        </p>
      ) : null}
    </section>
  );
}
