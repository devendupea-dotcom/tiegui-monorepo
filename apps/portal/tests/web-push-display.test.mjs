import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { markWebPushRead, openWebPush, showWebPush } from "../lib/web-push-display.ts";

const origin = "https://portal.example.test";
const orgId = "device-qa-maple";
const payload = { kind: "message", locale: "en", orgId, tag: "message:567_A.b-1" };
const json = (value) => ({ json: () => value });

async function display(data) {
  const shown = [];
  await showWebPush({ showNotification: async (title, options) => shown.push({ title, options }) }, data);
  assert.equal(shown.length, 1);
  return shown[0];
}

async function click(data, windows = []) {
  const opened = [];
  await openWebPush({
    async matchAll(options) {
      assert.deepEqual(options, { type: "window", includeUncontrolled: true });
      return windows;
    },
    async openWindow(url) { opened.push(url); },
  }, origin, data);
  return opened;
}

test("each push kind has localized lock-screen copy and a scoped, allowlisted destination", async () => {
  for (const [kind, path, en, es] of [
    ["message", "/app/inbox", "You have a new message.", "Tienes un mensaje nuevo."],
    ["lead", "/app/inbox", "You have a new lead.", "Tienes un nuevo cliente potencial."],
    ["booking", "/app/calendar", "Your schedule has changed.", "Tu calendario ha cambiado."],
    ["test", "/app", "Notifications are on.", "Las notificaciones están activadas."],
  ]) {
    for (const [locale, body] of [["en", en], ["es", es]]) {
      const notification = await display(json({ ...payload, kind, locale,
        title: "Private name", body: "Sensitive message", phone: "555", leadId: "hidden",
        url: "https://other.example.test/", icon: "//other.example.test/icon.png",
        data: { kind: "test", orgId: "wrong" },
      }));
      assert.deepEqual(notification, {
        title: "TieGui",
        options: { body, lang: locale, data: { kind, orgId }, tag: payload.tag, icon: "/app-icons/192.png" },
      });
      assert.deepEqual(await click(notification.options.data), [origin + path + "?orgId=" + orgId]);
    }
  }
});

test("unreadable, absent and malformed pushes still show a generic notice without a destination or tag", async () => {
  for (const data of [
    null, { json() { throw new SyntaxError("invalid JSON"); } }, json(null), json(42), json([]),
    json({ ...payload, kind: "__proto__" }), json({ ...payload, kind: "unknown" }),
    json({ ...payload, locale: "other" }), json({ ...payload, orgId: "" }),
    json({ ...payload, orgId: "wrong&mobile=1" }), json({ ...payload, orgId: "x".repeat(129) }),
    json({ ...payload, tag: null }), json({ ...payload, tag: "private text" }),
    json({ ...payload, tag: "x".repeat(161) }),
  ]) {
    assert.deepEqual(await display(data), {
      title: "TieGui", options: { lang: "en", body: "Open TieGui to see an update." },
    });
  }
  assert.deepEqual(await display(json({ locale: "es" })), {
    title: "TieGui", options: { lang: "es", body: "Abre TieGui para ver una actualización." },
  });
});

test("stale or malformed click data cannot inject a URL, workspace, extra parameters or actions", async () => {
  for (const data of [null, undefined, "//other.example.test", {}, { url: "/admin" },
    { ...payload, kind: "constructor" }, { ...payload, orgId: "a?orgId=b" },
    { ...payload, orgId: "a&quickAction=schedule" }, { ...payload, orgId: "../outside" },
    { ...payload, orgId: ["wrong"] }, { ...payload, orgId: "https://other.example.test" }]) {
    assert.deepEqual(await click(data), [origin + "/app"]);
  }
  assert.deepEqual(await click({ ...payload, url: "https://other.example.test", quickAdd: 1 }),
    [origin + "/app/inbox?orgId=" + orgId]);
});

test("only an exact destination is focused, without replacing another tab or its draft", async () => {
  const destination = origin + "/app/inbox?orgId=" + orgId;
  const calls = [];
  const window = (url) => ({ url, focus: async () => calls.push(["focus", url]), navigate: async () => calls.push(["navigate", url]) });
  const others = [window(destination + "&leadId=draft"), window(origin + "/app/inbox?orgId=other"),
    window(origin + "/app/calendar?orgId=" + orgId), window(destination.replace(origin, "https://other.example.test"))];
  assert.deepEqual(await click(payload, others), [destination]);
  assert.deepEqual(calls, []);
  assert.deepEqual(await click(payload, [...others, window(destination)]), []);
  assert.deepEqual(calls, [["focus", destination]]);
  assert.deepEqual(await click(payload, [{ url: destination, async focus() { throw Error("closed"); } }]), [destination]);
});

test("the service worker keeps both notification operations alive and closes a clicked notification", () => {
  const source = readFileSync(new URL("../app/sw.ts", import.meta.url), "utf8");
  assert.ok(source.includes("event.waitUntil(markWebPushRead(event.notification.data,"));
  assert.match(source, /addEventListener\("push",[\s\S]*?event\.waitUntil\(showWebPush\(self\.registration, event\.data\)\)/);
  assert.match(source, /addEventListener\("notificationclick",[\s\S]*?event\.notification\.close\(\);\s*event\.waitUntil\(openWebPush\(self\.clients, self\.location\.origin, event\.notification\.data\)\)/);
});

test("only opaque notification IDs can select a specific authenticated destination", async () => {
  const notificationId = "0123456789abcdef".repeat(4);
  const destination = origin + "/app/notifications/open/" + notificationId;
  for (const kind of ["lead", "message", "booking"]) {
    const shown = await display(json({ ...payload, kind, notificationId, eventId: "private", url: "/admin" }));
    assert.deepEqual(shown.options.data, { kind, orgId, notificationId });
    assert.deepEqual(await click(shown.options.data), [destination]);
  }
  const shown = await display(json({ ...payload, notificationId, kind: "test" }));
  assert.deepEqual(shown.options.data, { kind: "test", orgId });
  assert.deepEqual(await click({ ...shown.options.data, notificationId }), [origin + "/app?orgId=" + orgId]);
});

test("invalid notification IDs cannot change lock-screen fallback routes or inject query strings", async () => {
  const valid = "f".repeat(64);
  for (const notificationId of [null, 42, [valid], valid.toUpperCase(), valid.slice(1), valid + "0",
    valid + "?orgId=other", valid + "#draft", "../wrong", "https://other.example.test/"]) {
    const data = { ...payload, notificationId };
    assert.deepEqual((await display(json(data))).options.data, { kind: "message", orgId });
    assert.deepEqual(await click(data), [origin + "/app/inbox?orgId=" + orgId]);
  }
  assert.deepEqual(await click({ ...payload, orgId: "", notificationId: valid }), [origin + "/app"]);
});

test("only a validated notification tap can sync read state and failures never block navigation", async () => {
  const notificationId = "ab".repeat(32);
  const calls = [];
  const send = async (url, options) => {
    calls.push({ url, options });
    throw new Error("offline");
  };
  const valid = { ...payload, notificationId, extra: "not sent" };
  for (const data of [null, payload, { ...valid, kind: "test" }, { ...valid, orgId: "../other" },
    { ...valid, kind: "unknown" }, { ...valid, notificationId: notificationId + "/bad" }]) {
    await markWebPushRead(data, send);
  }
  assert.deepEqual(calls, []);
  await markWebPushRead(valid, send);
  assert.equal(calls.length, 1);
  const [{ url, options }] = calls;
  assert.equal(url, "/api/notifications");
  assert.equal(options.method, "POST");
  assert.equal(options.credentials, "same-origin");
  assert.equal(options.mode, "same-origin");
  assert.equal(options.redirect, "error");
  assert.equal(options.headers["Content-Type"], "application/json");
  assert.deepEqual(JSON.parse(options.body), { id: notificationId });
  assert.deepEqual(await click(valid), [origin + "/app/notifications/open/" + notificationId]);
});
