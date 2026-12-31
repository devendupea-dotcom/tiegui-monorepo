"use client";

import { isPracticeNumber, sampleReply } from "@/lib/contractor-practice";
import { buildWorkspaceHref } from "@/lib/workspace-tools";

import Link from "next/link";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useLocale } from "next-intl";
import {
  formatDateTimeForDisplay,
  localDateFromUtc,
} from "@/lib/calendar/dates";
import { formatLabel } from "@/lib/hq";
import { normalizeInboxListQuery } from "@/lib/inbox-conversation-page";
import "./inbox-pagination.css";
import InboxConversationRow, { inboxRowSignal } from "./inbox-conversation-row";
import "./inbox-glass.css";
import {
  buildInboxHistoryUrl,
  mergeInboxTimelineEvents,
} from "@/lib/inbox-ui";
import { needsInboxAttention } from "@/lib/inbox-follow-up";
import { useInboxComposer } from "@/lib/use-inbox-composer";
import { startInboxPolling } from "@/lib/inbox-polling";
import { shouldRouteLeadToSpamReview } from "@/lib/lead-spam-lane";
import type { ManualSmsRecordedState } from "@/lib/manual-sms-outcome";
import type { TwilioMessagingReadinessCode } from "@/lib/twilio-readiness";
import EndeavorCallbackReply from "./endeavor-callback-reply";
import InboxContextPanel, {
  type InboxLeadContext,
} from "./inbox-context-panel";

type ConversationRow = {
  followUp?: { status: "needs_callback" | "waiting_reply" | "replied" | "handled" | "no_action"; throughAt: string | null };
  id: string;
  leadId: string;
  isDemo?: boolean;
  contactName: string;
  phoneE164: string | null;
  status: string;
  priority: string;
  sourceType: string;
  leadSource: string;
  nextFollowUpAt: string | null;
  manualFollowUpAt?: string | null;
  lastEventAt: string;
  lastSnippet: string;
  lastChannel: "sms" | "call" | "system";
  channels: {
    sms: boolean;
    call: boolean;
    meta: boolean;
  };
  unreadCount: number;
  atRisk: boolean;
  potentialSpam: boolean;
  potentialSpamSignals: string[];
  failedOutboundCount: number;
};

type InboxLane = "all" | "attention" | "sent" | "spam" | "demo";

type SmsSendState = ManualSmsRecordedState | "SUPPRESSED" | "NOT_LIVE";

type TimelineEvent = {
  id: string;
  type: "message" | "call" | "system";
  channel: "sms" | "meta" | "call" | "system";
  direction?: "inbound" | "outbound";
  leadId?: string;
  body?: string;
  status?: "queued" | "sent" | "delivered" | "failed" | "read" | "saved_not_sent" | "unconfirmed";
  createdAt: string;
  meta?: Record<string, unknown>;
};

type OutboundMessageRow = {
  id: string;
  leadId: string;
  contactName: string;
  phoneE164: string | null;
  toNumberE164: string;
  body: string;
  bodyPreview: string;
  type: "MANUAL" | "SYSTEM_NUDGE" | "AUTOMATION";
  status: ManualSmsRecordedState | null;
  providerMessageSid: string | null;
  createdAt: string;
};

type UnifiedInboxProps = {
  channels?: React.ReactNode;
  orgId: string;
  internalUser: boolean;
  mobileMode?: boolean;
  onboardingComplete: boolean;
  canManage: boolean;
  canAddLead: boolean;
  messagingReadinessCode: TwilioMessagingReadinessCode;
  canComposeMessages: boolean;
  smsDisabledForWorkspace: boolean;
  endeavorCallbackReplies?: boolean;
  practice?: boolean;
  showDemo: boolean;
  initialLeadId?: string | null;
  initialAttention?: boolean;
  initialOpenContextEditor?: boolean;
};

function createClientMutationId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `sms-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

type RenderItem =
  | {
      kind: "day";
      id: string;
      label: string;
    }
  | {
      kind: "event";
      id: string;
      event: TimelineEvent;
    };

type InboxCopy = {
  now: string;
  yesterday: string;
  today: string;
  errors: {
    loadConversations: string;
    loadThread: string;
    sendMessage: string;
  };
  title: string;
  activeThreads: string;
  activeThreadsBody: string;
  unread: string;
  unreadBody: string;
  needsAttention: string;
  needsAttentionBody: string;
  spamReview: string;
  spamReviewBody: string;
  loadingInbox: string;
  inboxUnavailable: string;
  retry: string;
  emptyTitle: string;
  emptyBulletOne: string;
  emptyBulletTwo: string;
  emptyBulletThree: string;
  addLead: string;
  finishOnboarding: string;
  conversations: string;
  searchPlaceholder: string;
  searchAria: string;
  laneAll: string;
  laneAttention: string;
  laneSent: string;
  laneSpam: string;
  sentMessages: string;
  sentMessagesBody: string;
  noSearchResultsTitle: string;
  noSearchResultsBody: string;
  noLaneResultsTitle: string;
  noLaneResultsBody: string;
  noSentResultsTitle: string;
  noSentResultsBody: string;
  clearSearch: string;
  overdue: string;
  atRisk: string;
  potentialSpam: string;
  failedSms: string;
  noMessagesYet: string;
  back: string;
  thread: string;
  call: string;
  info: string;
  loadingThread: string;
  update: string;
  askAddress: string;
  askTimeframe: string;
  acknowledge: string;
  typeMessage: string;
  messageComposer: string;
  send: string;
  messageSent: string;
  messageQueued: string;
  messageQueuedNotLive: string;
  messageFailed: string;
  messageSuppressed: string;
  messageNotLive: string;
  readOnlyBody: string;
  context: string;
  jobContext: string;
  close: string;
};

function getInboxCopy(locale: string): InboxCopy {
  if (locale.startsWith("es")) {
    return {
      now: "ahora",
      yesterday: "Ayer",
      today: "Hoy",
      errors: {
        loadConversations: "No se pudieron cargar las conversaciones.",
        loadThread: "No se pudo cargar la conversacion.",
        sendMessage: "No se pudo enviar el mensaje.",
      },
      title: "Bandeja",
      activeThreads: "Conversaciones activas",
      activeThreadsBody: "Clientes con actividad reciente",
      unread: "No leidos",
      unreadBody: "Conversaciones con algo nuevo",
      needsAttention: "Requieren atencion",
      needsAttentionBody: "En riesgo o con seguimiento vencido",
      spamReview: "Revisar spam",
      spamReviewBody: "Riesgo alto o SMS fallidos repetidos",
      loadingInbox: "Cargando bandeja...",
      inboxUnavailable: "La bandeja no esta disponible",
      retry: "Reintentar",
      emptyTitle: "Aun no hay actividad; asi puedes empezar:",
      emptyBulletOne: "Agrega tu primer lead",
      emptyBulletTwo: "Configura un seguimiento",
      emptyBulletThree: "Responde llamadas perdidas desde la bandeja",
      addLead: "Agregar lead",
      finishOnboarding: "Terminar onboarding",
      conversations: "Conversaciones",
      searchPlaceholder: "Nombre, teléfono o correo",
      searchAria: "Buscar conversaciones",
      laneAll: "Todas",
      laneAttention: "Atencion",
      laneSent: "Salientes",
      laneSpam: "Spam",
      sentMessages: "Mensajes salientes",
      sentMessagesBody: "SMS recientes y su estado de envío",
      noSearchResultsTitle: "No hay resultados para esta busqueda.",
      noSearchResultsBody: "Prueba otro nombre, teléfono o correo.",
      noLaneResultsTitle: "No hay conversaciones en esta vista.",
      noLaneResultsBody: "Prueba otra vista o limpia la busqueda.",
      noSentResultsTitle: "No hay mensajes salientes en esta vista.",
      noSentResultsBody: "Los textos guardados o enviados aparecerán aquí.",
      clearSearch: "Limpiar busqueda",
      overdue: "Vencido",
      atRisk: "En riesgo",
      potentialSpam: "Posible spam",
      failedSms: "SMS fallidos",
      noMessagesYet: "Aun no hay mensajes.",
      back: "Atras",
      thread: "Conversacion",
      call: "Llamar",
      info: "Info",
      loadingThread: "Cargando conversacion...",
      update: "Actualizacion",
      askAddress: "Pedir direccion",
      askTimeframe: "Pedir tiempo",
      acknowledge: "Confirmar",
      typeMessage: "Escribe un mensaje...",
      messageComposer: "Redactor de mensajes",
      send: "Enviar",
      messageSent: "Mensaje enviado.",
      messageQueued: "Mensaje en cola.",
      messageQueuedNotLive:
        "Mensajeria no esta en vivo todavia. El mensaje se guardo como en cola.",
      messageFailed: "El mensaje fallo.",
      messageSuppressed:
        "El mensaje fue bloqueado porque este contacto no acepta SMS.",
      messageNotLive: "Mensajeria no esta lista para enviar en vivo todavia.",
      readOnlyBody:
        "Los usuarios de solo lectura no pueden editar contexto ni enviar respuestas desde la bandeja.",
      context: "Contexto",
      jobContext: "Contexto del trabajo",
      close: "Cerrar",
    };
  }

  return {
    now: "now",
    yesterday: "Yesterday",
    today: "Today",
    errors: {
      loadConversations: "Failed to load conversations.",
      loadThread: "Failed to load thread.",
      sendMessage: "Could not send message.",
    },
    title: "Inbox",
    activeThreads: "Active threads",
    activeThreadsBody: "Customers with recent activity",
    unread: "Unread",
    unreadBody: "Threads with something new",
    needsAttention: "Needs attention",
    needsAttentionBody: "At-risk or overdue follow-up",
    spamReview: "Spam review",
    spamReviewBody: "High-risk callers or repeated failed SMS",
    loadingInbox: "Loading inbox...",
    inboxUnavailable: "Inbox unavailable",
    retry: "Retry",
    emptyTitle: "No activity yet; here's how to get started:",
    emptyBulletOne: "Add your first lead",
    emptyBulletTwo: "Set a follow-up",
    emptyBulletThree: "Reply to missed calls from your inbox",
    addLead: "Add Lead",
    finishOnboarding: "Finish Onboarding",
    conversations: "Conversations",
    searchPlaceholder: "Search name, phone, or email",
    searchAria: "Search conversations",
    laneAll: "All",
    laneAttention: "Attention",
    laneSent: "Outbound",
    laneSpam: "Spam",
    sentMessages: "Outbound texts",
    sentMessagesBody: "Recent texts and their delivery status",
    noSearchResultsTitle: "No conversations match this search.",
    noSearchResultsBody: "Try a different customer name, phone number, or email.",
    noLaneResultsTitle: "No conversations match this view.",
    noLaneResultsBody: "Try another lane or clear the search.",
    noSentResultsTitle: "No outbound texts match this view.",
    noSentResultsBody: "Saved and sent texts will show here.",
    clearSearch: "Clear search",
    overdue: "Overdue",
    atRisk: "At risk",
    potentialSpam: "Potential spam",
    failedSms: "Failed SMS",
    noMessagesYet: "No messages yet.",
    back: "Back",
    thread: "Thread",
    call: "Call",
    info: "Info",
    loadingThread: "Loading thread...",
    update: "Update",
    askAddress: "Ask address",
    askTimeframe: "Ask timeframe",
    acknowledge: "Acknowledge",
    typeMessage: "Type a message...",
    messageComposer: "Message composer",
    send: "Send",
    messageSent: "Message sent.",
    messageQueued: "Twilio accepted the message. Delivery is pending.",
    messageQueuedNotLive:
      "Saved here only. No text was sent.",
    messageFailed: "The text failed. Your draft is still here.",
    messageSuppressed:
      "This message was blocked because the contact is opted out of SMS.",
    messageNotLive: "Messaging is not ready for live sending yet.",
    readOnlyBody:
      "Read-only users cannot edit context or send replies from inbox.",
    context: "Context",
    jobContext: "Job context",
    close: "Close",
  };
}

function useIsNarrow(breakpointPx = 980) {
  const [isNarrow, setIsNarrow] = useState(false);

  useEffect(() => {
    const query = `(max-width: ${breakpointPx}px)`;
    const media = window.matchMedia(query);
    const update = () => setIsNarrow(media.matches);
    update();
    media.addEventListener?.("change", update);
    return () => media.removeEventListener?.("change", update);
  }, [breakpointPx]);

  return isNarrow;
}

function formatRelativeTimestamp(
  value: string,
  locale: string,
  copy: InboxCopy,
  now = new Date(),
): string {
  const date = new Date(value);
  const diffMs = now.getTime() - date.getTime();
  const minutes = Math.floor(diffMs / (60 * 1000));
  if (minutes < 1) return copy.now;
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const dayDiff = Math.floor(hours / 24);
  if (dayDiff === 1) return copy.yesterday;
  return formatDateTimeForDisplay(
    date,
    { month: "short", day: "numeric" },
    { locale },
  );
}

function formatMessageTime(value: string, locale: string): string {
  return formatDateTimeForDisplay(
    value,
    {
      hour: "numeric",
      minute: "2-digit",
    },
    { locale },
  );
}

function formatDayLabel(
  date: Date,
  locale: string,
  copy: InboxCopy,
  now = new Date(),
): string {
  const todayKey = localDateFromUtc(now, "America/Los_Angeles");
  const dateKey = localDateFromUtc(date, "America/Los_Angeles");
  if (dateKey === todayKey) return copy.today;

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const yesterdayKey = localDateFromUtc(yesterday, "America/Los_Angeles");
  if (dateKey === yesterdayKey) return copy.yesterday;

  return formatDateTimeForDisplay(
    date,
    {
      weekday: "short",
      month: "short",
      day: "numeric",
    },
    { locale },
  );
}

function toDayKey(date: Date): string {
  return localDateFromUtc(date, "America/Los_Angeles");
}

function isOverdue(value: string | null | undefined): boolean {
  if (!value) return false;
  const date = new Date(value);
  return !Number.isNaN(date.getTime()) && date.getTime() < Date.now();
}

function matchesInboxLane(row: ConversationRow, lane: InboxLane): boolean {
  if (lane === "demo") return row.isDemo === true;
  if (row.isDemo) return false;
  if (lane === "sent") {
    return true;
  }
  if (lane === "attention") {
    return row.followUp
      ? needsInboxAttention({ followUp: row.followUp, nextFollowUpAt: row.nextFollowUpAt, manualFollowUpAt: row.manualFollowUpAt, leadStatus: row.status })
      : row.atRisk || isOverdue(row.nextFollowUpAt);
  }
  if (lane === "spam") {
    return shouldRouteLeadToSpamReview({
      potentialSpam: row.potentialSpam,
      failedOutboundCount: row.failedOutboundCount,
    });
  }
  return true;
}

function callRowLabel(event: TimelineEvent): string {
  const meta = event.meta || {};
  const label = typeof meta.label === "string" ? meta.label : "Call";
  const status = typeof meta.status === "string" ? meta.status : "";
  const direction = event.direction ? formatLabel(event.direction) : "";
  const durationSeconds =
    typeof meta.durationSeconds === "number" ? meta.durationSeconds : null;

  const parts = [label];
  if (status) parts.push(status.toLowerCase());
  if (direction) parts.push(direction.toLowerCase());
  if (durationSeconds !== null) {
    const minutes = Math.floor(durationSeconds / 60);
    const seconds = durationSeconds % 60;
    parts.push(`${minutes}:${seconds.toString().padStart(2, "0")}`);
  }

  return parts.filter(Boolean).join(" • ");
}

function getMessagingComposerNotice(
  locale: string,
  code: TwilioMessagingReadinessCode,
): string | null {
  const spanish = locale.startsWith("es");
  switch (code) {
    case "SEND_DISABLED":
      return spanish
        ? "El envío está desactivado. Puedes guardar el texto aquí, pero no se enviará automáticamente."
        : "Sending is off. You can save a copy here, but it won’t be sent automatically.";
    case "PENDING_A2P":
      return spanish
        ? "SMS no esta en vivo porque el registro A2P de Twilio sigue pendiente."
        : "SMS is not live yet because Twilio A2P registration is still pending.";
    case "PAUSED":
      return spanish
        ? "Mensajeria esta pausada para este negocio hasta reactivar Twilio."
        : "Messaging is paused for this workspace until Twilio is reactivated.";
    case "TOKEN_KEY_MISSING":
      return spanish
        ? "Mensajeria esta bloqueada porque este despliegue no puede leer credenciales de Twilio."
        : "Messaging is blocked because this deployment cannot read Twilio credentials.";
    case "NOT_CONFIGURED":
      return spanish
        ? "Mensajeria no esta configurada para este negocio todavia. Llamadas y notas manuales aun funcionan."
        : "Messaging is not configured for this workspace yet. Calls and manual notes still work.";
    default:
      return null;
  }
}

function getMessagingWorkspaceNotice(
  locale: string,
  code: TwilioMessagingReadinessCode,
): string {
  const spanish = locale.startsWith("es");
  if (code === "ACTIVE") {
    return spanish
      ? "SMS en vivo: las respuestas salen por Twilio y las respuestas del cliente vuelven a esta bandeja."
      : "Live SMS: replies send through Twilio and customer responses return to this inbox.";
  }

  return getMessagingComposerNotice(locale, code) || "";
}

function getSendStatusMessage(copy: InboxCopy, locale: string, payload: {
  notice?: string;
  error?: string;
  deliveryState?: SmsSendState;
  failure?: { operatorActionLabel?: string } | null;
}): string {
  const es = locale.startsWith("es");
  switch (payload.deliveryState) {
    case "UNCONFIRMED":
      return es
        ? "No pudimos confirmar el envío. Revisa el historial antes de enviar otro texto."
        : "We couldn’t confirm the send. Check the thread or Twilio before sending a new text.";
    case "FAILED":
      return !es && payload.failure?.operatorActionLabel
        ? `${copy.messageFailed} ${payload.failure.operatorActionLabel}.`
        : copy.messageFailed;
    case "SAVED_NOT_SENT":
      return copy.messageQueuedNotLive;
    case "QUEUED":
      return copy.messageQueued;
    case "DELIVERED":
      return es ? "Mensaje entregado." : "Message delivered.";
    case "SENT":
      return copy.messageSent;
    case "SUPPRESSED":
      return payload.error || copy.messageSuppressed;
    case "NOT_LIVE":
      return payload.error || copy.messageNotLive;
    default:
      return payload.error || (es ? "Estado de envío desconocido." : "Send status unknown.");
  }
}

function formatSmsStatus(status: NonNullable<TimelineEvent["status"]>, locale: string) {
  const es = locale.startsWith("es");
  const labels = {
    queued: es ? "En cola" : "Queued",
    sent: es ? "Enviado" : "Sent",
    delivered: es ? "Entregado" : "Delivered",
    failed: es ? "No enviado" : "Failed",
    read: es ? "Leído" : "Read",
    saved_not_sent: es ? "Guardado, no enviado" : "Saved, not sent",
    unconfirmed: es ? "Envío sin confirmar" : "Send unconfirmed",
  };
  return labels[status];
}

function isNearThreadBottom(element: HTMLDivElement | null): boolean {
  if (!element) return true;
  return element.scrollHeight - element.scrollTop - element.clientHeight < 120;
}

const emptyTimeline: TimelineEvent[] = [];

export default function UnifiedInbox({
  channels,
  orgId,
  internalUser,
  mobileMode = false,
  onboardingComplete,
  canManage,
  canAddLead,
  messagingReadinessCode,
  canComposeMessages,
  smsDisabledForWorkspace,
  endeavorCallbackReplies,
  practice = false,
  showDemo,
  initialLeadId = null,
  initialAttention = false,
  initialOpenContextEditor = false,
}: UnifiedInboxProps) {
  const locale = useLocale();
  const copy = getInboxCopy(locale);
  const composerNotice = practice
    ? (locale.startsWith("es") ? "Conversación de práctica. No se envían mensajes reales." : "Practice conversation. Replies stay in this tab. No SMS is sent.")
    : smsDisabledForWorkspace
    ? (locale.startsWith("es") ? "Este espacio no tiene SMS activado." : "Texting isn’t enabled for this workspace.")
    : getMessagingComposerNotice(locale, messagingReadinessCode);
  const workspaceMessagingNotice = smsDisabledForWorkspace ? (composerNotice ?? "") : getMessagingWorkspaceNotice(
    locale,
    messagingReadinessCode,
  );
  function withOrgQuery(path: string) {
    return buildWorkspaceHref(path, { orgId, mobile: mobileMode });
  }

  const isNarrow = useIsNarrow();
  const mobileControlsId = useId();
  const [mobileInboxPanel, setMobileInboxPanel] = useState<"search" | "filters" | null>(null);
  const mobileSearchButton = useRef<HTMLButtonElement>(null);
  const mobileFilterButton = useRef<HTMLButtonElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const replyFocusLeadRef = useRef<string | null>(null);
  const [view, setView] = useState<"list" | "thread">(
    initialLeadId ? "thread" : "list",
  );
  const [search, setSearch] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [pageBoundaries, setPageBoundaries] = useState<string[]>([]);
  const [pageMeta, setPageMeta] = useState<{ key: string; nextCursor: string | null } | null>(null);
  const [listRefresh, setListRefresh] = useState(0);
  const [lane, setLane] = useState<InboxLane>(initialAttention ? "attention" : "all");
  const [activityChannel, setActivityChannel] = useState<"all" | "call" | "sms">("all");
  const sentLane = lane === "sent";
  const boundary = pageBoundaries.at(-1);
  const listKey = JSON.stringify([orgId, sentLane, lane === "attention" || lane === "demo" ? lane : "normal", activityChannel, appliedSearch, boundary]);
  const searchPending = normalizeInboxListQuery(search) !== appliedSearch;

  const [updatingFollowUp, setUpdatingFollowUp] = useState(false);
  const [followUpError, setFollowUpError] = useState<string | null>(null);
  const [loadingList, setLoadingList] = useState(true);
  const [listFailure, setListFailure] = useState<{ key: string; message: string } | null>(null);
  const listError = listFailure?.key === listKey ? listFailure.message : null;
  const listPending = searchPending || (!listError && pageMeta?.key !== listKey);
  const nextCursor = !listPending && pageMeta?.key === listKey ? pageMeta.nextCursor : null;
  const es = locale.startsWith("es");
  const [conversations, setConversations] = useState<ConversationRow[]>([]);
  const [outboundMessages, setOutboundMessages] = useState<OutboundMessageRow[]>(
    [],
  );
  const [selectedLeadId, setSelectedLeadId] = useState<string | null>(
    initialLeadId,
  );

  const [loadingThread, setLoadingThread] = useState(false);
  const [threadError, setThreadError] = useState<string | null>(null);
  const threadKey = JSON.stringify([orgId, selectedLeadId]);
  const [loadedThread, setLoadedThread] = useState<{ key: string; lead: InboxLeadContext | null; events: TimelineEvent[] } | null>(null);
  const leadContext = loadedThread?.key === threadKey ? loadedThread.lead : null;
  const isDemoThread = leadContext?.isDemo === true || conversations.some(row => row.leadId === selectedLeadId && row.isDemo);
  const canSendInThread = Boolean(leadContext?.phoneE164 && (!practice || isPracticeNumber(leadContext.phoneE164)) && !isDemoThread && canManage && canComposeMessages);
  const demoLabel = es ? "Ejemplo" : "Demo";
  const serverEvents = loadedThread?.key === threadKey ? loadedThread.events : emptyTimeline;
  function setLeadContext(lead: InboxLeadContext | null) {
    setLoadedThread(current => ({ key: threadKey, lead, events: current?.key === threadKey ? current.events : [] }));
  }
  function setServerEvents(events: TimelineEvent[]) {
    setLoadedThread(current => ({ key: threadKey, events, lead: current?.key === threadKey ? current.lead : null }));
  }
  const activeOrgRef = useRef(orgId);
  const activeThreadKeyRef = useRef(threadKey);
  useEffect(() => {
    activeOrgRef.current = orgId;
    activeThreadKeyRef.current = threadKey;
  }, [orgId, threadKey]);
  const [pendingByThread, setPendingByThread] = useState<Record<string, TimelineEvent[]>>({});
  const pendingEvents = pendingByThread[threadKey] ?? emptyTimeline;
  function setPendingEvents(change: (current: TimelineEvent[]) => TimelineEvent[]) {
    setPendingByThread(current => ({ ...current, [threadKey]: change(current[threadKey] || []) }));
  }
  const practiceKey = "tiegui:practice:" + threadKey;
  useEffect(() => {
    if (!practice || !selectedLeadId) return;
    try {
      const stored = JSON.parse(sessionStorage.getItem(practiceKey) || "[]");
      if (!Array.isArray(stored) || !stored.length) return;
      const history = stored.slice(-40).filter((event) =>
        event?.leadId === selectedLeadId && event.type === "message" &&
        typeof event.id === "string" && event.id.startsWith("sample-") &&
        typeof event.body === "string" && Number.isFinite(Date.parse(event.createdAt)));
      setPendingByThread(current => ({ ...current, [threadKey]: history }));
    } catch {
      // Session storage may be disabled. In-memory practice still works.
    }
  }, [practice, practiceKey, selectedLeadId, threadKey]);
  const { draft, setDraft, sending, status: sendStatus, beginSend, finishSend } = useInboxComposer(threadKey);
  const [showContextDrawer, setShowContextDrawer] = useState(false);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const conversationScrollRef = useRef<HTMLDivElement | null>(null);
  const threadScrollRef = useRef<HTMLDivElement | null>(null);
  const mobileThreadHeaderRef = useRef<HTMLElement | null>(null);
  const threadReplyRef = useRef<HTMLDivElement | null>(null);
  const shouldStickThreadToBottomRef = useRef(true);
  const seenConversationAtRef = useRef<Record<string, string>>({});
  const initialContextRequestRef = useRef(Boolean(initialOpenContextEditor));
  const primedInitialThreadHistoryRef = useRef(false);
  const managedThreadHistoryRef = useRef(false);
  const closeContextDrawer = () => setShowContextDrawer(false);

  function buildCurrentInboxHistoryUrl(
    leadId: string | null,
    openContextEditor = false,
  ): string | null {
    if (typeof window === "undefined") {
      return null;
    }

    return buildInboxHistoryUrl({
      pathname: window.location.pathname,
      search: window.location.search,
      orgId,
      internalUser,
      leadId,
      openContextEditor,
    });
  }

  function replaceInboxHistoryUrl(
    leadId: string | null,
    openContextEditor = false,
  ) {
    const nextUrl = buildCurrentInboxHistoryUrl(leadId, openContextEditor);
    if (!nextUrl) return;
    window.history.replaceState({ tieguiInbox: true }, "", nextUrl);
  }

  function pushInboxThreadHistory(leadId: string) {
    const nextUrl = buildCurrentInboxHistoryUrl(leadId);
    if (!nextUrl) return;
    const currentUrl = `${window.location.pathname}${window.location.search}`;
    if (currentUrl === nextUrl) {
      return;
    }
    managedThreadHistoryRef.current = true;
    window.history.pushState({ tieguiInbox: true }, "", nextUrl);
  }

  function syncInboxViewFromLocation() {
    if (typeof window === "undefined") {
      return;
    }

    const params = new URLSearchParams(window.location.search);
    const urlLeadId = params.get("leadId");
    const openContextEditor = params.get("context") === "edit";
    initialContextRequestRef.current = openContextEditor;

    if (urlLeadId) {
      shouldStickThreadToBottomRef.current = true;
      setSelectedLeadId(urlLeadId);
      if (isNarrow) {
        setView("thread");
        setShowContextDrawer(openContextEditor);
      }
      return;
    }

    if (isNarrow) {
      managedThreadHistoryRef.current = false;
      setShowContextDrawer(false);
      setView("list");
      setSelectedLeadId(null);
    }
  }

  useEffect(() => {
    setFollowUpError(null);
  }, [selectedLeadId]);

  const events = useMemo(
    () => mergeInboxTimelineEvents(serverEvents, pendingEvents),
    [serverEvents, pendingEvents],
  );

  useEffect(() => {
    const query = normalizeInboxListQuery(search);
    if (query === appliedSearch) return;
    const timer = window.setTimeout(() => {
      setAppliedSearch(query);
      setPageBoundaries([]);
    }, 260);
    return () => window.clearTimeout(timer);
  }, [appliedSearch, search]);

  const filteredConversations = useMemo(() => {
    if (lane === "sent") return [];
    return conversations.filter((row) => matchesInboxLane(row, lane));
  }, [conversations, lane]);

  const filteredOutboundMessages = sentLane ? outboundMessages : [];

  const appliedPageKey = pageMeta?.key;
  useEffect(() => {
    if (appliedPageKey === listKey && conversationScrollRef.current) {
      conversationScrollRef.current.scrollTop = 0;
    }
  }, [appliedPageKey, listKey, lane]);

  function selectLane(nextLane: InboxLane) {
    if (isNarrow) {
      setMobileInboxPanel(null);
      mobileFilterButton.current?.focus();
    }
    if (nextLane === lane) return;
    setPageBoundaries([]);
    setLane(nextLane);
    const url = new URL(window.location.href);
    if (nextLane === "attention") url.searchParams.set("lane", "attention");
    else url.searchParams.delete("lane");
    window.history.replaceState(window.history.state, "", url);
  }

  const renderItems: RenderItem[] = useMemo(() => {
    if (!events.length) return [];
    const now = new Date();
    const output: RenderItem[] = [];
    let lastDayKey: string | null = null;
    for (const event of events) {
      const date = new Date(event.createdAt);
      const key = toDayKey(date);
      if (key !== lastDayKey) {
        output.push({
          kind: "day",
          id: `day-${key}`,
          label: formatDayLabel(date, locale, copy, now),
        });
        lastDayKey = key;
      }
      output.push({ kind: "event", id: event.id, event });
    }
    return output;
  }, [copy, events, locale]);

  const markConversationSeen = useCallback(
    (leadId: string, eventAt: string | null | undefined) => {
      if (!eventAt) return;
      const current = seenConversationAtRef.current[leadId];
      if (
        !current ||
        new Date(eventAt).getTime() > new Date(current).getTime()
      ) {
        seenConversationAtRef.current[leadId] = eventAt;
      }
    },
    [],
  );

  function applyConversationSeenState(
    rows: ConversationRow[],
  ): ConversationRow[] {
    return rows.map((row) => {
      const seenAt = seenConversationAtRef.current[row.leadId];
      if (!seenAt) return row;
      if (new Date(row.lastEventAt).getTime() > new Date(seenAt).getTime()) {
        return row;
      }
      return {
        ...row,
        unreadCount: 0,
      };
    });
  }

  const selectedFollowUp = conversations.find(row => row.leadId === selectedLeadId)?.followUp;
  const followUpLabel = (status: NonNullable<ConversationRow["followUp"]>["status"]) => {
    const es = locale.startsWith("es");
    return ({
      needs_callback: es ? "Necesita devolución de llamada" : "Needs callback",
      waiting_reply: es ? "Cliente espera respuesta" : "Customer waiting",
      replied: es ? "Respondido" : "Replied",
      handled: es ? "Resuelto" : "Handled",
      no_action: es ? "Sin acción pendiente" : "No action pending",
    })[status];
  };
  async function updateFollowUp() {
    if (!selectedLeadId || isDemoThread || !selectedFollowUp?.throughAt || updatingFollowUp) return;
    setUpdatingFollowUp(true);
    setFollowUpError(null);
    try {
      const response = await fetch(`/api/inbox/conversations/${encodeURIComponent(selectedLeadId)}/follow-up`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: selectedFollowUp.status === "handled" ? "reopen" : "handle", throughAt: selectedFollowUp.throughAt }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not update follow-up.");
      setListRefresh((value) => value + 1);
    } catch (error) {
      setFollowUpError(error instanceof Error ? error.message : "Could not update follow-up.");
    } finally { setUpdatingFollowUp(false); }
  }

  async function fetchConversations(signal?: AbortSignal) {
    const params = new URLSearchParams({ channel: activityChannel });
    if (lane === "attention" || lane === "demo") params.set("lane", lane);
    params.set("orgId", orgId);
    if (appliedSearch) params.set("q", appliedSearch);
    if (boundary) params.set("before", boundary);
    const query = `?${params.toString()}`;
    const response = await fetch(`/api/inbox/conversations${query}`, {
      method: "GET",
      headers: { "content-type": "application/json" },
      cache: "no-store",
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(20000)]) : AbortSignal.timeout(20000),
    });
    const payload = (await response.json().catch(() => null)) as {
      ok?: boolean;
      conversations?: ConversationRow[];
      nextCursor?: string | null;
      error?: string;
    } | null;
    if (!response.ok || !payload?.ok || !Array.isArray(payload.conversations)) {
      throw new Error(payload?.error || copy.errors.loadConversations);
    }
    return { conversations: payload.conversations, nextCursor: payload.nextCursor ?? null };
  }

  async function fetchOutboundMessages(signal?: AbortSignal) {
    const params = new URLSearchParams();
    params.set("orgId", orgId);
    if (appliedSearch) params.set("q", appliedSearch);
    if (boundary) params.set("before", boundary);
    const response = await fetch(`/api/inbox/outbound?${params.toString()}`, {
      method: "GET",
      headers: { "content-type": "application/json" },
      cache: "no-store",
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(20000)]) : AbortSignal.timeout(20000),
    });
    const payload = (await response.json().catch(() => null)) as {
      ok?: boolean;
      outboundMessages?: OutboundMessageRow[];
      nextCursor?: string | null;
      error?: string;
    } | null;
    if (
      !response.ok ||
      !payload?.ok ||
      !Array.isArray(payload.outboundMessages)
    ) {
      throw new Error(payload?.error || copy.errors.loadConversations);
    }
    return { outboundMessages: payload.outboundMessages, nextCursor: payload.nextCursor ?? null };
  }

  async function fetchThread(leadId: string, signal?: AbortSignal) {
    const query = `?orgId=${encodeURIComponent(orgId)}`;
    const response = await fetch(
      `/api/inbox/conversations/${encodeURIComponent(leadId)}/events${query}`,
      {
        method: "GET",
        headers: { "content-type": "application/json" },
        cache: "no-store",
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(20000)]) : AbortSignal.timeout(20000),
      },
    );
    const payload = (await response.json().catch(() => null)) as {
      ok?: boolean;
      lead?: InboxLeadContext;
      events?: TimelineEvent[];
      error?: string;
    } | null;
    if (
      !response.ok ||
      !payload?.ok ||
      !payload?.lead ||
      !Array.isArray(payload.events)
    ) {
      throw new Error(payload?.error || copy.errors.loadThread);
    }
    return { lead: payload.lead, events: payload.events };
  }

  useEffect(() => {
    let cancelled = false;

    async function load(signal: AbortSignal) {
      try {
        if (sentLane) {
          const data = await fetchOutboundMessages(signal);
          if (cancelled) return;
          setOutboundMessages(data.outboundMessages);
          setPageMeta({ key: listKey, nextCursor: data.nextCursor });
        } else {
          const data = await fetchConversations(signal);
          if (cancelled) return;
          setConversations(applyConversationSeenState(data.conversations));
          setPageMeta({ key: listKey, nextCursor: data.nextCursor });
        }
        setListFailure(null);
        setLoadingList(false);
      } catch (error) {
        if (cancelled) return;
        setListFailure({
          key: listKey,
          message: error instanceof Error ? error.message : copy.errors.loadConversations,
        });
        setLoadingList(false);
        throw error;
      }
    }

    // A historical page is a stable view; don't repeat a full-workspace query every few seconds.
    const controller = new AbortController();
    const stopPolling = boundary || appliedSearch
      ? (void load(controller.signal).catch(() => {}), () => controller.abort())
      : startInboxPolling(load, lane === "attention" ? 20000 : sentLane ? 12000 : 8000);
    return () => {
      cancelled = true;
      stopPolling();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listKey, listRefresh]);

  useEffect(() => {
    if (!selectedLeadId) {
      setLeadContext(null);
      setServerEvents([]);
      setThreadError(null);
      setLoadingThread(false);
      return;
    }

    const leadId = selectedLeadId;
    let cancelled = false;
    let firstLoad = true;

    setLeadContext(null);
    setServerEvents([]);

    async function load(signal: AbortSignal) {
      const showSpinner = firstLoad;
      try {
        setThreadError(null);
        if (showSpinner) {
          setLoadingThread(true);
        }
        const data = await fetchThread(leadId, signal);
        if (cancelled) return;
        markConversationSeen(
          leadId,
          data.events[data.events.length - 1]?.createdAt || null,
        );
        setLeadContext(data.lead);
        setServerEvents(data.events);
        setPendingEvents(current => current.filter(event => !data.events.some(server => server.id === event.id)));
        setConversations((current) =>
          current.map((row) =>
            row.leadId === leadId
              ? {
                  ...row,
                  contactName:
                    data.lead.contactName?.trim() ||
                    data.lead.businessName?.trim() ||
                    row.contactName,
                  phoneE164: data.lead.phoneE164,
                  status: data.lead.status,
                  priority: data.lead.priority,
                  nextFollowUpAt: data.lead.nextFollowUpAt,
                  manualFollowUpAt: data.lead.manualFollowUpAt,
                  potentialSpam: Boolean(data.lead.potentialSpam),
                  potentialSpamSignals: data.lead.potentialSpamSignals || [],
                  failedOutboundCount: data.lead.failedOutboundCount || 0,
                  unreadCount: 0,
                  atRisk: false,
                }
              : row,
          ),
        );
      } catch (error) {
        if (cancelled) return;
        setThreadError(
          error instanceof Error ? error.message : copy.errors.loadThread,
        );
        throw error;
      } finally {
        if (!cancelled) {
          if (showSpinner) {
            setLoadingThread(false);
          }
          firstLoad = false;
        }
      }
    }

    shouldStickThreadToBottomRef.current = true;
    const stopPolling = startInboxPolling(load, 3200);

    return () => {
      cancelled = true;
      stopPolling();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedLeadId, orgId]);

  useEffect(() => {
    if (isNarrow) return;
    const element = threadScrollRef.current;
    if (!element) return;

    const handleScroll = () => {
      shouldStickThreadToBottomRef.current = isNearThreadBottom(element);
    };

    handleScroll();
    element.addEventListener("scroll", handleScroll);
    return () => element.removeEventListener("scroll", handleScroll);
  }, [isNarrow]);

  useEffect(() => {
    if (isNarrow) return;
    const element = threadScrollRef.current;
    if (!element) return;
    if (!shouldStickThreadToBottomRef.current && renderItems.length > 0) return;
    element.scrollTop = element.scrollHeight;
  }, [isNarrow, renderItems.length, selectedLeadId]);

  useEffect(() => {
    if (!isNarrow || view !== "thread" || !selectedLeadId) return;
    // Opening a new thread may replace a list scrolled far down the page.
    // Polling must not take the reader away from an older message.
    mobileThreadHeaderRef.current?.scrollIntoView({ block: "start" });
  }, [isNarrow, view, selectedLeadId]);

  useEffect(() => {
    if (!isNarrow || !showContextDrawer) return;

    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      closeContextDrawer();
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isNarrow, showContextDrawer]);

  useEffect(() => {
    if (!isNarrow || !initialLeadId || primedInitialThreadHistoryRef.current) {
      return;
    }

    const params = new URLSearchParams(window.location.search);
    if (params.get("leadId") !== initialLeadId) {
      return;
    }

    primedInitialThreadHistoryRef.current = true;
    replaceInboxHistoryUrl(null);
    managedThreadHistoryRef.current = true;
    const threadUrl = buildCurrentInboxHistoryUrl(
      initialLeadId,
      initialOpenContextEditor,
    );
    if (threadUrl) {
      window.history.pushState({ tieguiInbox: true }, "", threadUrl);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialLeadId, initialOpenContextEditor, isNarrow]);

  useEffect(() => {
    if (!isNarrow) return;

    window.addEventListener("popstate", syncInboxViewFromLocation);
    return () => window.removeEventListener("popstate", syncInboxViewFromLocation);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isNarrow]);

  useEffect(() => {
    if (!isNarrow || !initialContextRequestRef.current) {
      return;
    }

    if (!selectedLeadId) {
      return;
    }

    if (initialLeadId && selectedLeadId !== initialLeadId) {
      initialContextRequestRef.current = false;
      return;
    }

    setShowContextDrawer(true);
    setView("thread");
    initialContextRequestRef.current = false;
  }, [initialLeadId, isNarrow, selectedLeadId]);

  async function handleSend() {
    if (!selectedLeadId || !canSendInThread) return;
    const attempt = beginSend(createClientMutationId);
    if (!attempt) return;
    const { body, idempotencyKey } = attempt;
    if (practice) {
      // Resolve locally before entering the delivery flow, including on storage errors.
      const date = Date.now();
      const outbound: TimelineEvent = {
        id:"sample-out-"+idempotencyKey, type:"message", channel:"sms", leadId:selectedLeadId,
        body, direction:"outbound", createdAt:new Date(date).toISOString(),
      };
      const reply: TimelineEvent = {
        ...outbound,id:"sample-in-"+idempotencyKey, body:sampleReply(body),
        direction:"inbound",createdAt:new Date(date+1).toISOString(),
      };
      const history = [...pendingEvents,outbound,reply].slice(-40);
      try {
        sessionStorage.setItem(practiceKey, JSON.stringify(history));
      } catch { /* In-memory only. */ }
      shouldStickThreadToBottomRef.current = true;
      setPendingEvents(() => history);
      setConversations(current => current.map(row => row.leadId === selectedLeadId ?
        {...row,lastEventAt:reply.createdAt,lastSnippet:reply.body || row.lastSnippet,unreadCount:0} : row));
      finishSend(attempt, locale.startsWith("es") ? "Respuesta simulada." : "Simulated reply. No SMS was sent.", true);
      return;
    }
    const optimisticId = `temp-${idempotencyKey}`;
    const now = new Date().toISOString();
    const optimisticEvent: TimelineEvent = {
      id: optimisticId,
      type: "message",
      channel: "sms",
      direction: "outbound",
      body,
      createdAt: now,
      leadId: selectedLeadId,
      meta: { optimistic: true },
    };

    setPendingEvents((current) => [...current.filter(event => event.id !== optimisticId), optimisticEvent]);
    shouldStickThreadToBottomRef.current = true;

    try {
      const response = await fetch("/api/inbox/send", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify({ leadId: selectedLeadId, body, idempotencyKey }),
        signal: AbortSignal.timeout(30000),
      });

      const payload = (await response.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        notice?: string;
        deliveryState?: SmsSendState;
        failure?: { operatorActionLabel?: string } | null;
        message?: {
          id: string;
          direction: "INBOUND" | "OUTBOUND";
          body: string;
          status: "QUEUED" | "SENT" | "DELIVERED" | "FAILED" | null;
          createdAt: string | Date;
        };
      } | null;

      if (!response.ok || !payload?.ok || !payload.message) {
        setPendingEvents((current) =>
          current.filter((event) => event.id !== optimisticId),
        );
        finishSend(
          attempt,
          payload?.error || payload?.notice || copy.errors.sendMessage,
          false,
          payload?.deliveryState !== "SUPPRESSED" && payload?.deliveryState !== "NOT_LIVE",
        );
        return;
      }

      const confirmedMessage = payload.message;
      const providerAccepted = payload.deliveryState === "QUEUED" ||
        payload.deliveryState === "SENT" || payload.deliveryState === "DELIVERED";
      const confirmedEvent: TimelineEvent = {
        id: confirmedMessage.id,
        leadId: selectedLeadId,
        type: "message",
        channel: "sms",
        direction:
          confirmedMessage.direction === "INBOUND" ? "inbound" : "outbound",
        body: confirmedMessage.body,
        status: payload.deliveryState
          ? (payload.deliveryState.toLowerCase() as TimelineEvent["status"])
          : "unconfirmed",
        createdAt: new Date(confirmedMessage.createdAt).toISOString(),
      };

      // Keep the acknowledged event with its originating thread until polling sees it.
      setPendingEvents((current) => mergeInboxTimelineEvents(
        current.filter(event => event.id !== optimisticId), [confirmedEvent],
      ));
      if (activeThreadKeyRef.current === attempt.threadKey) {
        markConversationSeen(selectedLeadId, confirmedEvent.createdAt);
      }
      if (providerAccepted && activeOrgRef.current === orgId) {
        setConversations((current) =>
          current.map((row) =>
            row.leadId === selectedLeadId && activityChannel !== "call"
              ? {
                  ...row,
                  lastEventAt: confirmedEvent.createdAt,
                  lastSnippet: confirmedEvent.body || row.lastSnippet,
                  lastChannel: "sms",
                  channels: {
                    ...row.channels,
                    sms: true,
                  },
                  unreadCount: 0,
                  atRisk: false,
                }
              : row,
          ),
        );
        setOutboundMessages((current) => [
          {
            id: confirmedMessage.id,
            leadId: selectedLeadId,
            contactName: leadTitle || leadContext?.phoneE164 || "",
            phoneE164: leadContext?.phoneE164 || "",
            toNumberE164: leadContext?.phoneE164 || "",
            body: confirmedMessage.body,
            bodyPreview: confirmedMessage.body,
            type: "MANUAL",
            status: confirmedMessage.status,
            providerMessageSid: null,
            createdAt: confirmedEvent.createdAt,
          },
          ...current.filter((row) => row.id !== confirmedMessage.id),
        ]);
      }
      const recordedInsteadOfSent = payload.deliveryState === "SAVED_NOT_SENT";
      finishSend(attempt, getSendStatusMessage(copy, locale, payload), providerAccepted || recordedInsteadOfSent, payload.deliveryState !== "FAILED");
    } catch {
      setPendingEvents((current) =>
        current.filter((event) => event.id !== optimisticId),
      );
      finishSend(attempt, locale.startsWith("es")
        ? "No pudimos confirmar el envío. Revisa el historial antes de enviar otro texto."
        : "We couldn’t confirm the send. Your draft is still here. Check the thread before sending a new text.", false);
    }
  }

  function handleSelectLead(nextLeadId: string, focusReply = false) {
    replyFocusLeadRef.current = focusReply ? nextLeadId : null;
    shouldStickThreadToBottomRef.current = true;
    setShowContextDrawer(false);
    const existingRow = conversations.find(
      (row) => row.leadId === nextLeadId,
    );
    markConversationSeen(nextLeadId, existingRow?.lastEventAt || null);
    setSelectedLeadId(nextLeadId);
    setConversations((current) =>
      current.map((row) =>
        row.leadId === nextLeadId
          ? {
              ...row,
              unreadCount: 0,
              atRisk: false,
            }
          : row,
      ),
    );
    if (isNarrow) {
      pushInboxThreadHistory(nextLeadId);
      setView("thread");
    }
  }

  function mobileRowAction(row: ConversationRow) {
    if (!isNarrow || row.isDemo || ["DNC", "NOT_INTERESTED"].includes(row.status) ||
        shouldRouteLeadToSpamReview({ potentialSpam: row.potentialSpam, failedOutboundCount: row.failedOutboundCount })) return undefined;

    if (row.phoneE164 && row.followUp?.status === "needs_callback" && /^\+[1-9]\d{6,14}$/.test(row.phoneE164)) {
      return { label: es ? "Llamar" : "Call", href: `tel:${row.phoneE164}` };
    }
    if (row.phoneE164 && row.followUp?.status === "waiting_reply" && canManage && canComposeMessages && !smsDisabledForWorkspace) {
      return { label: es ? "Responder" : "Reply", onClick: () => handleSelectLead(row.leadId, true) };
    }
    return undefined;
  }

  function handleBackToInboxList() {
    replyFocusLeadRef.current = null;
    closeContextDrawer();
    if (
      isNarrow &&
      managedThreadHistoryRef.current &&
      typeof window !== "undefined" &&
      new URLSearchParams(window.location.search).has("leadId")
    ) {
      window.history.back();
      return;
    }

    setView("list");
    setSelectedLeadId(null);
    replaceInboxHistoryUrl(null);
  }

  useEffect(() => {
    if (isNarrow && view === "list" && mobileInboxPanel === "search") {
      searchInputRef.current?.focus({ preventScroll: true });
    }
  }, [isNarrow, mobileInboxPanel, view]);

  useEffect(() => {
    if (!isNarrow || view !== "thread" || replyFocusLeadRef.current !== selectedLeadId ||
        !selectedLeadId || !leadContext || !composerRef.current || composerRef.current.disabled) return;
    replyFocusLeadRef.current = null;
    const composer = composerRef.current;
    composer.focus({ preventScroll: true });
    composer.scrollIntoView({ block: "center" });
  }, [isNarrow, view, selectedLeadId, leadContext]);

  function handleLeadContextSaved(nextLead: InboxLeadContext) {
    if (activeThreadKeyRef.current !== JSON.stringify([nextLead.orgId, nextLead.id])) return;
    if (lane === "attention") setListRefresh((value) => value + 1);
    setLeadContext(nextLead);
    setConversations((current) =>
      current.map((row) =>
        row.leadId === nextLead.id
          ? {
              ...row,
              contactName:
                nextLead.contactName?.trim() ||
                nextLead.businessName?.trim() ||
                nextLead.phoneE164 || (es ? "Cliente" : "Lead"),
              phoneE164: nextLead.phoneE164,
              status: nextLead.status,
              priority: nextLead.priority,
              nextFollowUpAt: nextLead.nextFollowUpAt,
              manualFollowUpAt: nextLead.manualFollowUpAt,
              potentialSpam: Boolean(nextLead.potentialSpam),
              potentialSpamSignals: nextLead.potentialSpamSignals || [],
              failedOutboundCount: nextLead.failedOutboundCount || 0,
            }
          : row,
      ),
    );
  }

  const hasConversations = conversations.length > 0;
  const emptyState = !listPending && !listError && !hasConversations && !selectedLeadId
    && !search.trim() && !boundary && lane === "all" && activityChannel === "all";
  const noSearchResults =
    !listPending &&
    (lane === "sent"
      ? filteredOutboundMessages.length === 0
      : filteredConversations.length === 0);

  const leadTitle =
    leadContext?.contactName?.trim() ||
    leadContext?.businessName?.trim() ||
    leadContext?.customer?.name?.trim() ||
    leadContext?.phoneE164 ||
    "";

  const jobHref = selectedLeadId
    ? withOrgQuery(`/app/jobs/${selectedLeadId}?tab=messages`)
    : withOrgQuery("/app/jobs");
  const calendarHref = selectedLeadId
    ? withOrgQuery(
        `/app/calendar?quickAction=schedule&leadId=${encodeURIComponent(selectedLeadId)}`,
      )
    : withOrgQuery("/app/calendar?quickAction=schedule");

  const emptyInbox = (
    <div className="portal-empty-state" style={{ marginTop: 12 }}>
      <strong>{canManage ? copy.emptyTitle : es ? "Aún no hay actividad." : "No activity yet."}</strong>
      {canManage && (
        <ul className="portal-empty-list">
          {canAddLead && <li>{copy.emptyBulletOne}</li>}
          <li>{copy.emptyBulletTwo}</li>
          <li>{copy.emptyBulletThree}</li>
        </ul>
      )}
      {(canAddLead || !onboardingComplete) && (
        <div className="portal-empty-actions">
          {canAddLead && (
            <Link className="btn primary" href={withOrgQuery("/app?quickAdd=1")}>
              {copy.addLead}
            </Link>
          )}
          {!onboardingComplete && (
            <Link className="btn secondary" href={withOrgQuery("/app/onboarding?step=1")}>
              {copy.finishOnboarding}
            </Link>
          )}
        </div>
      )}
    </div>
  );
  const inboxSearchInput = (
    <input
      ref={searchInputRef}
      type="search"
      onKeyDown={(event) => {
        if (isNarrow && (event.key === "Escape" || (event.key === "Enter" && !event.nativeEvent.isComposing))) {
          event.preventDefault();
          setMobileInboxPanel(null);
          mobileSearchButton.current?.focus();
        }
      }}
      inputMode="search"
      autoComplete="off"
      autoCapitalize="none"
      autoCorrect="off"
      spellCheck={false}
      enterKeyHint="search"
      className="unified-inbox-search"
      value={search}
      onChange={(event) => setSearch(event.target.value)}
      maxLength={80}
      placeholder={sentLane ? (es ? "Buscar mensajes enviados" : "Search sent texts") : copy.searchPlaceholder}
      aria-label={copy.searchAria}
    />
  );
  const inboxFilters = (
    <>
      {lane !== "sent" && (
        <label className="muted inbox-activity-type">
          <select
            aria-label={locale.startsWith("es") ? "Tipo de actividad" : "Activity type"}
            value={activityChannel}
            onChange={(event) => {
              setPageBoundaries([]);
              setActivityChannel(event.target.value as "all" | "call" | "sms");
            }}
          >
            <option value="all">{locale.startsWith("es") ? "Llamadas y mensajes" : "Calls & texts"}</option>
            <option value="call">{locale.startsWith("es") ? "Llamadas" : "Calls"}</option>
            <option value="sms">{locale.startsWith("es") ? "Mensajes" : "Texts"}</option>
          </select>
        </label>
      )}
      <div
        className={`inbox-filter-controls${showDemo ? " inbox-has-demo" : ""}`}
        role="group"
        aria-label={locale.startsWith("es") ? "Filtrar conversaciones" : "Filter conversations"}
      >
        <button
          className={`btn ${lane === "all" ? "primary" : "secondary"}`}
          type="button"
          aria-pressed={lane === "all"}
          onClick={() => selectLane("all")}
        >
          {copy.laneAll}
        </button>
        <button
          className={`btn ${lane === "attention" ? "primary" : "secondary"}`}
          type="button"
          aria-pressed={lane === "attention"}
          onClick={() => selectLane("attention")}
        >
          {copy.laneAttention}
        </button>
        <button
          className={`btn ${lane === "sent" ? "primary" : "secondary"}`}
          type="button"
          aria-pressed={lane === "sent"}
          onClick={() => selectLane("sent")}
        >
          {copy.laneSent}
        </button>
        <button
          className={`btn ${lane === "spam" ? "primary" : "secondary"}`}
          type="button"
          aria-pressed={lane === "spam"}
          onClick={() => selectLane("spam")}
        >
          {copy.laneSpam}
        </button>
        {showDemo ? <button className={`btn ${lane === "demo" ? "primary" : "secondary"}`}
          type="button" aria-pressed={lane === "demo"} onClick={() => selectLane("demo")}>{demoLabel}</button> : null}
      </div>
    </>
  );
  const laneLabel = { all: copy.laneAll, attention: copy.laneAttention, sent: copy.laneSent, spam: copy.laneSpam, demo: demoLabel }[lane];
  const channelLabel = activityChannel === "call" ? (es ? "Llamadas" : "Calls") : (es ? "Mensajes" : "Texts");
  const activeFilters = [lane !== "all" ? laneLabel : null, !sentLane && activityChannel !== "all" ? channelLabel : null].filter(Boolean).join(" · ");
  const searchLabel = es ? "Buscar" : "Search";
  const filterLabel = es ? "Filtrar" : "Filter";
  return (
    <section className="card inbox-card inbox-glass" data-workspace-no-fade>
      {!isNarrow ? <div className="inbox-card-head">
        <div className="stack-cell">
          <h1>{copy.title}</h1>
          {workspaceMessagingNotice ? (
            <p className="form-status inbox-workspace-notice">{workspaceMessagingNotice}</p>
          ) : null}
        </div>
        {channels}
        {!selectedLeadId && (
          <Link className="btn secondary" href={jobHref} prefetch={false}>
            {es ? "Ver leads" : "View leads"}
          </Link>
        )}
      </div> : null}

      {loadingList && !isNarrow ? (
        <p className="muted" style={{ marginTop: 12 }}>
          {copy.loadingInbox}
        </p>
      ) : emptyState && !isNarrow ? (
        emptyInbox
      ) : (
        <div className={`unified-inbox-shell ${isNarrow ? "narrow" : ""}`}>
          {(!isNarrow || view === "list") && (
            <section className="unified-inbox-panel unified-inbox-list">
              <header className="unified-inbox-panel-header">
                {isNarrow ? (
                  <>
                    <div className="inbox-mobile-toolbar">
                      <h1>{copy.title}</h1>
                      <button type="button" className="inbox-toolbar-action" ref={mobileSearchButton}
                        aria-expanded={mobileInboxPanel === "search"} aria-controls={`${mobileControlsId}-search`}
                        aria-label={search.trim() ? `${searchLabel}: ${search.trim()}` : searchLabel}
                        onClick={() => {
                          if (mobileInboxPanel === "search") {
                            setMobileInboxPanel(null);
                          } else {
                            // Focus within the tap, so iOS can open its native keyboard.
                            flushSync(() => setMobileInboxPanel("search"));
                            searchInputRef.current?.focus({ preventScroll: true });
                          }
                        }}>
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><circle cx="10.5" cy="10.5" r="5.5"/><path d="m15 15 5 5"/></svg>
                        <span>{searchLabel}</span>
                        {search.trim() ? <i className="inbox-toolbar-dot" aria-hidden="true" /> : null}
                      </button>
                      <button type="button" className="inbox-toolbar-action" ref={mobileFilterButton}
                        aria-expanded={mobileInboxPanel === "filters"} aria-controls={`${mobileControlsId}-filters`}
                        aria-label={activeFilters ? `${filterLabel}: ${activeFilters}` : filterLabel}
                        onClick={() => setMobileInboxPanel((current) => current === "filters" ? null : "filters")}>
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M3 7h18M3 12h18M3 17h18"/><path d="M7 4v6m9-1v6m-6-1v6" strokeWidth="3.1"/></svg>
                        <span>{activeFilters || filterLabel}</span>
                        {activeFilters ? <i className="inbox-toolbar-dot" aria-hidden="true" /> : null}
                      </button>
                    </div>
                    {channels}
                    <div className="inbox-mobile-disclosure" id={`${mobileControlsId}-search`} hidden={mobileInboxPanel !== "search"}>
                      {mobileInboxPanel === "search" ? (
                        <>
                          {inboxSearchInput}
                          {search ? <button className="inbox-toolbar-action" type="button" onClick={() => { setSearch(""); searchInputRef.current?.focus(); }}>{es ? "Borrar" : "Clear"}</button> : null}
                        </>
                      ) : null}
                    </div>
                    <div className="inbox-mobile-disclosure" id={`${mobileControlsId}-filters`} hidden={mobileInboxPanel !== "filters"}
                      onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); setMobileInboxPanel(null); mobileFilterButton.current?.focus(); } }}>
                      {mobileInboxPanel === "filters" ? <div className="inbox-glass-controls">{inboxFilters}</div> : null}
                    </div>
                    {workspaceMessagingNotice ? <p className="form-status inbox-workspace-notice">{workspaceMessagingNotice}</p> : null}
                  </>
                ) : (
                  <>
                    {inboxSearchInput}
                    <div className="inbox-glass-controls">
                      <div className="unified-inbox-panel-title">
                        <strong>{copy.conversations}</strong>
                        <span className="muted" aria-live="polite">
                          {!listPending && !listError ? (sentLane ? filteredOutboundMessages.length : filteredConversations.length) : "…"}
                          {!listPending && !listError && (es ? " en esta página" : " on this page")}
                        </span>
                      </div>
                      {inboxFilters}
                    </div>
                  </>
                )}
              </header>

              <div className="unified-inbox-panel-scroll" ref={conversationScrollRef} aria-busy={listPending}>
                {emptyState ? emptyInbox : listPending ? (
                  <p className="inbox-page-notice muted" role="status">{search.trim() ? (es ? "Buscando…" : "Searching…") : copy.loadingInbox}</p>
                ) : listError ? (
                  <div className="portal-empty-state" role="status">
                    <strong>{copy.inboxUnavailable}</strong>
                    <p className="muted">{listError}</p>
                    <button className="btn secondary" type="button" onClick={() => setListRefresh((count) => count + 1)}>{copy.retry}</button>
                  </div>
                ) : noSearchResults ? (
                  <div className="portal-empty-state" style={{ marginTop: 0 }}>
                    <strong>
                      {lane === "sent"
                        ? search.trim() ? (es ? "No hay mensajes enviados que coincidan." : "No sent texts match this search.") : copy.noSentResultsTitle
                        : search.trim()
                          ? copy.noSearchResultsTitle
                          : copy.noLaneResultsTitle}
                    </strong>
                    <p className="muted">
                      {lane === "sent"
                        ? search.trim() ? (es ? "Prueba otro nombre o texto." : "Try a different customer or message.") : copy.noSentResultsBody
                        : search.trim()
                          ? copy.noSearchResultsBody
                          : lane === "spam" && nextCursor ? (es ? "No hay coincidencias en esta página. Puedes revisar conversaciones anteriores." : "No matches on this page. You can check older conversations.") : copy.noLaneResultsBody}
                    </p>
                    <div className="portal-empty-actions">
                      <button
                        className="btn secondary"
                        type="button"
                        onClick={() => {
                          setSearch("");
                          setPageBoundaries([]);
                          setLane("all");
                          if (isNarrow) setMobileInboxPanel("search");
                          searchInputRef.current?.focus();
                        }}
                      >
                        {copy.clearSearch}
                      </button>
                    </div>
                  </div>
                ) : lane === "sent" ? (
                  <ul className="inbox-glass-rows">
                    {filteredOutboundMessages.map((message) => (
                      <InboxConversationRow
                        key={message.id}
                        name={message.contactName}
                        dateLabel={formatRelativeTimestamp(message.createdAt, locale, copy)}
                        dateTime={message.createdAt}
                        snippet={message.bodyPreview || message.body}
                        meta={`${formatLabel(message.type)} · SMS · ${message.toNumberE164}`}
                        signal={message.status ? {
                          label: formatSmsStatus(message.status.toLowerCase() as NonNullable<TimelineEvent["status"]>, locale),
                          tone: message.status === "FAILED" ? "warning" : "quiet",
                        } : null}
                        active={message.leadId === selectedLeadId}
                        onOpen={() => handleSelectLead(message.leadId)}
                      />
                    ))}
                  </ul>
                ) : (
                  <ul className="inbox-glass-rows">
                    {filteredConversations.map((row) => (
                      <InboxConversationRow
                        key={row.leadId}
                        name={row.contactName}
                        dateLabel={formatRelativeTimestamp(row.lastEventAt, locale, copy)}
                        dateTime={row.lastEventAt}
                        snippet={row.lastSnippet || copy.noMessagesYet}
                        unreadLabel={!row.isDemo && row.unreadCount > 0 ? (es ? `${row.unreadCount} sin leer` : `${row.unreadCount} unread`) : undefined}
                        signal={row.isDemo || lane === "demo" ? { label: demoLabel, tone: "quiet" } : inboxRowSignal({
                          lane,
                          followUp: row.followUp?.status,
                          overdue: isOverdue(row.nextFollowUpAt),
                          atRisk: row.atRisk,
                          potentialSpam: row.potentialSpam,
                          failedOutboundCount: row.failedOutboundCount,
                        }, {
                          callback: followUpLabel("needs_callback"),
                          waiting: followUpLabel("waiting_reply"),
                          overdue: row.manualFollowUpAt ? (es ? "Seguimiento pendiente" : "Follow-up due") : copy.overdue,
                          atRisk: copy.atRisk,
                          potentialSpam: copy.potentialSpam,
                          failedSms: copy.failedSms,
                        })}
                        action={mobileRowAction(row)}
                        active={row.leadId === selectedLeadId}
                        onOpen={() => handleSelectLead(row.leadId)}
                      />
                    ))}
                  </ul>
                )}
              </div>
              {pageBoundaries.length > 0 || nextCursor ? (
                <nav className="inbox-page-controls" aria-label={es ? "Páginas de conversaciones" : "Conversation pages"}>
                  <button className="btn secondary" type="button" disabled={pageBoundaries.length === 0 || listPending}
                    onClick={() => setPageBoundaries((current) => current.slice(0, -1))}>
                    {es ? "Más recientes" : "Newer"}
                  </button>
                  <span className="muted" role="status">{es ? "Página" : "Page"} {pageBoundaries.length + 1}</span>
                  <button className="btn secondary" type="button" disabled={!nextCursor || listPending}
                    onClick={() => { if (nextCursor) setPageBoundaries((current) => [...current, nextCursor]); }}>
                    {es ? "Anteriores" : "Older"}
                  </button>
                </nav>
              ) : null}
            </section>
          )}

          {(!isNarrow || view === "thread") && (
            <section className="unified-inbox-panel unified-inbox-thread">
              <header className="unified-inbox-panel-header thread-header" ref={mobileThreadHeaderRef}>
                {isNarrow ? (
                  <button
                    className="btn secondary inbox-back"
                    type="button"
                    onClick={handleBackToInboxList}
                  >
                    {copy.back}
                  </button>
                ) : null}

                <div className="thread-header-copy">
                  <strong>{leadTitle || copy.thread}</strong>
                  <span className="muted">{isDemoThread ? (es ? "Conversación de ejemplo" : "Sample conversation") : leadContext?.phoneE164 || ""}</span>
                  {!practice && !isDemoThread && selectedFollowUp && <span role="status">{followUpLabel(selectedFollowUp.status)}</span>}
                  {followUpError && <span role="alert">{followUpError}</span>}
                </div>

                <div className="thread-header-actions">
                  {isNarrow && renderItems.length > 0 ? (
                    <button
                      className="btn secondary"
                      type="button"
                      onClick={() => {
                        const reply = threadReplyRef.current;
                        reply?.focus({ preventScroll: true });
                        reply?.scrollIntoView({ block: "end" });
                      }}
                    >
                      {es ? "Ir a lo más reciente" : "Jump to latest"}
                    </button>
                  ) : null}
                  {!practice && !isDemoThread && canManage && selectedFollowUp?.throughAt && (
                    <button type="button" className="btn secondary" disabled={updatingFollowUp} onClick={updateFollowUp}>
                      {updatingFollowUp ? "…" : selectedFollowUp.status === "handled"
                        ? (locale.startsWith("es") ? "Deshacer" : "Undo handled")
                        : (locale.startsWith("es") ? "Marcar resuelto" : "Mark handled")}
                    </button>
                  )}
                  {leadContext?.customer?.id && practice ? (
                    <Link className="btn secondary" href={withOrgQuery("/app/customers/"+leadContext.customer.id)}>
                      {es ? "Perfil" : "Profile"}
                    </Link>
                  ) : !practice && !isDemoThread && leadContext?.phoneE164 ? (
                    <a
                      className="btn secondary"
                      href={`tel:${leadContext.phoneE164}`}
                      aria-label={copy.call}
                    >
                      {copy.call}
                    </a>
                  ) : null}
                  {isNarrow && canManage && !practice && !isDemoThread && !showDemo &&
                    leadContext && leadContext.id === selectedLeadId && !leadContext.isBlockedCaller &&
                    !leadContext.potentialSpam && !["DNC", "NOT_INTERESTED"].includes(leadContext.status) && (
                    <Link className="btn secondary" href={calendarHref} prefetch={false}>
                      {es ? "Programar" : "Schedule"}
                    </Link>
                  )}
                  {isNarrow ? (
                    <button
                      type="button"
                      className="btn secondary"
                      onClick={() => setShowContextDrawer(true)}
                      aria-label={copy.jobContext}
                    >
                      {copy.info}
                    </button>
                  ) : null}
                </div>
              </header>

              <div className="unified-thread-scroll" ref={threadScrollRef}>
                {loadingThread && renderItems.length === 0 ? (
                  <p className="muted">{copy.loadingThread}</p>
                ) : threadError && renderItems.length === 0 ? (
                  <p className="form-status">{threadError}</p>
                ) : renderItems.length === 0 ? (
                  <p className="muted">{copy.noMessagesYet}</p>
                ) : (
                  <>
                    {threadError ? (
                      <p className="form-status">{threadError}</p>
                    ) : null}
                    {renderItems.map((item) => {
                      if (item.kind === "day") {
                        return (
                          <div key={item.id} className="inbox-day-separator">
                            <span>{item.label}</span>
                          </div>
                        );
                      }

                      const event = item.event;
                      if (event.type === "call") {
                        return (
                          <div key={item.id} className="inbox-call-row">
                            <span className="inbox-call-pill">
                              {callRowLabel(event)}
                            </span>
                          </div>
                        );
                      }

                      if (event.type === "system") {
                        return (
                          <div key={item.id} className="inbox-call-row">
                            <span className="inbox-call-pill">
                              {event.body || copy.update}
                            </span>
                          </div>
                        );
                      }

                      const inbound = event.direction !== "outbound";
                      const timeLabel = formatMessageTime(
                        event.createdAt,
                        locale,
                      );
                      const statusLabel =
                        practice || isDemoThread ? (es ? " • Ejemplo" : " • Sample") : !inbound && event.status
                          ? ` • ${formatSmsStatus(event.status, locale)}`
                          : "";

                      return (
                        <div
                          key={item.id}
                          className={`message-row ${inbound ? "inbound" : "outbound"}`}
                        >
                          <div
                            className={`message-bubble ${inbound ? "inbound" : "outbound"}`}
                          >
                            <p>{event.body}</p>
                            <p className="message-meta">
                              {timeLabel}
                              {statusLabel}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                  </>
                )}
              </div>

              <div className="unified-thread-compose" ref={threadReplyRef} tabIndex={-1}>
                {endeavorCallbackReplies && canManage && selectedLeadId && leadContext?.phoneE164 && !isDemoThread ? (
                  <EndeavorCallbackReply key={selectedLeadId} leadId={selectedLeadId} />
                ) : null}
                {isDemoThread || !canSendInThread ? (
                  <p className="inbox-compose-notice" role="status">{isDemoThread
                    ? (es ? "Solo un ejemplo. No se envían mensajes." : "Demo only. No real texts were sent.")
                    : leadContext && !leadContext.phoneE164
                      ? (es ? "Agrega un número en los detalles para enviar mensajes." : "Add a phone number in Details to send texts.")
                      : leadContext ? composerNotice || copy.readOnlyBody : (es ? "Abre una conversación." : "Open a conversation.")}</p>
                ) : <>
                <div className="template-pills">
                  <button
                    type="button"
                    className="template-chip"
                    onClick={() =>
                      setDraft(
                        locale.startsWith("es")
                          ? "Cual es la direccion o la calle mas cercana?"
                          : "What’s the address (or closest cross-street)?",
                      )
                    }
                    disabled={sending || !canManage || !canComposeMessages}
                  >
                    {copy.askAddress}
                  </button>
                  <button
                    type="button"
                    className="template-chip"
                    onClick={() =>
                      setDraft(
                        locale.startsWith("es")
                          ? "Cuando buscas hacer esto: lo antes posible, esta semana, la proxima o solo cotizando?"
                          : "When are you looking to get this done — ASAP, this week, next week, or just getting a quote?",
                      )
                    }
                    disabled={sending || !canManage || !canComposeMessages}
                  >
                    {copy.askTimeframe}
                  </button>
                  <button
                    type="button"
                    className="template-chip"
                    onClick={() =>
                      setDraft(
                        locale.startsWith("es")
                          ? "Entendido; te contactamos en breve."
                          : "Got it — we’ll reach out shortly.",
                      )
                    }
                    disabled={sending || !canManage || !canComposeMessages}
                  >
                    {copy.acknowledge}
                  </button>
                </div>

                {composerNotice ? (
                  <p className="muted">{composerNotice}</p>
                ) : null}

                <textarea
                  ref={composerRef}
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  placeholder={copy.typeMessage}
                  rows={3}
                  maxLength={1600}
                  disabled={
                    !selectedLeadId || sending || !canManage || !canComposeMessages
                  }
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && !event.nativeEvent.isComposing) {
                      event.preventDefault();
                      void handleSend();
                    }
                  }}
                  aria-label={copy.messageComposer}
                />

                <div className="message-compose-actions">
                  <span className="muted">{draft.length}/1600{!isNarrow && (locale.startsWith("es") ? " · Ctrl/⌘ + Enter para enviar" : " · Ctrl/⌘ + Enter to send")}</span>
                  <button
                    className="btn primary"
                    type="button"
                    onClick={() => void handleSend()}
                    disabled={
                      !draft.trim() ||
                      sending ||
                      !selectedLeadId ||
                      !canManage ||
                      !canComposeMessages
                    }
                  >
                    {practice ? (sending ? (es ? "Guardando…" : "Saving…") : (es ? "Simular respuesta" : "Simulate reply")) : messagingReadinessCode === "SEND_DISABLED"
                      ? (sending ? (locale.startsWith("es") ? "Guardando…" : "Saving…") : (locale.startsWith("es") ? "Guardar sin enviar" : "Save without sending"))
                      : (sending ? (locale.startsWith("es") ? "Enviando…" : "Sending…") : copy.send)}
                  </button>
                </div>

                {!canManage ? (
                  <p className="muted">{copy.readOnlyBody}</p>
                ) : null}
                {sendStatus ? (
                  <p className="form-status" role="status" aria-live="polite">{sendStatus}</p>
                ) : null}
                </>}
              </div>
            </section>
          )}

          {!isNarrow && (
            <section className="unified-inbox-panel unified-inbox-context">
              <header className="unified-inbox-panel-header">
                <strong>{copy.context}</strong>
                {leadContext ? (
                  <span className="muted">
                    {formatLabel(leadContext.status)}
                  </span>
                ) : null}
              </header>

              <div className="unified-inbox-panel-scroll context-scroll">
                <InboxContextPanel
                  key={threadKey}
                  leadContext={leadContext}
                  canManage={canManage && !isDemoThread}
                  jobHref={jobHref}
                  calendarHref={calendarHref}
                  initialEditing={Boolean(
                    initialOpenContextEditor &&
                    initialLeadId &&
                    selectedLeadId === initialLeadId,
                  )}
                  onSaved={handleLeadContextSaved}
                />
              </div>
            </section>
          )}
        </div>
      )}

      {isNarrow && showContextDrawer ? (
        <div className="inbox-context-drawer">
          <button
            type="button"
            className="inbox-context-drawer-backdrop"
            aria-label={copy.jobContext}
            onClick={closeContextDrawer}
          />
          <div className="inbox-context-drawer-card">
            <div className="inbox-context-drawer-head">
              <strong>{copy.jobContext}</strong>
              <button
                className="btn secondary"
                type="button"
                onClick={closeContextDrawer}
              >
                {copy.close}
              </button>
            </div>

            <div className="inbox-context-drawer-body">
              <InboxContextPanel
                key={threadKey}
                leadContext={leadContext}
                canManage={canManage && !isDemoThread}
                jobHref={jobHref}
                calendarHref={calendarHref}
                initialEditing={Boolean(
                  initialOpenContextEditor &&
                  initialLeadId &&
                  selectedLeadId === initialLeadId,
                )}
                onSaved={handleLeadContextSaved}
              />
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
