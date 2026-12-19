import assert from "node:assert/strict";
import test from "node:test";
import { encode } from "next-auth/jwt";
import { getAccountOrigin } from "../lib/account-origin.ts";
import { isVaultUnlocked, vaultCookieOptions } from "../lib/admin-vault.ts";
import { accountVersion, isCurrentSession } from "../lib/auth-session.ts";
import { changePassword, InvalidResetLink } from "../lib/password-reset.ts";
import { sanitizeRedirectPath } from "../lib/safe-redirect.ts";
import { toCsvRows } from "../lib/integrations/csv.ts";

test("account links use an explicit secure deployment origin", () => {
  const prod = { NODE_ENV: "production" };
  assert.equal(getAccountOrigin(prod), null);
  for (const bad of ["http://example.test", "https://localhost", "https://name:pw@example.test", "https://example.test/page", "https://example.test?token=abc"]) {
    assert.equal(getAccountOrigin({ ...prod, NEXTAUTH_URL: bad }), null);
  }
  assert.equal(getAccountOrigin({ ...prod, NEXTAUTH_URL: "http://localhost:3001", VERCEL_URL: "portal.example.test" }), "https://portal.example.test");
  assert.equal(getAccountOrigin({ ...prod, VERCEL_ENV: "preview", VERCEL_URL: "preview.example.test", NEXTAUTH_URL: "https://portal.example.test" }), "https://preview.example.test");
  assert.equal(getAccountOrigin({ NODE_ENV: "development" }), "http://localhost:3001");
});

test("login redirects remain local after path normalization", () => {
  assert.equal(sanitizeRedirectPath("/app/..//other.example", "/app"), "/app");
  assert.equal(sanitizeRedirectPath("/app/%2e%2e//other.example", "/app"), "/app");
});

test("sessions require a current account and unchanged credential and role", () => {
  const user = { id: "u", email: "u@example.test", passwordHash: "first", role: "CLIENT", orgId: "org", mustChangePassword: false };
  const version = accountVersion(user);
  assert.equal(isCurrentSession(user, version), true);
  assert.equal(isCurrentSession(null, version), false);
  assert.equal(isCurrentSession(user, undefined), false);
  for (const change of [{ id: "v" }, { email: "other@example.test" }, { passwordHash: "new" }, { passwordHash: null }, { role: "INTERNAL" }, { orgId: "other" }, { mustChangePassword: true }]) {
    assert.equal(isCurrentSession({ ...user, ...change }, version), false);
  }
});

test("the vault needs a valid cookie tied to this sign-in, even for the same admin", async () => {
  const secret = "vault-test-only";
  const token = await encode({ token: { sub: "one", loginId: "login", unlocked: true }, secret, salt: "admin-vault" });
  assert.equal(await isVaultUnlocked(token, secret, "one", "login"), true);
  assert.equal(await isVaultUnlocked(token, secret, "two", "login"), false);
  assert.equal(await isVaultUnlocked(token, secret, "one", "other"), false);
  assert.equal(await isVaultUnlocked("invalid", secret, "one", "login"), false);
  assert.equal(await isVaultUnlocked(undefined, secret, "one", "login"), false);
  assert.equal(vaultCookieOptions.httpOnly, true);
  assert.equal(vaultCookieOptions.path, "/");
});

test("reset consumes an unused, unexpired link and revokes all siblings in the transaction", async () => {
  const writes = [];
  const tx = {
    user: { updateMany: async ({ where }) => { writes.push(where); return { count: 1 }; } },
    passwordResetToken: { updateMany: async ({ where }) => { writes.push(where); return { count: 1 }; } },
  };
  assert.equal(await changePassword(tx, "u", "new", "link"), true);
  assert.deepEqual(writes[0], { id: "u" });
  assert.deepEqual(writes[1], { userId: "u", id: "link", usedAt: null, expiresAt: { gt: writes[1].expiresAt.gt } });
  assert.ok(writes[1].expiresAt.gt instanceof Date);
  assert.deepEqual(writes[2], { userId: "u", usedAt: null });
  tx.passwordResetToken.updateMany = async () => ({ count: 0 });
  await assert.rejects(changePassword(tx, "u", "retry", "used"), InvalidResetLink);
});

test("setup is a one-time password change for the signed-in user", async () => {
  const tx = { user: { updateMany: async ({ where }) => {
    assert.deepEqual(where, { id: "u", mustChangePassword: true });
    return { count: 0 };
  } } };
  assert.equal(await changePassword(tx, "u", "replacement"), false);
});

test("CSV exports preserve numbers while escaping formula-like text and quotes", () => {
  const output = toCsvRows([{ a: " =SUM(1,2)", b: "+123", c: -42, d: 'x"y' }], ["a","b","c","d"]);
  assert.equal(output, "a,b,c,d\n\"' =SUM(1,2)\",'+123,-42,\"x\"\"y\"");
});
