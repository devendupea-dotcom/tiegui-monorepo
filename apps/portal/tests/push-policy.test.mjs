import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { createECDH } from "node:crypto";
import test from "node:test";
import { accountVersion } from "../lib/auth-session.ts";
import { canReceivePush, parsePushSubscription, validPushWorkspace } from "../lib/push-policy.ts";

const orgId = "device-qa-maple";
const endpoint = "https://web.push.apple.com/fixture_12345678";
const keys = {
  auth: Buffer.alloc(16).toString("base64url"),
  p256dh: createECDH("prime256v1").generateKeys().toString("base64url"),
};

function recipient(overrides = {}) {
  const user = {
    id: "user-1", email: "owner@example.test", passwordHash: "fixture", role: "CLIENT",
    orgId, mustChangePassword: false, organizationMemberships: [{ role: "OWNER" }],
    agencyMemberships: [], ...overrides,
  };
  const device = {
    userId: user.id, accountVersion: accountVersion(user), orgIds: [orgId], login: "login-1",
    locale: "en", revision: "revision-1", subscription: { endpoint, keys },
  };
  return { user, device };
}

test("direct workspace roles take precedence over agency roles", () => {
  for (const [direct, agency, allowed] of [
    ["OWNER", null, true], ["ADMIN", "SUPPORT", true], ["WORKER", "OWNER", false],
    ["WORKER", null, false], ["READ_ONLY", "ADMIN", false], [null, "OWNER", true], [null, "ADMIN", true],
    [null, "SUPPORT", false], [null, null, false],
  ]) {
    const { user, device } = recipient({
      organizationMemberships: direct ? [{ role: direct }] : [],
      agencyMemberships: agency ? [{ role: agency }] : [],
    });
    assert.equal(canReceivePush(user, device, orgId, "other-user"), allowed, String([direct, agency]));
  }
});

test("even internal recipients need their own current device, workspace opt-in and a different actor", () => {
  for (const role of ["CLIENT", "INTERNAL"]) {
    const { user, device } = recipient(role === "INTERNAL" ? { role, orgId: null, organizationMemberships: [] } : {});
    assert.equal(canReceivePush(user, device, orgId), true);
    assert.equal(canReceivePush(undefined, device, orgId), false);
    assert.equal(canReceivePush(user, device, orgId, user.id), false);
    assert.equal(canReceivePush(user, device, "other-workspace"), false);
    assert.equal(canReceivePush(user, { ...device, userId: "other-user" }, orgId), false);
    assert.equal(canReceivePush(user, { ...device, accountVersion: "stale" }, orgId), false);
    assert.equal(canReceivePush({ ...user, passwordHash: "changed" }, device, orgId), false);
    const reset = recipient({ role, mustChangePassword: true });
    assert.equal(canReceivePush(reset.user, reset.device, orgId), false);
  }
});

test("trusted Apple, Android and Firefox subscriptions retain only delivery fields", () => {
  for (const url of [
    endpoint,
    "https://fcm.googleapis.com/fcm/send/fixture_12345678:token-1",
    "https://fcm.googleapis.com/wp/fixture_12345678",
    "https://updates.push.services.mozilla.com/wpush/v2/fixture_12345678",
  ]) {
    const input = { endpoint: url, keys: { ...keys, extra: "ignored" }, expirationTime: null, orgId };
    assert.deepEqual(parsePushSubscription(input), { endpoint: url, keys });
  }
});

test("untrusted destinations and malformed provider URLs are rejected locally", () => {
  for (const url of [
    null, 123, "", "https://example.test/fixture_12345678",
    "http://web.push.apple.com/fixture_12345678",
    "https://web.push.apple.com.example.test/fixture_12345678",
    "https://fcm.googleapis.com/other/fixture_12345678",
    "https://fcm.googleapis.com/fcm/send/short",
    endpoint + "?extra=1", endpoint + "#extra", endpoint + "x".repeat(2048),
  ]) assert.equal(parsePushSubscription({ endpoint: url, keys }), null);
});

test("missing, malformed or noncanonical subscription keys are rejected", () => {
  const invalidPoint = Buffer.alloc(65);
  invalidPoint[0] = 4;
  for (const value of [
    null, false, {}, { endpoint }, { keys }, { endpoint, keys: {} },
    { endpoint, keys: { ...keys, auth: 12 } },
    { endpoint, keys: { ...keys, auth: keys.auth.slice(1) } },
    { endpoint, keys: { ...keys, auth: keys.auth.slice(0, -1) + "B" } },
    { endpoint, keys: { ...keys, p256dh: keys.p256dh.slice(1) } },
    { endpoint, keys: { ...keys, p256dh: Buffer.alloc(65).toString("base64url") } },
    { endpoint, keys: { ...keys, p256dh: invalidPoint.toString("base64url") } },
  ]) assert.equal(parsePushSubscription(value), null);
});

test("workspace IDs accept only 1–128 letters, digits, underscores or dashes", () => {
  for (const id of ["a", orgId, "Maple_90", "z".repeat(128)]) assert.equal(validPushWorkspace(id), true);
  for (const id of [null, undefined, 2, {}, [], "", " ", "a/b", "a.b", "a:b", "a\nb", "x".repeat(129)]) {
    assert.equal(validPushWorkspace(id), false);
  }
});
