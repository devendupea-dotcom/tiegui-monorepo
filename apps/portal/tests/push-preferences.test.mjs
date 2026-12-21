import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import vm from "node:vm";

const ts = createRequire(import.meta.url)("typescript");
const read = name => readFileSync(new URL("../app/app/" + name, import.meta.url), "utf8");
const code = ts.transpileModule(read("push-preferences.tsx"), {
  compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const config = {
  publicKey: "-_8",
  workspaces: [{ id: "oak", name: "Oak" }, { id: "elm", name: "Elm" }],
  defaultOrgId: "oak",
};

function browser({ permission = "granted", answer = "granted", existing = true, response, status = 200 } = {}) {
  const events = [], api = [], exports = {};
  const payload = { endpoint: "https://push.example.test/mock", keys: { auth: "mock", p256dh: "mock" } };
  const subscription = {
    toJSON: () => payload,
    unsubscribe: async () => { events.push("unsubscribe-device"); return true; },
  };
  const registration = {
    active: { state: "activated" },
    pushManager: {
      async getSubscription() { return existing ? subscription : null; },
      async subscribe(options) {
        assert.equal(options.userVisibleOnly, true);
        assert.deepEqual(Array.from(options.applicationServerKey), [251, 255]);
        events.push("subscribe-device");
        return subscription;
      },
    },
  };
  const navigator = {
    userAgent: "Mock",
    serviceWorker: { async getRegistration() { events.push("registration"); return registration; } },
  };
  const window = {
    isSecureContext: true,
    matchMedia: () => ({ matches: false }),
    PushManager: {},
    Notification: { permission, requestPermission: async () => { events.push("prompt"); return answer; } },
  };
  const fetch = async (url, init) => {
    assert.equal(url, "/api/push");
    assert.equal(init.cache, "no-store");
    assert.equal(init.redirect, "error");
    if (init.method === "POST") {
      const body = JSON.parse(init.body);
      api.push(body);
      events.push(body.action);
      assert.deepEqual(body.subscription, payload);
    }
    return Response.json(response ?? { enabled: true, hasSubscriptions: true }, { status });
  };
  vm.runInNewContext(code, { exports, require: () => ({}), window, navigator, fetch, atob });
  const run = (action, orgId = "elm", signal = new AbortController().signal) =>
    exports.pushAction(action, config, orgId, "es", signal);
  return { ...exports, run, events, api, navigator, window, registration };
}

test("only an open authenticated Preferences dialog loads eligible workspace settings", async () => {
  assert.match(read("workspace-preferences.tsx"), /open && accountId && <PushPreferences/);
  for (const status of [401, 403, 503]) {
    assert.equal(await browser({ status }).getPushConfig(new AbortController().signal), null);
  }
  assert.equal(await browser({ response: { ...config, workspaces: [] } }).getPushConfig(new AbortController().signal), null);
  const { selectedPushWorkspace: choose, run, events } = browser();
  assert.equal(choose(config, "elm"), "elm");
  assert.equal(choose(config, "unlisted"), "oak");
  assert.equal(choose({ ...config, defaultOrgId: null }, null), "");
  assert.equal(choose({ ...config, workspaces: [config.workspaces[1]] }, null), "elm");
  assert.equal(await run("subscribe", "unauthorized"), "unavailable");
  assert.deepEqual(events, []);
});

test("opening preferences and reading status never prompt or opt a device in", async () => {
  const off = browser({ permission: "default", existing: false });
  assert.equal(await off.run("status"), "off");
  assert.deepEqual(off.events, ["registration"]);
  const on = browser();
  assert.equal(await on.run("status"), "on");
  assert.deepEqual(on.events, ["registration", "status"]);
  assert.equal(on.api[0].orgId, "elm");
  assert.equal(on.api[0].locale, "es");
});

test("Enable prompts synchronously, subscribes with the server key and reuses existing endpoints", async () => {
  const fresh = browser({ permission: "default", existing: false });
  const result = fresh.run("subscribe");
  assert.deepEqual(fresh.events, ["prompt"]);
  assert.equal(await result, "on");
  assert.deepEqual(fresh.events, ["prompt", "registration", "subscribe-device", "subscribe"]);
  const other = browser();
  assert.equal(await other.run("subscribe", "oak"), "on");
  assert.deepEqual(other.events, ["registration", "subscribe"]);
  assert.equal(other.api[0].orgId, "oak");
  assert.equal(await other.run("test", "oak"), "tested");
  assert.equal(other.api[1].action, "test");
});

test("blocked, dismissed, unsupported and uninstalled iOS never attempt to subscribe", async () => {
  for (const answer of ["denied", "default"]) {
    const device = browser({ permission: "default", answer });
    assert.equal(await device.run("subscribe"), answer === "denied" ? "blocked" : "dismissed");
    assert.deepEqual(device.events, ["prompt"]);
  }
  const device = browser({ permission: "denied" });
  assert.equal(await device.run("status"), "blocked");
  delete device.window.PushManager;
  assert.equal(await device.run("status"), "unsupported");
  device.navigator.userAgent = "iPhone";
  assert.equal(await device.run("status"), "install");
  device.navigator.standalone = true;
  assert.equal(await device.run("status"), "unsupported");
  assert.deepEqual(device.events, []);
});

test("disable affects just the chosen workspace until the server confirms the last subscription", async () => {
  for (const hasSubscriptions of [true, false]) {
    const device = browser({ response: { enabled: false, hasSubscriptions } });
    assert.equal(await device.run("unsubscribe", "elm"), "off");
    assert.equal(device.api[0].orgId, "elm");
    assert.deepEqual(device.events, ["registration", "unsubscribe", ...(hasSubscriptions ? [] : ["unsubscribe-device"])]);
  }
  const expired = browser({ status: 410, response: { hasSubscriptions: false } });
  assert.equal(await expired.run("test"), "expired");
  assert.deepEqual(expired.events, ["registration", "test", "unsubscribe-device"]);
  const failed = browser({ status: 500 });
  assert.equal(await failed.run("unsubscribe"), "error");
  assert.deepEqual(failed.events, ["registration", "unsubscribe"]);
});

test("inactive service workers and canceled prompts cannot submit a preference", async () => {
  const device = browser();
  device.registration.active = null;
  assert.equal(await device.run("subscribe"), "error");
  assert.deepEqual(device.api, []);
  const pending = browser({ permission: "default", existing: false });
  const controller = new AbortController();
  const result = pending.run("subscribe", "oak", controller.signal);
  controller.abort();
  await assert.rejects(result, { name: "AbortError" });
  assert.deepEqual(pending.events, ["prompt"]);
});

test("the closed-app test uses the current device and only reports scheduled after acceptance", async () => {
  const phone = browser({ status: 202 });
  assert.equal(await phone.run("test-delayed"), "scheduled");
  assert.deepEqual(phone.events, ["registration", "test-delayed"]);
  assert.equal(phone.api[0].orgId, "elm");
  assert.equal(phone.api[0].locale, "es");
  assert.equal(await browser().run("test-delayed"), "error");
  assert.equal(await browser({ status: 429 }).run("test-delayed"), "error");
  const missing = browser({ existing: false });
  assert.equal(await missing.run("test-delayed"), "expired");
  assert.deepEqual(missing.events, ["registration"]);
});
