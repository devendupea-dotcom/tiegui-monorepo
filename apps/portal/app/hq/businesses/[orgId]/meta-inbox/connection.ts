import type {
  configureMetaAccount,
  listMetaAccounts,
} from "@/lib/meta-inbox-store";

type Account = NonNullable<
  Awaited<ReturnType<typeof listMetaAccounts>>
>[number];
type Change = Parameters<typeof configureMetaAccount>[1];
export type ConnectionTarget =
  | { operation: "link" }
  | { operation: "restore" | "disconnect"; id: string; version: string };

export function isWorkspaceId(id: unknown): id is string {
  return typeof id === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(id);
}

function field(form: FormData, name: string) {
  const entries = form.getAll(name);
  return entries.length === 1 && typeof entries[0] === "string"
    ? entries[0].trim()
    : "";
}

// Server action arguments and form fields can both be changed by the browser.
// Resolve every existing account from the verified workspace before writing.
export function readConnectionChange(
  target: ConnectionTarget,
  form: FormData,
  accounts: readonly Account[],
): Change | null {
  if (!target || field(form, "authorized") !== "yes") return null;
  if (target.operation === "link") {
    const channel = field(form, "channel");
    const accountId = field(form, "accountId");
    const label = field(form, "label");
    if (
      (channel !== "FACEBOOK" && channel !== "INSTAGRAM") ||
      !/^[1-9][0-9]{0,31}$/.test(accountId) ||
      !label ||
      label.length > 80 ||
      /[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(label) ||
      accounts.some(
        (row) => row.channel === channel && row.accountId === accountId,
      )
    )
      return null;
    return {
      action: "link",
      channel,
      accountId,
      label,
      authorized: true,
      expectedLinkedAt: null,
    };
  }

  if (target.operation !== "restore" && target.operation !== "disconnect")
    return null;
  const row = accounts.find((item) => item.id === target.id);
  if (
    !row ||
    row.active !== (target.operation === "disconnect") ||
    row.linkedAt.toISOString() !== target.version
  )
    return null;
  return {
    action: row.active ? "disconnect" : "link",
    channel: row.channel,
    accountId: row.accountId,
    label: row.label,
    authorized: true,
    expectedLinkedAt: row.linkedAt.toISOString(),
  };
}
