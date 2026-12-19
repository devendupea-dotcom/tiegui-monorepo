"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Image from "next/image";
import { portfolioProjects } from "../../../content/portfolio";

type Project = (typeof portfolioProjects)[number];

export default function ProjectPreview({ project, className, children }: { project: Project; className?: string; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<"live" | "image">("image");
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (!open) return;
    const previous = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    return () => { document.documentElement.style.overflow = previous; };
  }, [open]);
  function show() { setView("image"); setLoaded(false); dialog.current?.showModal(); setOpen(true); }
  return <>
    <button type="button" className={className} onClick={show} aria-label={`Preview ${project.name}`} aria-haspopup="dialog">{children}</button>
    <dialog ref={dialog} className="pf-project-dialog pf-project-dialog--live" aria-label={`${project.name} project preview`} onClose={() => setOpen(false)} onClick={event => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
      {open && <div className="pf-live-content">
        <header className="pf-live-toolbar">
          <div className="pf-live-title"><span>{project.category}</span><strong>{project.name}</strong></div>
          <div className="pf-live-controls"><div className="pf-preview-switch" aria-label="Preview mode"><button type="button" aria-pressed={view === "live"} onClick={() => setView("live")}>Live site</button><button type="button" aria-pressed={view === "image"} onClick={() => setView("image")}>Snapshot</button></div><a href={project.url} target="_blank" rel="noopener noreferrer">Open site ↗</a><button type="button" className="pf-live-close" autoFocus onClick={() => dialog.current?.close()} aria-label="Close project preview">✕</button></div>
        </header>
        <div className="pf-live-address"><span className="pf-live-dot" aria-hidden="true"/><span>{project.domain}</span><span>{view === "live" ? "Scroll & explore ↓" : "Website snapshot"}</span></div>
        {view === "live" ? <div className="pf-live-viewport">{!loaded && <p className="pf-live-loading" role="status">Opening {project.name}…</p>}<iframe src={project.url} title={`${project.name} live website`} onLoad={() => setLoaded(true)} sandbox="allow-scripts allow-same-origin allow-forms" referrerPolicy="no-referrer" /></div> : <div className="pf-live-snapshot"><Image src={project.image} alt={`${project.name} website homepage`} width={1280} height={720} sizes="96vw"/><p>{project.description}</p></div>}
        <footer className="pf-live-footer"><span>A real website, built by TieGui.</span><a href={project.url} target="_blank" rel="noopener noreferrer">Having trouble viewing? Open directly ↗</a></footer>
      </div>}
    </dialog>
  </>;
}
