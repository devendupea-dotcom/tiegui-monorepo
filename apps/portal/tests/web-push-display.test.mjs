import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { openWebPush, showWebPush } from "../lib/web-push-display.ts";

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
  assert.match(source, /addEventListener\("push",[\s\S]*?event\.waitUntil\(showWebPush\(self\.registration, event\.data\)\)/);
  assert.match(source, /addEventListener\("notificationclick",[\s\S]*?event\.notification\.close\(\);\s*event\.waitUntil\(openWebPush\(self\.clients, self\.location\.origin, event\.notification\.data\)\)/);
});
