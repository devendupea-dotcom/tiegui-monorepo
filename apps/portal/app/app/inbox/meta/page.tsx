import Link from "next/link";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import PendingSubmitButton from "@/components/forms/pending-submit-button";
import { ensureTimeZone } from "@/lib/calendar/dates";
import { getRequestLocale } from "@/lib/i18n";
import { markMetaRead, readMetaInbox } from "@/lib/meta-inbox-store";
import { prisma } from "@/lib/prisma";
import { buildWorkspaceHref } from "@/lib/workspace-tools";
import { getParam, requireAppOrgActor, resolveAppScope } from "../../_lib/portal-scope";
import { requireAppPageViewer } from "../../_lib/portal-viewer";
import { InboxChannels } from "./channels";
import {
  canRequestMeta,
  metaHref,
  metaPath,
  metaSettings,
  parseMetaView,
  type InboxChannel,
} from "./context";
import Refresh from "./refresh";
import ReplyComposer from "./reply-composer";
import { replyIdentity } from "./reply-state";
import styles from "./meta.module.css";

export const dynamic = "force-dynamic";

const provider = { FACEBOOK: "Messenger", INSTAGRAM: "Instagram" };

function ChannelIcon({ channel }: { channel: InboxChannel }) {
  return (
    <svg
      width="19"
      height="19"
      viewBox="0 0 24 24"
      fill="none"
      strokeWidth="1.8"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {channel === "FACEBOOK" ? (
        <>
          <path d="M5 18a9 9 0 1 1 4 2.5L4 22z" />
          <path d="m7 13 4-4 3 3 3-2" />
        </>
      ) : (
        <>
          <rect x="3" y="3" width="18" height="18" rx="5" />
          <circle cx="12" cy="12" r="4" />
          <circle cx="17" cy="7" r=".5" />
        </>
      )}
    </svg>
  );
}

function OpenBusinessSuite({ es, media = false }: { es: boolean; media?: boolean }) {
  return (
    <a
      href="https://business.facebook.com/latest/inbox/all"
      target="_blank"
      rel="noopener noreferrer"
      referrerPolicy="no-referrer"
      className={media ? styles.media : styles.secondary}
      aria-label={
        media ? (es ? "Ver archivos en Meta Business Suite" : "View media in Meta Business Suite") : undefined
      }
    >
      {media ? (es ? "Ver archivos" : "View media") : es ? "Abrir Business Suite" : "Open Business Suite"}
      <svg
        viewBox="0 0 18 18"
        width="16"
        height="16"
        stroke="currentColor"
        strokeWidth="1.7"
        fill="none"
        strokeLinecap="round"
        aria-hidden="true"
      >
        <path d="M5 13 14 4M5 4h9v9" />
      </svg>
    </a>
  );
}

function messageText(kind: string, body: string, es: boolean) {
  if (kind === "DELETED") return es ? "Mensaje eliminado" : "Message removed";
  if (kind === "TEXT") return body;
  if (kind === "SHARE" || kind === "ATTACHMENT") {
    const label =
      kind === "SHARE"
        ? es
          ? "Contenido compartido en Business Suite"
          : "Shared content in Business Suite"
        : es
          ? "Archivo adjunto en Business Suite"
          : "Attachment in Business Suite";
    return [body, label].filter(Boolean).join("\n");
  }
  return es ? "Consulta este mensaje en Business Suite." : "View this message in Business Suite.";
}

export default async function MetaInboxPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const { orgId } = await resolveAppScope({
    nextPath: metaPath,
    requestedOrgId: getParam(query.orgId),
  });
  const viewer = await requireAppPageViewer({ nextPath: metaPath, orgId });
  const view = parseMetaView(orgId, query);
  const back = buildWorkspaceHref("/app/inbox", view);
  if (viewer.orgId !== orgId || !canRequestMeta(viewer)) redirect(back);

  const [inbox, locale] = await Promise.all([
    readMetaInbox(
      { id: viewer.id, orgId },
      { threadId: view.threadId, page: view.page, channel: view.channel },
    ),
    getRequestLocale(),
  ]);
  if (!inbox) redirect(back);
  const es = locale === "es";
  if (!inbox.connected) {
    return (
      <section className={styles.empty}>
        <h1>{es ? "Bandeja de Meta desconectada" : "Meta inbox disconnected"}</h1>
        <p>
          {es
            ? "Revisa la conexión de Messenger e Instagram en Configuración."
            : "Check your Messenger and Instagram connection in Settings."}
        </p>
        <Link prefetch={false} className={styles.primary} href={buildWorkspaceHref(metaSettings, view)}>
          {es ? "Ver configuración" : "View settings"}
        </Link>
        <Link prefetch={false} className={styles.secondary} href={back}>
          {es ? "Volver a la bandeja" : "Back to Inbox"}
        </Link>
      </section>
    );
  }

  const settings = await prisma.orgDashboardConfig.findUnique({
    where: { orgId },
    select: { calendarTimezone: true },
  });
  const timeZone = ensureTimeZone(settings?.calendarTimezone);
  const full = new Intl.DateTimeFormat(locale, {
    timeZone,
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
  const short = new Intl.DateTimeFormat(locale, { timeZone, month: "short", day: "numeric" });
  const list = { ...view, threadId: undefined };
  const { selected, guide, reply } = inbox;
  const viewerId = viewer.id;
  const id = selected?.id;
  const version = selected?.version;
  const hasMedia = inbox.messages.some((message) =>
    ["ATTACHMENT", "SHARE", "UNSUPPORTED"].includes(message.kind),
  );
  const replyTarget =
    selected && reply
      ? {
          actorId: viewerId,
          orgId,
          threadId: selected.id,
          version: selected.version,
          mode: reply.mode,
          maxBytes: reply.maxBytes,
          expiresAt: reply.expiresAt?.getTime() ?? null,
        }
      : null;

  async function markRead() {
    "use server";
    const actor = await requireAppOrgActor(metaPath, orgId);
    if (actor.orgId !== orgId || actor.id !== viewerId || !canRequestMeta(actor) || !id || version == null) {
      redirect(back);
    }
    // This changes the shared TieGui badge only. Never infer read state from
    // navigation or prefetch, and never clear a message newer than this view.
    const saved = await markMetaRead({ id: actor.id, orgId }, id, version).catch(() => false);
    revalidatePath("/app/inbox");
    revalidatePath(metaPath);
    redirect(metaHref(view, !saved));
  }

  return (
    <section
      className={styles.root}
      data-phone={view.mobile}
      data-thread={Boolean(selected)}
      data-workspace-no-fade
    >
      <header className={styles.header}>
        <h1>{es ? "Bandeja de Meta" : "Meta inbox"}</h1>
        <Refresh es={es} />
        <InboxChannels orgId={orgId} mobile={view.mobile} es={es} meta unread={inbox.unread} />
      </header>
      <div className={styles.panels}>
        <section className={styles.list} aria-label={es ? "Conversaciones" : "Conversations"}>
          <nav className={styles.filters} aria-label={es ? "Canal de Meta" : "Meta channel"}>
            {([undefined, "FACEBOOK", "INSTAGRAM"] as const).map((channel) => (
              <Link
                key={channel ?? "all"}
                href={metaHref({ ...list, channel, page: 1 })}
                prefetch={false}
                aria-current={channel === view.channel ? "page" : undefined}
              >
                {channel ? provider[channel] : es ? "Todas" : "All"}
              </Link>
            ))}
          </nav>
          {view.threadId && !selected && (
            <p role="status" className={styles.warning}>
              {es ? "Conversación no disponible." : "Conversation unavailable."}
            </p>
          )}
          <div className={styles.rows}>
            {inbox.threads.length ? (
              <ul>
                {inbox.threads.map((thread) => (
                  <li key={thread.id}>
                    <Link
                      className={styles.row}
                      prefetch={false}
                      href={metaHref({ ...list, threadId: thread.id })}
                      aria-current={selected?.id === thread.id ? "page" : undefined}
                    >
                      <span className={styles.icon} data-channel={thread.channel}>
                        <ChannelIcon channel={thread.channel} />
                      </span>
                      <span className={styles.summary}>
                        <span className={styles.name}>
                          <strong dir="auto">{thread.participantLabel}</strong>
                          <time dateTime={thread.lastAt.toISOString()} title={full.format(thread.lastAt)}>
                            {short.format(thread.lastAt)}
                          </time>
                        </span>
                        <span className={styles.subtle}>
                          <bdi>{thread.accountLabel}</bdi>
                        </span>
                        <span className={styles.preview}>
                          <span dir="auto">{thread.preview}</span>
                          {thread.unread > 0 && (
                            <span
                              className={styles.badge}
                              aria-label={es ? `${thread.unread} sin leer` : `${thread.unread} unread`}
                            >
                              {thread.unread}
                            </span>
                          )}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <div className={styles.empty}>
                <strong>{es ? "Sin conversaciones" : "No conversations here"}</strong>
                <p>
                  {es
                    ? "Aquí aparecen los mensajes recibidos desde que se conectó la cuenta."
                    : "Only messages received since the account was connected appear here."}
                </p>
                {!guide?.paused && <OpenBusinessSuite es={es} />}
              </div>
            )}
          </div>
          {(view.page > 1 || inbox.hasMore) && (
            <nav
              className={styles.pages}
              aria-label={es ? "Páginas de conversaciones" : "Conversation pages"}
            >
              {view.page > 1 && (
                <Link prefetch={false} href={metaHref({ ...list, page: view.page - 1 })}>
                  {es ? "Anterior" : "Previous"}
                </Link>
              )}
              <span>
                {es ? "Página" : "Page"} {view.page}
              </span>
              {inbox.hasMore && view.page < 100000 && (
                <Link prefetch={false} href={metaHref({ ...list, page: view.page + 1 })}>
                  {es ? "Siguiente" : "Next"}
                </Link>
              )}
            </nav>
          )}
        </section>
        {selected ? (
          <article className={styles.conversation} aria-label={selected.participantLabel}>
            <header className={styles.contact}>
              <Link
                className={styles.return}
                prefetch={false}
                href={metaHref(list)}
                aria-label={es ? "Volver a conversaciones" : "Back to conversations"}
              >
                <span aria-hidden="true">←</span>
              </Link>
              <span className={styles.icon} data-channel={selected.channel}>
                <ChannelIcon channel={selected.channel} />
              </span>
              <div>
                <h2 dir="auto">{selected.participantLabel}</h2>
                <p>
                  <bdi>{selected.accountLabel}</bdi>
                </p>
              </div>
            </header>
            {query.review === "1" && selected.unread > 0 && (
              <p role="alert" className={styles.warning}>
                {es
                  ? "No se pudo marcar como leída. Revisa los mensajes nuevos e intenta de nuevo."
                  : "Couldn’t mark this conversation as read. Check for new messages and try again."}
              </p>
            )}
            <div
              key={selected.id}
              className={styles.history}
              tabIndex={0}
              role="region"
              aria-label={es ? "Historial" : "Message history"}
            >
              <ol>
                {inbox.messages.length === 100 && (
                  <li className={styles.limit}>
                    {es ? "Se muestran los últimos 100 mensajes." : "Showing the most recent 100 messages."}
                  </li>
                )}
                {inbox.messages.map((message) => (
                  <li key={message.id} className={styles.message} data-echo={message.echo}>
                    <span className={styles.author}>
                      {message.echo ? (es ? "Tu empresa" : "Your business") : selected.participantLabel}
                      {message.echo && message.status === "simulated" && (
                        <span className={styles.receipt}>
                          {es ? "Respuesta de práctica" : "Practice reply"}
                        </span>
                      )}
                      {message.echo && message.status === "accepted" && (
                        <span className={styles.receipt}>
                          {es ? "Aceptada por Meta" : "Accepted by Meta"}
                        </span>
                      )}
                    </span>
                    <p dir="auto">{messageText(message.kind, message.body, es)}</p>
                    <time dateTime={message.occurredAt.toISOString()}>{full.format(message.occurredAt)}</time>
                  </li>
                ))}
              </ol>
            </div>
            <footer className={styles.footer}>
              <div className={styles.actions}>
                {selected.unread > 0 ? (
                  <form action={markRead}>
                    <PendingSubmitButton
                      className={styles.markRead}
                      title={
                        es
                          ? "Solo actualiza la bandeja del equipo en TieGui"
                          : "Only updates your team’s TieGui inbox"
                      }
                    >
                      {es ? "Marcar como leída" : "Mark as read"} · {selected.unread}
                    </PendingSubmitButton>
                  </form>
                ) : (
                  <span role="status" className={styles.read}>
                    {es ? "Leída en TieGui" : "Read in TieGui"}
                  </span>
                )}
                {hasMedia && !guide?.paused && <OpenBusinessSuite es={es} media />}
                {guide && (guide.checklist || guide.approvedAnswer) && (
                  <details className={styles.guide} key={selected.id}>
                    <summary>{es ? "Guía privada" : "Team guidance"}</summary>
                    <div>
                      {guide.approvedAnswer && (
                        <p>
                          <b>{es ? "Respuesta aprobada para revisar" : "Approved answer for review"}</b> ·{" "}
                          {guide.approvedAnswer}
                        </p>
                      )}
                      {guide.checklist && (
                        <p>
                          <b>{es ? "Nota privada del equipo" : "Private team checklist"}</b> ·{" "}
                          {guide.checklist}
                        </p>
                      )}
                    </div>
                  </details>
                )}
              </div>
              {replyTarget ? (
                <ReplyComposer
                  key={replyIdentity(replyTarget)}
                  target={replyTarget}
                  participant={selected.participantLabel}
                  es={es}
                  livePaused={!!guide?.paused}
                  deadline={reply?.expiresAt ? full.format(reply.expiresAt) : null}
                />
              ) : (
                <p className={styles.warning}>
                  {guide?.paused
                    ? es
                      ? "Mensajes en pausa · Solo revisión interna"
                      : "Messaging paused · Internal review only"
                    : es
                      ? "Respuestas no disponibles."
                      : "Replies unavailable."}
                </p>
              )}
            </footer>
          </article>
        ) : (
          <div className={styles.placeholder}>
            <span className={styles.icon}>
              <ChannelIcon channel="FACEBOOK" />
            </span>
            <h2>{es ? "Elige una conversación" : "Choose a conversation"}</h2>
            <p>
              {es
                ? "Abre una conversación de Messenger o Instagram para leer mensajes y ver las opciones de respuesta."
                : "Open a Messenger or Instagram conversation to read messages and see reply options."}
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
