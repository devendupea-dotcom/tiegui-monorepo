"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState, type ReactNode } from "react";

type ConversationTab = "messages" | "notes";
type ConversationLinks = {
  messages: string;
  notes: string;
  initial: ConversationTab | null;
};

// pushState is integrated with the App Router. The URL also drives the chip,
// panel and form destination on back/forward, deep links and server refreshes.
function useConversationTab(initial: ConversationTab | null) {
  const params = useSearchParams();
  const tab = params.get("tab");
  return initial && (tab === "messages" || tab === "notes") ? tab : initial;
}

export function LeadConversationLinks({ links }: { links: ConversationLinks }) {
  const current = useConversationTab(links.initial);
  return (["messages", "notes"] as const).map(tab => (
    <Link
      key={tab}
      href={links[tab]}
      scroll={false}
      prefetch={false}
      className={`tab-chip ${current === tab ? "active" : ""}`}
      aria-current={current === tab ? "page" : undefined}
      onNavigate={event => {
        // Other tabs have no authorized conversation payload. Let Next load
        // it normally. Modified clicks and new windows also use the real href.
        if (!current) return;
        event.preventDefault();
        if (new URLSearchParams(window.location.search).get("tab") !== tab) {
          window.history.pushState(null, "", links[tab]);
        }
      }}
    >
      {tab === "messages" ? "Messages" : "Notes"}
    </Link>
  ));
}

export function LeadReturnPath({ links, fallback }: { links: ConversationLinks; fallback: string }) {
  const tab = useConversationTab(links.initial);
  return <input type="hidden" name="returnPath" value={tab ? links[tab] : fallback} />;
}

export function LeadConversationPanel({ initial, tab, children }: {
  initial: ConversationTab;
  tab: ConversationTab;
  children: ReactNode;
}) {
  const visible = useConversationTab(initial) === tab;
  // Mount on first view so the thread measures its real scroll height. Once
  // visited, keep the original DOM and React state, including unsent drafts.
  const [visited, setVisited] = useState(visible);
  if (!visited && visible) setVisited(true);
  if (!visited && !visible) return null;
  return (
    <section
      className={tab === "messages" ? "card" : "grid two-col"}
      data-workspace-no-fade
      hidden={!visible}
      style={visible ? undefined : { display: "none" }}
    >
      {children}
    </section>
  );
}
