"use client";

import Link from "next/link";
import { useId, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import type { CalendarAccessRole } from "@prisma/client";
import { trapDialogFocus } from "@/lib/dialog-focus";
import {
  isBuilderWorkspace,
  resolvePortalNavSections,
} from "@/lib/portal-navigation";
import {
  buildWorkspaceHref,
  matchesWorkspaceTool,
  workspaceNavigationContext,
} from "@/lib/workspace-tools";

type Props = {
  defaultOrgId: string | null;
  endeavorOrgId: string | null;
  internalUser: boolean;
  portalVertical: string | null;
  calendarAccessRole: CalendarAccessRole;
};

export default function WorkspaceToolSearch(props: Props) {
  const locale = useLocale();
  const t = useTranslations("appNav");
  const params = useSearchParams();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const resultRefs = useRef<Array<HTMLAnchorElement | null>>([]);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const id = useId();
  const spanish = locale.startsWith("es");
  const copy = spanish
    ? {
        search: "Buscar herramientas",
        searchShort: "Buscar",
        placeholder: "¿Qué necesitas hacer?",
        close: "Cerrar búsqueda",
        empty: "No se encontraron herramientas.",
        hint: "Prueba clientes, estimados o notas de campo.",
        navigate: "Navegar",
        select: "Abrir",
        title: "Tu espacio, a un paso",
        skip: "Ir al contenido",
      }
    : {
        search: "Find tools",
        searchShort: "Tools",
        placeholder: "What do you need to do?",
        close: "Close tool search",
        empty: "No matching tools.",
        hint: "Try customers, estimates, or field notes.",
        navigate: "Navigate",
        select: "Open",
        title: "Your workspace, one step away",
        skip: "Skip to content",
      };
  const builder = isBuilderWorkspace(props);
  const worker =
    props.calendarAccessRole === "WORKER" ||
    props.calendarAccessRole === "READ_ONLY";
  const context = workspaceNavigationContext(params, props.defaultOrgId);
  const tools = resolvePortalNavSections({ ...props, orgId: context.orgId }).flatMap((section) =>
    section.links.map((link) => ({
      ...link,
      label: t(
        builder && link.builderLabelKey ? link.builderLabelKey : link.labelKey,
      ),
      section: t(
        section.labelKey === "revenueSection" && worker
          ? "recordsSection"
          : section.labelKey,
      ),
      href: buildWorkspaceHref(link.href, context),
    })),
  );
  const results = tools.filter((tool) => matchesWorkspaceTool(tool, query));
  const activeIndex = Math.min(active, Math.max(0, results.length - 1));

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      if (
        (event.metaKey || event.ctrlKey) &&
        event.key.toLowerCase() === "k" &&
        !event.altKey &&
        !event.repeat
      ) {
        event.preventDefault();
        setOpen((value) => !value);
      }
    };
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!open) {
      if (dialog.open) dialog.close();
      return;
    }
    dialog.showModal();
    inputRef.current?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [open]);

  function close() {
    setOpen(false);
  }

  return (
    <>
      <button
        type="button"
        className="workspace-tool-trigger"
        aria-label={copy.search}
        aria-keyshortcuts="Control+k Meta+k"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={`${id}-dialog`}
        onClick={(event) => {
          // Give the native dialog a return target even for taps in WebKit.
          event.currentTarget.focus({ preventScroll: true });
          setQuery("");
          setActive(0);
          setOpen(true);
        }}
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          aria-hidden="true"
        >
          <circle cx="10.5" cy="10.5" r="6.5" />
          <path d="m16 16 4.5 4.5" />
        </svg>
        <span className="workspace-toolbar-label-full">{copy.search}</span>
        <span className="workspace-toolbar-label-short">{copy.searchShort}</span>
        <kbd aria-hidden="true" data-shortcut="⌘ / Ctrl K" />
      </button>
      <dialog
        ref={dialogRef}
        id={`${id}-dialog`}
        className="workspace-tool-dialog"
        aria-labelledby={`${id}-title`}
        onCancel={(event) => {
          event.preventDefault();
          close();
        }}
        onClose={() => {
          // Ignore a queued close event from the previous opening.
          if (!dialogRef.current?.open) close();
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget) close();
        }}
        onKeyDown={(event) => {
          trapDialogFocus(event);
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            close();
            return;
          }
          if (
            (event.key === "ArrowDown" || event.key === "ArrowUp") &&
            results.length
          ) {
            event.preventDefault();
            const next =
              (activeIndex +
                (event.key === "ArrowDown" ? 1 : -1) +
                results.length) %
              results.length;
            setActive(next);
            resultRefs.current[next]?.scrollIntoView({ block: "nearest" });
            inputRef.current?.focus();
          } else if (
            event.key === "Enter" &&
            event.target === inputRef.current &&
            results.length
          ) {
            event.preventDefault();
            resultRefs.current[activeIndex]?.click();
          }
        }}
      >
        <header className="workspace-tool-header">
          <p id={`${id}-title`}>{copy.title}</p>
          <button type="button" onClick={close} aria-label={copy.close}>
            <span aria-hidden="true">×</span>
            <kbd>Esc</kbd>
          </button>
        </header>
        <label className="workspace-tool-input">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            aria-hidden="true"
          >
            <circle cx="10.5" cy="10.5" r="6.5" />
            <path d="m16 16 4.5 4.5" />
          </svg>
          <input
            ref={inputRef}
            type="search"
            role="combobox"
            aria-label={copy.search}
            aria-expanded={open}
            aria-controls={`${id}-results`}
            aria-autocomplete="list"
            aria-activedescendant={
              results.length ? `${id}-result-${activeIndex}` : undefined
            }
            placeholder={copy.placeholder}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(0);
            }}
            autoComplete="off"
            spellCheck={false}
          />
        </label>
        <div
          id={`${id}-results`}
          className="workspace-tool-results"
          role="listbox"
          aria-label={copy.search}
        >
          {results.map((tool, index) => (
            <Link
              key={tool.id}
              ref={(element) => {
                resultRefs.current[index] = element;
              }}
              id={`${id}-result-${index}`}
              role="option"
              aria-selected={index === activeIndex}
              tabIndex={-1}
              className="workspace-tool-result"
              href={tool.href}
              prefetch={false}
              onClick={close}
              onPointerMove={() => setActive(index)}
            >
              <span className="workspace-tool-result-mark" aria-hidden="true">
                {tool.id === "fieldNotes" ? "✦" : "↗"}
              </span>
              <span>
                <strong>{tool.label}</strong>
                <small>{tool.section}</small>
              </span>
              {tool.id === "fieldNotes" && (
                <span className="workspace-tool-ai">AI</span>
              )}
              {index === activeIndex && (
                <span className="workspace-tool-enter" aria-hidden="true">
                  ↵
                </span>
              )}
            </Link>
          ))}
        </div>
        {!results.length && (
          <div className="workspace-tool-empty" role="status">
            <strong>{copy.empty}</strong>
            {tools.some((tool) => tool.id === "customers") && <p>{copy.hint}</p>}
          </div>
        )}
        <footer className="workspace-tool-footer">
          <span>
            <kbd>↑ ↓</kbd> {copy.navigate}
          </span>
          <span>
            <kbd>↵</kbd> {copy.select}
          </span>
        </footer>
      </dialog>
    </>
  );
}
