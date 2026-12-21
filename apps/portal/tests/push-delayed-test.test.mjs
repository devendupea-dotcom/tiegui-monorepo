import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { accountVersion } from "../lib/auth-session.ts";
import { canReceivePush } from "../lib/push-policy.ts";

const code = ts.transpileModule(readFileSync(new URL("../lib/push-delivery.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const orgId = "test-workspace";
const user = {
  id: "self", role: "CLIENT", orgId, email: "owner@example.test", passwordHash: "fixture",
  mustChangePassword: false, organizationMemberships: [{ role: "OWNER" }], agencyMemberships: [],
};
const subscription = { endpoint: "test-device", keys: { p256dh: "fixture", auth: "fixture" } };
const original = {
  userId: user.id, accountVersion: accountVersion(user), login: "login", subscription,
  orgIds: [orgId], locale: "en", revision: "first",
};
const payload = { kind: "test", locale: "en", orgId, tag: "one-test" };

async function deliver({ device = original, actor = user, active = true } = {}) {
  const sent = [];
  const config = { redis: { get: async id => {
    assert.equal(id, original.subscription.endpoint);
    return device;
  } } };
  const dependencies = {
    hashToken: value => value, deviceKey: (_, id) => id,
    parsePushSubscription: value => value, canReceivePush,
    isActiveDevice: async (_, id, current) => active && id === subscription.endpoint && current === device,
    sendNotification: async (to, body) => sent.push({ to, payload: JSON.parse(body) }),
    prisma: {
      organization: { findUnique: async ({ where }) => where.id === orgId ? { agencyId: null } : null },
      user: { findMany: async ({ where }) => {
        assert.deepEqual(Array.from(where.id.in), [user.id]);
        return [actor];
      } },
    },
  };
  const exports = {};
  vm.runInNewContext(code, { exports, require: () => dependencies });
  await exports.deliverDelayedTest(config, original, payload);
  return sent;
}

test("a scheduled test survives an ordinary refresh and sends once to its original device", async () => {
  const device = { ...original, revision: "refreshed" };
  assert.deepEqual(await deliver({ device }), [{ to: subscription, payload }]);
});

test("a changed login, user, subscription, workspace opt-in or permission cancels the pending test", async () => {
  for (const change of [
    { orgIds: [] }, { login: "another" }, { userId: "another" }, { accountVersion: "another" },
    { subscription: { ...subscription, endpoint: "another" } },
    { subscription: { ...subscription, keys: { ...subscription.keys, auth: "rotated" } } },
    { subscription: { ...subscription, keys: { ...subscription.keys, p256dh: "rotated" } } },
  ]) assert.deepEqual(await deliver({ device: { ...original, ...change } }), []);
  assert.deepEqual(await deliver({ device: null }), []);
  assert.deepEqual(await deliver({ active: false }), []);
  assert.deepEqual(await deliver({ actor: { ...user, organizationMemberships: [] } }), []);
  assert.deepEqual(await deliver({ actor: { ...user, passwordHash: "new" } }), []);
});
