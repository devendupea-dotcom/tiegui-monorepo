import Link from "next/link";
import type { listMetaAccounts } from "@/lib/meta-inbox-store";

type Account = NonNullable<
  Awaited<ReturnType<typeof listMetaAccounts>>
>[number];

export default function MetaInboxCard({
  accounts,
  configured,
  spanish,
  href,
}: {
  accounts: readonly Pick<
    Account,
    "active" | "channel" | "lastReceivedAt" | "replyMode"
  >[];
  configured: boolean;
  spanish: boolean;
  href: string;
}) {
  const active = accounts.filter((row) => row.active);
  const connected = active.length > 0;
  const received = active.some((row) => row.lastReceivedAt);
  const copy = spanish
    ? {
        title: "Bandeja de Meta Business Suite",
        linked: "Bandeja vinculada",
        unlinked: "Sin cuentas vinculadas",
        setup:
          "Pide a TieGui que verifique tu página de Facebook o cuenta profesional de Instagram. Las respuestas requieren autorización por separado. No compartas contraseñas.",
        paused:
          "La recepción de mensajes está en pausa. Pide a TieGui que revise la conexión.",
        waiting:
          "Aún no se ha recibido ningún mensaje. TieGui puede verificar la configuración en Meta.",
        replies: "Respuestas en TieGui",
        modes: {
          live: "Los propietarios y administradores pueden responder por escrito dentro de las 24 horas siguientes a un mensaje válido del cliente.",
          paused: "En revisión. Los envíos a clientes están en pausa.",
          practice:
            "Solo práctica. Las respuestas quedan en TieGui y no llegan al cliente.",
          disabled:
            "Desactivadas. Pide a TieGui que verifique la autorización del negocio y los permisos de Meta.",
        },
        open: "Abrir bandeja de Meta",
      }
    : {
        title: "Meta Business Suite inbox",
        linked: "Inbox linked",
        unlinked: "No accounts linked",
        setup:
          "Ask TieGui to verify your Facebook Page or Instagram professional account. Replies require separate approval. Never share passwords.",
        paused: "New messages are paused. Ask TieGui to review the connection.",
        waiting: "No messages received yet. TieGui can check setup in Meta.",
        replies: "In-app replies",
        modes: {
          live: "Owners and admins can send a manual text reply within 24 hours of an eligible customer message.",
          paused: "Paused for review. Customer replies are on hold.",
          practice:
            "Practice only. Replies stay in TieGui and never reach customers.",
          disabled:
            "Off. Ask TieGui to verify business authorization and Meta messaging permissions.",
        },
        open: "Open Meta inbox",
      };

  // Linked channels may have different permissions. Never infer a reply
  // window from the latest webhook receipt, which could also be an echo.
  const channelName = (row: Pick<Account, "channel">) =>
    row.channel === "FACEBOOK" ? "Messenger" : "Instagram";
  const labels = [...new Set(active.map(channelName))];
  const modes = new Map<Account["replyMode"], Set<string>>();
  for (const row of active) {
    const mode =
      !configured && row.replyMode === "live" ? "disabled" : row.replyMode;
    const names = modes.get(mode) ?? new Set<string>();
    names.add(channelName(row));
    modes.set(mode, names);
  }
  const guidance = !connected
    ? copy.setup
    : !configured
      ? copy.paused
      : !received
        ? copy.waiting
        : null;
  return (
    <article className="settings-integration-card" id="meta-inbox">
      <strong>{copy.title}</strong>
      <p
        className={`settings-integration-status ${connected && configured ? "connected" : "warning"}`}
      >
        {connected ? `${copy.linked} · ${labels.join(" + ")}` : copy.unlinked}
      </p>
      {guidance && <p className="muted">{guidance}</p>}
      {connected && <strong>{copy.replies}</strong>}
      {[...modes].map(([mode, names]) => (
        <p className="muted" key={mode}>
          {modes.size > 1 && <strong>{[...names].join(" + ")} · </strong>}
          {copy.modes[mode] ?? copy.modes.disabled}
        </p>
      ))}
      <Link className="btn secondary" href={href} prefetch={false}>
        {copy.open}
      </Link>
    </article>
  );
}
