"use client";

import { useState } from "react";
import { useLocale } from "next-intl";
import ClaudePanel from "./claude-panel";
import CodexPanel from "./codex-panel";
import styles from "./claude-panel.module.css";

export default function AiConnections({ actorId }: { actorId: string }) {
  const es = useLocale().startsWith("es");
  const [codex, setCodex] = useState(false);

  return (
    <div className={styles.panel}>
      <header>
        <p className={styles.label}>{es ? "Configuración personal" : "Personal settings"}</p>
        <h1>{es ? "Conexiones de IA" : "AI connections"}</h1>
      </header>
      <div className={styles.tools} role="group" aria-label={es ? "Herramienta de IA" : "AI tool"}>
        <button type="button" aria-pressed={!codex} aria-controls="claude-view"
          className={codex ? "btn secondary" : "btn primary"} onClick={() => setCodex(false)}>
          Claude Opus
        </button>
        <button type="button" aria-pressed={codex} aria-controls="codex-view"
          className={codex ? "btn primary" : "btn secondary"} onClick={() => setCodex(true)}>
          Codex
        </button>
      </div>
      {/* Each tool owns its own draft. Switching never copies or submits text. */}
      <div id="claude-view" hidden={codex}>
        <ClaudePanel actorId={actorId} active={!codex} />
      </div>
      <div id="codex-view" hidden={!codex}>
        <CodexPanel />
      </div>
    </div>
  );
}
