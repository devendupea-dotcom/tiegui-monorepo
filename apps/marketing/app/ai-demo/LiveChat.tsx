"use client";
import { useEffect, useRef, useState } from "react";
import "./live-chat.css";
import { CHAT_HANDOFF_KEY, makeChatHandoff } from "../../lib/chat-handoff";
const choices = [
  {
    id: "landscaping",
    name: "Landscaping",
    intro: "What would you like to change about your yard?",
    sample: "I want a backyard that is better for entertaining.",
  },
  {
    id: "therapy",
    name: "Therapy practice",
    intro:
      "Want to try arranging a fictional consultation? No health details needed.",
    sample: "How would I request an evening online consultation?",
  },
  {
    id: "website",
    name: "Website studio",
    intro:
      "What does your business do, and what should your website help with?",
    sample: "I run an auto shop and want more serious service inquiries.",
  },
];
type Message = { role: "user" | "assistant"; content: string };
export default function LiveChat() {
  const [choice, setChoice] = useState(0),
    [messages, setMessages] = useState<Message[]>([]),
    [draft, setDraft] = useState(""),
    [ready, setReady] = useState<boolean | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const pending = useRef<AbortController | null>(null);
  const lock = useRef(false),
    generation = useRef(0),
    bottom = useRef<HTMLDivElement>(null);
  const selected = choices[choice],
    turns = messages.filter((m) => m.role === "user").length;
  useEffect(() => {
    let active = true;
    const probe = new AbortController();
    fetch("/api/site-ai", { signal: probe.signal })
      .then((r) => r.json())
      .then((d) => {
        if (active) setReady(d.ready === true);
      })
      .catch(() => {
        if (active) setReady(false);
      });
    return () => {
      active = false;
      probe.abort();
      pending.current?.abort();
    };
  }, []);
  useEffect(() => {
    if (messages.length || busy)
      bottom.current?.scrollIntoView({ behavior: "auto", block: "nearest" });
  }, [messages, busy]);
  async function send(text = draft) {
    if (!text.trim() || lock.current || !ready || turns >= 6) return;
    lock.current = true;
    const id = ++generation.current;
    const request = new AbortController();
    pending.current = request;
    const timer = window.setTimeout(() => request.abort(), 30000);
    const next: Message[] = [
      ...messages,
      { role: "user", content: text.trim().slice(0, 600) },
    ];
    setMessages(next);
    setDraft("");
    setError("");
    setBusy(true);
    try {
      const r = await fetch("/api/site-ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scenario: selected.id, messages: next }),
        signal: request.signal,
      });
      const d = await r.json();
      if (id !== generation.current) return;
      if (!r.ok || typeof d.reply !== "string")
        throw new Error("No reply");
      setMessages([...next, { role: "assistant", content: d.reply }]);
    } catch {
      if (id === generation.current) {
        setMessages(messages);
        setDraft(text);
        setError("Assistant unavailable. Please try again later.");
      }
    } finally {
      window.clearTimeout(timer);
      if (id === generation.current) {
        pending.current = null;
        setBusy(false);
        lock.current = false;
      }
    }
  }
  function carryToPlanner(e: React.MouseEvent<HTMLAnchorElement>) {
    if (selected.id !== "website" || (!turns && !draft.trim())) return;
    try {
      sessionStorage.setItem(
        CHAT_HANDOFF_KEY,
        JSON.stringify(
          makeChatHandoff(
            draft.trim()
              ? [...messages, { role: "user", content: draft.trim() }]
              : messages,
          ),
        ),
      );
    } catch {
      e.preventDefault();
      setError(
        "Your browser could not save the handoff. Copy your messages before opening the planner.",
      );
    }
  }
  function reset(i: number) {
    pending.current?.abort();
    generation.current++;
    setChoice(i);
    setMessages([]);
    setDraft("");
    setBusy(false);
    lock.current = false;
    setError("");
  }
  return (
    <section
      id="live-demo"
      className="live-demo pf-container"
      aria-labelledby="live-title"
    >
      <div className="live-intro">
        <p className="pf-eyebrow">YOUR NEXT INQUIRY / REIMAGINED</p>
        <h2 id="live-title">
          Don’t just picture it.
          <br />
          <em>Have the conversation.</em>
        </h2>
        <p>
          Step into your customer’s shoes. Pick a business, type your own
          message, and see how an assistant could keep the conversation moving.
        </p>
        <div className="live-benefits">
          <span>No phone number.</span>
          <span>No sign-up.</span>
          <span>Free to try.</span>
        </div>
        <a
          className="pf-text-link"
          href={
            selected.id === "website" && (turns || draft.trim())
              ? "/planner?path=website&from=chat"
              : "/planner?path=systems"
          }
          onClick={carryToPlanner}
        >
          Build a version for my business ↗
        </a>
      </div>
      <div className="live-console">
        <div className="live-console-top">
          <span className="live-mark" aria-hidden="true">
            ✳
          </span>
          <div>
            <strong>TieGui / Business assistant</strong>
            <span>
              {ready
                ? "Live AI · fictional business demo"
                : ready === null
                  ? "Checking availability…"
                  : "Live chat is being connected"}
            </span>
          </div>
          <span
            className={ready ? "live-indicator is-ready" : "live-indicator"}
            aria-hidden="true"
          />
        </div>
        <div
          className="live-tabs"
          role="group"
          aria-label="Choose a live demonstration"
        >
          {choices.map((c, i) => (
            <button
              key={c.id}
              aria-pressed={i === choice}
              disabled={busy}
              onClick={() => reset(i)}
            >
              {c.name}
            </button>
          ))}
        </div>
        <div
          className="live-thread"
          role="log"
          aria-label="Demo conversation"
          aria-live="polite"
        >
          <div className="live-bubble assistant">
            <span>ASSISTANT / DEMO</span>
            {selected.intro}
          </div>
          {messages.map((m, i) => (
            <div key={i} className={`live-bubble ${m.role}`}>
              <span>{m.role === "user" ? "YOU" : "ASSISTANT"}</span>
              {m.content}
            </div>
          ))}
          {busy && (
            <div className="live-thinking" role="status">
              Preparing a reply…
            </div>
          )}
          <div ref={bottom} />
        </div>
        {ready && messages.length === 0 && (
          <button
            className="live-suggestion"
            disabled={busy}
            onClick={() => send(selected.sample)}
          >
            Try: “{selected.sample}” ↗
          </button>
        )}
        {ready === false && (
          <div className="live-unavailable">
            <p>
              The live assistant isn’t available yet. You can still explore the
              prepared examples below.
            </p>
            <a href="#try-it">Explore the examples ↓</a>
          </div>
        )}
        <form
          className="live-composer"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <label className="live-sr" htmlFor="live-message">
            Your demo message
          </label>
          <textarea
            id="live-message"
            rows={2}
            maxLength={600}
            value={draft}
            disabled={!ready || busy || turns >= 6}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={
              turns >= 6
                ? "Demo complete. Ready to plan your own system?"
                : "Type a fictional customer inquiry…"
            }
          />
          <button
            disabled={!ready || busy || !draft.trim() || turns >= 6}
            aria-label="Send demo message"
          >
            ↗
          </button>
        </form>
        {error && (
          <p className="live-error" role="alert">
            {error}
          </p>
        )}
        <div className="live-foot">
          <span>{turns}/6 messages</span>
          <button disabled={busy} onClick={() => reset(choice)}>
            Start over ↻
          </button>
        </div>
        <p className="live-privacy">
          Use made-up details. AI can make mistakes. No real bookings or
          messages are sent. Messages are processed by Cloudflare; we don’t
          store conversations in our database. <a href="/privacy">Privacy</a>
        </p>
        {(turns > 0 || draft.trim()) && (
          <a
            className="live-cta"
            onClick={carryToPlanner}
            href={
              selected.id === "website"
                ? "/planner?path=website&from=chat"
                : "/planner?path=systems"
            }
          >
            {selected.id === "website"
              ? "Continue in the planner ↗"
              : "Plan a system for my business ↗"}
          </a>
        )}
        {(turns > 0 || draft.trim()) && selected.id === "website" && (
          <p className="live-privacy">
            Continue to carry your messages into an editable planner draft in
            this tab for up to 24 hours. Nothing is sent to Deven until you
            submit it.
          </p>
        )}
      </div>
    </section>
  );
}
