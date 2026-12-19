import { createHash, randomUUID } from "node:crypto";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { isEndeavorTeamConversationEnabled, parseTeamMessage, teamMessageLimit, teamMessagePageSize, unseenTeamMessages } from "@/lib/buyer-team-conversation";
import { requireAppOrgActor, withOrgQuery } from "../../../_lib/portal-scope";
import styles from "./team-conversation.module.css";

async function requireTeamActor(orgId: string, projectId: string) {
  if (!isEndeavorTeamConversationEnabled(orgId)) notFound();
  const path = `/app/builder/projects/${encodeURIComponent(projectId)}`;
  const actor = await requireAppOrgActor(path, orgId);
  if (!actor.internalUser && !["OWNER", "ADMIN"].includes(actor.calendarAccessRole)) notFound();
  const project = await prisma.buyerProject.findFirst({
    where: { id: projectId, orgId, org: { portalVertical: "HOMEBUILDER" } },
    select: { id: true },
  });
  if (!project) notFound();
  const user = await prisma.user.findUnique({ where: { id: actor.id }, select: { name: true } });
  return { id: actor.id, name: user?.name?.trim() || "Team member", internalUser: actor.internalUser, path };
}

function returnToTeam(path: string, orgId: string, internalUser: boolean, result: string, focus = "team-conversation"): never {
  revalidatePath(path);
  revalidatePath("/app/builder");
  revalidatePath("/app/builder/workboard");
  redirect(withOrgQuery(`${path}?teamResult=${result}#${focus}`, orgId, internalUser));
}

async function postTeamMessage(orgId: string, projectId: string, form: FormData) {
  "use server";
  const actor = await requireTeamActor(orgId, projectId);
  const input = parseTeamMessage(form);
  if (!input) returnToTeam(actor.path, orgId, actor.internalUser, "invalid");
  if (input.replyToId && !await prisma.buyerTeamMessage.findUnique({
    where: { buyerProjectId_id: { buyerProjectId: projectId, id: input.replyToId } },
    select: { id: true },
  })) returnToTeam(actor.path, orgId, actor.internalUser, "reply-unavailable");
  const id = createHash("sha256").update(JSON.stringify([projectId, actor.id, input.requestId])).digest("hex");
  await prisma.buyerTeamMessage.createMany({
    data: { id, buyerProjectId: projectId, authorId: actor.id, authorName: actor.name, body: input.body, replyToId: input.replyToId },
    skipDuplicates: true,
  });
  returnToTeam(actor.path, orgId, actor.internalUser, "posted", `team-message-${id}`);
}

async function acknowledgeTeamMessage(orgId: string, projectId: string, messageId: string) {
  "use server";
  const actor = await requireTeamActor(orgId, projectId);
  const message = await prisma.buyerTeamMessage.findFirst({
    where: { id: messageId, buyerProjectId: projectId, authorId: { not: actor.id } },
    select: { id: true },
  });
  if (!message) notFound();
  await prisma.buyerTeamReceipt.createMany({
    data: { messageId: message.id, staffId: actor.id, staffName: actor.name },
    skipDuplicates: true,
  });
  returnToTeam(actor.path, orgId, actor.internalUser, "seen");
}

export default async function TeamConversation({ orgId, projectId, viewerId, internalUser, locale, pageParam, unseenOnly, result, nextStep, owner, due }: {
  orgId: string; projectId: string; viewerId: string; internalUser: boolean; locale: string;
  pageParam: unknown; unseenOnly: boolean; result: unknown; nextStep: string | null; owner: string | null; due: Date | null;
}) {
  const tr = (en: string, es: string) => locale === "es" ? es : en;
  const [total, unseen] = await Promise.all([
    prisma.buyerTeamMessage.count({ where: { buyerProjectId: projectId } }),
    prisma.buyerTeamMessage.count({ where: { buyerProjectId: projectId, ...unseenTeamMessages(viewerId) } }),
  ]);
  const pages = Math.max(1, Math.ceil((unseenOnly ? unseen : total) / teamMessagePageSize));
  const page = typeof pageParam === "string" && /^[1-9]\d{0,5}$/.test(pageParam) ? Math.min(Number(pageParam), pages) : 1;
  const messages = await prisma.buyerTeamMessage.findMany({
    where: { buyerProjectId: projectId, ...(unseenOnly ? unseenTeamMessages(viewerId) : {}) },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    skip: (page - 1) * teamMessagePageSize, take: teamMessagePageSize,
    select: { id: true, body: true, authorId: true, authorName: true, createdAt: true,
      replyTo: { select: { id: true, body: true, authorName: true } },
      receipts: { orderBy: { seenAt: "asc" }, select: { staffId: true, staffName: true, seenAt: true } },
    },
  });
  const date = (value: Date) => new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: "America/Los_Angeles" }).format(value);
  const pageHref = (p: number, filter = unseenOnly) => withOrgQuery(`/app/builder/projects/${encodeURIComponent(projectId)}?teamPage=${p}${filter ? "&teamView=unseen" : ""}#team-conversation`, orgId, internalUser);
  const post = postTeamMessage.bind(null, orgId, projectId);
  const compose = (label: string, replyToId?: string) => (
    <form className={styles.form} action={post}>
      <input type="hidden" name="requestId" value={randomUUID()} />
      {replyToId && <input type="hidden" name="replyToId" value={replyToId} />}
      <label>{label}<textarea name="message" required maxLength={teamMessageLimit} rows={3} /></label>
      <button className="btn primary" type="submit">{replyToId ? tr("Post reply", "Publicar respuesta") : tr("Post to team", "Publicar al equipo")}</button>
    </form>
  );
  return <section className={`card ${styles.panel}`} id="team-conversation" aria-labelledby="team-conversation-title">
    <header><h2 id="team-conversation-title">{tr("Team conversation", "Conversación del equipo")}</h2>
      <p>{tr("Staff only. The buyer cannot see this.", "Solo personal. El comprador no puede ver esto.")}</p>
      {unseen > 0 && <strong>{tr("Needs your attention", "Necesita tu atención")} · {unseen}</strong>}
    </header>
    <div className={styles.next}>
      <strong>{tr("Team next step", "Próximo paso del equipo")}</strong>
      <p>{nextStep || tr("No next step set yet.", "Todavía no hay un próximo paso.")}</p>
      {(owner || due) && <p className="muted">{[owner, due ? date(due) : null].filter(Boolean).join(" · ")}</p>}
      <Link href={withOrgQuery("/app/builder/workboard", orgId, internalUser)}>{tr("Manage next steps", "Gestionar próximos pasos")}</Link>
    </div>
    {result === "posted" && <p role="status">{tr("Posted to the team.", "Publicado al equipo.")}</p>}
    {result === "seen" && <p role="status">{tr("Marked as seen.", "Marcado como visto.")}</p>}
    {(result === "invalid" || result === "reply-unavailable") && <p role="alert">{tr("Couldn’t post that message. Open the conversation and try again.", "No se pudo publicar. Abre la conversación e inténtalo otra vez.")}</p>}
    {unseenOnly ? <Link href={pageHref(1, false)}>{tr("Show all team messages", "Mostrar todos los mensajes")}</Link> : unseen > 0 && <Link href={pageHref(1, true)}>{tr("Show unseen only", "Mostrar solo los no vistos")}</Link>}
    {pages > 1 && <nav className={styles.history} aria-label={tr("Team conversation pages", "Páginas de la conversación")}>
      {page < pages && <Link href={pageHref(page + 1)} className="btn secondary">{tr("Older messages", "Mensajes anteriores")}</Link>}
      {page > 1 && <Link href={pageHref(page - 1)} className="btn secondary">{tr("Newer messages", "Mensajes más recientes")}</Link>}
    </nav>}
    {messages.length === 0 ? <p className="muted">{unseenOnly ? tr("You’re caught up.", "Estás al día.") : tr("No team messages yet.", "Aún no hay mensajes del equipo.")}</p> : (
      <ol className={styles.thread} role="list" aria-label={tr("Team message history", "Historial de mensajes del equipo")}>
        {[...messages].reverse().map((message) => {
          const mine = message.authorId === viewerId;
          const seen = message.receipts.some(({ staffId }) => staffId === viewerId);
          return <li className={styles.message} data-side={mine ? "outgoing" : "incoming"} key={message.id} id={`team-message-${message.id}`}>
            <div className={styles.bubble}>
              <div className={styles.messageHeading}>
                <strong>{message.authorName}</strong>
                <time dateTime={message.createdAt.toISOString()}>{date(message.createdAt)}</time>
              </div>
              {message.replyTo && <blockquote>
                <strong>{tr("Reply to", "En respuesta a")} {message.replyTo.authorName}</strong>
                <p>{message.replyTo.body.slice(0, 120)}{message.replyTo.body.length > 120 ? "…" : ""}</p>
              </blockquote>}
              <p className={styles.body}>{message.body}</p>
            </div>
            {message.receipts.length > 0 && <ul className={styles.receipts}>{message.receipts.map((receipt) => <li key={receipt.staffId}>{tr("Seen by", "Visto por")} {receipt.staffName} · {date(receipt.seenAt)}</li>)}</ul>}
            <div className={styles.actions}>
              {!mine && !seen && <form action={acknowledgeTeamMessage.bind(null, orgId, projectId, message.id)}><button type="submit" className="btn secondary">{tr("Mark as seen", "Marcar como visto")}</button></form>}
              <details><summary className="btn secondary">{tr("Reply", "Responder")}</summary>
                {compose(tr("Write a reply", "Escribe una respuesta"), message.id)}
              </details>
            </div>
          </li>;
        })}
      </ol>
    )}
    {page === 1 && compose(tr("Write a team update", "Escribe una novedad para el equipo"))}
  </section>;
}
