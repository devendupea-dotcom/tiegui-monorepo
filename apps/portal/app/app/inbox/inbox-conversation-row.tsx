type RowSignal = { label: string; tone: "attention" | "warning" | "quiet" };
type SignalInput = {
  lane: "all" | "attention" | "sent" | "spam";
  followUp?: string;
  overdue: boolean;
  atRisk: boolean;
  potentialSpam: boolean;
  failedOutboundCount: number;
};
type SignalLabels = {
  callback: string;
  waiting: string;
  overdue: string;
  atRisk: string;
  potentialSpam: string;
  failedSms: string;
};

// Presentation only. The server and existing lane predicates still decide where a row appears.
export function inboxRowSignal(row: SignalInput, labels: SignalLabels): RowSignal | null {
  const failed = row.failedOutboundCount > 0
    ? { label: `${labels.failedSms}: ${row.failedOutboundCount}`, tone: "warning" as const } : null;
  const spam = row.potentialSpam ? { label: labels.potentialSpam, tone: "warning" as const } : null;
  if (row.lane === "spam") return spam ?? failed;
  if (row.followUp === "needs_callback") return { label: labels.callback, tone: "attention" };
  if (row.followUp === "waiting_reply") return { label: labels.waiting, tone: "attention" };
  if (row.overdue) return { label: labels.overdue, tone: "attention" };
  return failed ?? spam ?? (row.atRisk && !row.followUp ? { label: labels.atRisk, tone: "attention" } : null);
}

function initials(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return words.slice(0, 2).map(word => Array.from(word)[0] || "").join("").toLocaleUpperCase();
}

export default function InboxConversationRow({
  name, dateLabel, dateTime, snippet, meta, unreadLabel, signal, action, active, onOpen,
}: {
  name: string;
  dateLabel: string;
  dateTime: string;
  snippet: string;
  meta?: string;
  unreadLabel?: string;
  signal?: RowSignal | null;
  active?: boolean;
  action?: { label: string } & ({ href: string } | { onClick: () => void });
  onOpen: () => void;
}) {
  const showInitials = /\p{L}/u.test(name);
  return (
    <li className={`inbox-glass-row${action ? " has-row-action" : ""}`}>
      <button type="button" className="inbox-glass-row-button" aria-current={active ? "true" : undefined} onClick={onOpen}>
        <span className="inbox-glass-avatar" aria-hidden="true">
          {showInitials ? initials(name) : (
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
              <path d="M6 5H4.5A1.5 1.5 0 0 0 3 6.7 16 16 0 0 0 17.3 21a1.5 1.5 0 0 0 1.7-1.5V18l-4.4-1.4-1.3 1.2a13 13 0 0 1-6.1-6.1L8.4 10 7 5.6A1 1 0 0 0 6 5Z" />
            </svg>
          )}
        </span>
        <span className="inbox-glass-row-content">
          <span className="inbox-glass-row-heading">
            <strong>{name}</strong>
            {unreadLabel ? <span className="inbox-glass-unread" role="img" aria-label={unreadLabel} /> : null}
            <time dateTime={dateTime}>{dateLabel}</time>
          </span>
          <span className="inbox-glass-snippet">{snippet}</span>
          {meta ? <span className="inbox-glass-meta">{meta}</span> : null}
          {signal ? <span className="inbox-glass-signal" data-tone={signal.tone}>{signal.label}</span> : null}
        </span>
      </button>
      {action ? ("href" in action ? (
        <a className="inbox-row-action" href={action.href} aria-label={`${action.label}: ${name}`}>{action.label}</a>
      ) : (
        <button className="inbox-row-action" type="button" onClick={action.onClick} aria-label={`${action.label}: ${name}`}>{action.label}</button>
      )) : null}
    </li>
  );
}
