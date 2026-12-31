import Link from "next/link";
import { revalidatePath } from "next/cache";
import { notFound, redirect } from "next/navigation";
import PendingSubmitButton from "@/components/forms/pending-submit-button";
import { formatDateTime } from "@/lib/hq";
import {
  configureMetaAccount,
  listMetaAccounts,
  metaInboxConfigured,
} from "@/lib/meta-inbox-store";
import { prisma } from "@/lib/prisma";
import { requireInternalUser } from "@/lib/session";
import styles from "../../../hq.module.css";
import {
  isWorkspaceId,
  readConnectionChange,
  type ConnectionTarget,
} from "./connection";
import css from "./connection.module.css";

export const dynamic = "force-dynamic";

const replies = {
  live: {
    label: "Live for eligible conversations",
    detail:
      "Owners and admins can send a manual text reply in TieGui within 24 hours of an eligible customer message. Check each conversation before sending.",
  },
  practice: {
    label: "Practice only",
    detail:
      "Replies stay in this practice workspace. No message goes to Meta or a customer.",
  },
  paused: {
    label: "Paused for review",
    detail:
      "Keep customer replies on hold until the business review is complete. Changing the incoming route cannot lift this hold.",
  },
  disabled: {
    label: "Off",
    detail:
      "Verify separate business authorization, Meta messaging permissions and server setup for this account before enabling live replies.",
  },
};

async function requireConnectionScope(orgId: string) {
  const user = await requireInternalUser("/hq/businesses");
  if (!user.id || user.role !== "INTERNAL" || !isWorkspaceId(orgId)) notFound();
  const org = await prisma.organization.findUnique({
    where: { id: orgId },
    select: { id: true, name: true },
  });
  if (!org || org.id !== orgId) notFound();
  const actor = { id: user.id, orgId: org.id };
  const accounts = await listMetaAccounts(actor);
  if (!accounts) notFound();
  return { actor, accounts, org, path: `/hq/businesses/${org.id}/meta-inbox` };
}

async function saveConnection(
  orgId: string,
  target: ConnectionTarget,
  form: FormData,
) {
  "use server";

  const { actor, accounts, path } = await requireConnectionScope(orgId);
  const input = readConnectionChange(target, form, accounts);
  if (!input || (input.action === "link" && !metaInboxConfigured()))
    redirect(`${path}?error=invalid#meta-feedback`);
  const saved = await configureMetaAccount(actor, input).catch(() => false);
  if (!saved) redirect(`${path}?error=failed#meta-feedback`);
  revalidatePath(path);
  revalidatePath("/app/settings");
  revalidatePath("/app/inbox");
  revalidatePath("/app/inbox/meta");
  redirect(`${path}#meta-accounts`);
}

function PermissionCheck({ children }: { children: React.ReactNode }) {
  return (
    <label className={css.check}>
      <input type="checkbox" name="authorized" value="yes" required />
      <span>{children}</span>
    </label>
  );
}

export default async function MetaInboxSetup({
  params,
  searchParams,
}: {
  params: Promise<{ orgId: string }>;
  searchParams: Promise<{ error?: string | string[] }>;
}) {
  const { org, accounts } = await requireConnectionScope((await params).orgId);
  const { error } = await searchParams;
  const configured = metaInboxConfigured();
  const active = accounts.filter((row) => row.active).length;
  return (
    <>
      <section className={styles.panel}>
        <Link href={`/hq/businesses/${org.id}`}>← {org.name}</Link>
        <div className={styles.sectionHead}>
          <h1>Meta Business Suite inbox</h1>
          <strong>
            {configured ? "TieGui webhook enabled" : "TieGui webhook off"}
          </strong>
        </div>
        <p>
          Route new Messenger and Instagram messages to {org.name}. Linking an
          account sets the incoming route. In-app replies require separate
          approval for each business and account.
        </p>
        <p className={styles.meta}>
          {configured
            ? "A link records the destination in TieGui. Confirm delivery after Meta setup."
            : "Messages cannot arrive until the server webhook is configured and enabled."}
        </p>
        <details className={styles.tools}>
          <summary>Incoming messages and reply permissions</summary>
          <ol className={css.setup}>
            <li>
              Document the owner’s permission and verify the Facebook Page or
              Instagram professional account belongs to this business.
            </li>
            <li>
              Complete Meta App Review and obtain Advanced Access for customer
              messages.
            </li>
            <li>
              Configure the HTTPS callback on the portal domain at{" "}
              <code>/api/webhooks/meta/inbox</code>. Keep credentials in the
              server configuration.
            </li>
            <li>
              Subscribe the approved account to <code>messages</code> in Meta,
              then check the receipt time below using an authorized test
              message.
            </li>
            <li>
              For live replies, confirm the owner’s separate written approval
              and Meta messaging permissions for this Page or Instagram account.
              Verify incoming delivery first. On the server, authorize the Page
              access token for this exact business, Page and channel. Only
              workspace owners and admins can send replies.
            </li>
          </ol>
          <a
            className="table-link"
            href="https://developers.facebook.com/documentation/business-messaging/messenger-platform/webhooks"
            target="_blank"
            rel="noreferrer"
          >
            Meta’s webhook guide ↗
          </a>
        </details>
        {error && (
          <p className="muted" role="alert" id="meta-feedback">
            {error === "invalid"
              ? "Check the account details and permission. Use the existing entry to restore a disconnected account."
              : "Could not save this change. Verify the account and workspace, then review the latest links before trying again."}
          </p>
        )}
      </section>
      <div className={styles.split}>
        <section className={styles.panel} id="meta-accounts">
          <div className={styles.sectionHead}>
            <h2>Accounts for {org.name}</h2>
            <strong>{active} linked</strong>
          </div>
          {!accounts.length && (
            <p>
              No accounts yet. Link each approved Page or Instagram account
              separately.
            </p>
          )}
          <div className={css.list}>
            {accounts.map((row) => {
              const action = row.active ? "Disconnect" : "Restore";
              const reply =
                !configured && row.replyMode === "live"
                  ? replies.disabled
                  : (replies[row.replyMode] ?? replies.disabled);
              const target: ConnectionTarget = {
                operation: row.active ? "disconnect" : "restore",
                id: row.id,
                version: row.linkedAt.toISOString(),
              };
              return (
                <article key={row.id} className={css.item}>
                  <div className={styles.sectionHead}>
                    <h3>{row.label}</h3>
                    <strong>
                      {row.active ? "Inbox linked" : "Disconnected"}
                    </strong>
                  </div>
                  <p>
                    {row.channel === "FACEBOOK" ? "Facebook Page" : "Instagram"}{" "}
                    · {row.accountId}
                  </p>
                  <p className={styles.meta}>
                    {row.lastReceivedAt
                      ? `Last received ${formatDateTime(row.lastReceivedAt, { timeZone: "UTC" })} UTC`
                      : "No messages received yet"}
                  </p>
                  {row.active && (
                    <div className={css.reply}>
                      <strong>In-app replies · {reply.label}</strong>
                      <p className={styles.meta}>{reply.detail}</p>
                    </div>
                  )}
                  {(row.active || configured) && (
                    <details className={styles.tools}>
                      <summary>
                        {action} {row.label}
                      </summary>
                      <form
                        action={saveConnection.bind(null, org.id, target)}
                        className={css.confirmation}
                      >
                        <p className={styles.meta}>
                          {row.active
                            ? "Disconnecting stops incoming messages and in-app replies for this account. Manage the separate subscription in Meta."
                            : "Restore incoming messages to this workspace. The separate reply permissions and any business review hold still apply."}
                        </p>
                        <PermissionCheck>
                          I have documented permission to {action.toLowerCase()}{" "}
                          {row.label} for {org.name}.
                        </PermissionCheck>
                        <PendingSubmitButton className={styles.action}>
                          {action} account
                        </PendingSubmitButton>
                      </form>
                    </details>
                  )}
                </article>
              );
            })}
          </div>
        </section>
        <section className={styles.panel}>
          <h2>Link an account</h2>
          <p className={styles.meta}>
            Check the business and ID carefully. An account stays assigned to
            this workspace even after disconnection.
          </p>
          {configured ? (
            <form
              action={saveConnection.bind(null, org.id, { operation: "link" })}
              className={css.fields}
            >
              <label>
                Channel
                <select name="channel" defaultValue="" required>
                  <option value="" disabled>
                    Choose a channel
                  </option>
                  <option value="FACEBOOK">Facebook Page · Messenger</option>
                  <option value="INSTAGRAM">
                    Instagram professional account
                  </option>
                </select>
              </label>
              <label>
                Page or Instagram account ID
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  name="accountId"
                  pattern="[1-9][0-9]{0,31}"
                  maxLength={32}
                  required
                />
              </label>
              <label>
                Display name
                <input
                  type="text"
                  name="label"
                  autoComplete="off"
                  maxLength={80}
                  required
                />
              </label>
              <p className={styles.meta}>
                Use the Page ID or Instagram professional account ID. Never
                enter passwords or access tokens.
              </p>
              <PermissionCheck>
                I verified this account belongs to {org.name} and documented the
                owner’s permission to route messages here.
              </PermissionCheck>
              <PendingSubmitButton
                className={`${styles.action} ${styles.primary}`}
              >
                Link account
              </PendingSubmitButton>
            </form>
          ) : (
            <p>
              Enable the TieGui webhook to link or restore an account. You can
              still disconnect an existing account.
            </p>
          )}
        </section>
      </div>
    </>
  );
}
