import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";
import { renderToStaticMarkup } from "react-dom/server";
import { parseMetaView, metaHref } from "../app/app/inbox/meta/context.ts";
import { buildWorkspaceHref } from "../lib/workspace-tools.ts";
import * as context from "../app/app/inbox/meta/context.ts";
import * as replies from "../app/app/inbox/meta/reply-state.ts";

const require = createRequire(import.meta.url);
const jsx = require("react/jsx-runtime");
const compile = (file) =>
  ts.transpileModule(readFileSync(new URL(`../app/app/inbox/meta/${file}.tsx`, import.meta.url), "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;
const navigation = compile("channels");
const page = compile("page");
const composer = compile("reply-composer");
const selected = {
  id: "thread-1",
  participantLabel: "Instagram · 4423",
  accountLabel: "Backyard crew",
  lastAt: new Date("2026-12-27T02:30:00Z"),
  preview: "How much?",
  channel: "INSTAGRAM",
  unread: 2,
  version: 11,
};
const query = { orgId: "west", channel: "INSTAGRAM", threadId: "thread-1", mobile: "1", page: "3" };
const manager = { orgId: "west", id: "alex", calendarAccessRole: "OWNER", internalUser: false };

function fixture(overrides = {}) {
  const actions = [];
  const state = {
    viewer: manager,
    actor: manager,
    success: true,
    connected: true,
    authorized: true,
    locale: "en",
    ...overrides,
  };
  const summary = () => (state.authorized ? { connected: state.connected, unread: 3 } : null);
  const dependencies = {
    "react/jsx-runtime": jsx,
    react: require("react"),
    "./reply-state": replies,
    "next/navigation": {
      useRouter: () => ({ refresh: () => actions.push(["refresh"]) }),
      redirect(url) {
        throw Error("redirect " + url);
      },
    },
    "next/cache": { revalidatePath: () => {} },
    "next/link": { default: ({ prefetch, ...props }) => jsx.jsx("a", props) },
    "@/components/forms/pending-submit-button": { default: "button" },
    "@/lib/calendar/dates": { ensureTimeZone: (zone) => zone },
    "@/lib/prisma": {
      prisma: {
        orgDashboardConfig: { findUnique: async () => ({ calendarTimezone: "America/Los_Angeles" }) },
      },
    },
    "@/lib/i18n": { getRequestLocale: async () => state.locale },
    "@/lib/workspace-tools": { buildWorkspaceHref },
    "@/lib/meta-inbox-store": {
      async metaInboxSummary(actor) {
        actions.push(["summary", actor]);
        return summary();
      },
      async readMetaInbox(actor, options) {
        actions.push(["list", actor, options]);
        if (!summary()) return null;
        return {
          ...summary(),
          threads: [selected],
          guide: state.guide,
          reply: state.reply,
          selected: options.threadId === selected.id ? selected : null,
          hasMore: true,
          messages: [
            {
              id: "one",
              body: "<img src=x onerror='alert()'>",
              echo: false,
              kind: "TEXT",
              occurredAt: selected.lastAt,
            },
            {
              id: "two",
              body: "Front yard",
              echo: true,
              status: state.delivery,
              kind: "ATTACHMENT",
              occurredAt: selected.lastAt,
            },
            { id: "share", body: "Design idea", echo: false, kind: "SHARE", occurredAt: selected.lastAt },
            {
              id: "three",
              body: "deleted-private",
              echo: false,
              kind: "DELETED",
              occurredAt: selected.lastAt,
            },
          ],
        };
      },
      async markMetaRead(...args) {
        actions.push(["mark", ...args]);
        return state.success;
      },
    },
    "../../_lib/portal-scope": {
      getParam: (value) => value,
      resolveAppScope: async ({ requestedOrgId }) => ({ orgId: requestedOrgId }),
      requireAppOrgActor: async () => state.actor,
    },
    "../../_lib/portal-viewer": { requireAppPageViewer: async () => state.viewer },
    "./meta.module.css": { default: {} },
    "./refresh": { default: () => null },
    "./context": context,
  };
  function load(code) {
    const exports = {};
    vm.runInNewContext(code, {
      exports,
      require: (name) => {
        assert.ok(dependencies[name], name);
        return dependencies[name];
      },
    });
    return exports;
  }
  dependencies["./channels"] = load(navigation);
  dependencies["./reply-composer"] = load(composer);
  const Page = load(page).default;
  return {
    actions,
    state,
    render: (params = query) => Page({ searchParams: Promise.resolve(params) }),
    entry: async () =>
      renderToStaticMarkup(await dependencies["./channels"].default({ viewer: state.viewer, mobile: true })),
  };
}

function findForm(node) {
  if (!node || typeof node !== "object") return;
  if (node.type === "form") return node.props.action;
  for (const child of [].concat(node.props?.children || [])) {
    const match = findForm(child);
    if (match) return match;
  }
}

test("channel switches retain the chosen org and phone layout, dropping invalid or transient parameters", () => {
  assert.equal(
    metaHref(parseMetaView("west", query)),
    "/app/inbox/meta?channel=INSTAGRAM&page=3&threadId=thread-1&orgId=west&mobile=1",
  );
  assert.equal(
    metaHref(
      parseMetaView("a & b", {
        channel: ["FACEBOOK", "INSTAGRAM"],
        page: "-2",
        threadId: "//other",
        leadId: "secret",
        review: "1",
      }),
    ),
    "/app/inbox/meta?orgId=a+%26+b",
  );
});

test("private channel links and data require a direct manager in this workspace", async () => {
  for (const patch of [
    { internalUser: true },
    { calendarAccessRole: "READ_ONLY" },
    { calendarAccessRole: "WORKER" },
  ]) {
    const f = fixture({ viewer: { ...manager, ...patch } });
    assert.equal(await f.entry(), "");
    await assert.rejects(f.render(), /redirect \/app\/inbox\?orgId=west/);
    assert.deepEqual(f.actions, []);
  }
  const foreign = fixture({ viewer: { ...manager, orgId: "elsewhere" } });
  await assert.rejects(foreign.render(), /redirect/);
  assert.equal(foreign.actions.length, 0);
  const agency = fixture({ authorized: false });
  assert.equal(await agency.entry(), "");
  await assert.rejects(agency.render(), /redirect/);
});

test("only a connected workspace shows navigation and counts, disconnected owners see scoped setup", async () => {
  const f = fixture();
  assert.match(await f.entry(), /3 unread/);
  f.state.connected = false;
  const setup = await f.entry();
  assert.match(setup, /\/app\/settings\?orgId=west&amp;mobile=1#meta-inbox/);
  assert.doesNotMatch(setup, /unread|\/inbox\/meta/);
  assert.doesNotMatch(renderToStaticMarkup(await f.render()), /Backyard crew/);
  f.state.viewer = { ...manager, calendarAccessRole: "ADMIN" };
  assert.equal(await f.entry(), "");
});

test("rendering preserves captions and never marks read or offers an SMS reply", async () => {
  const f = fixture();
  const html = renderToStaticMarkup(await f.render());
  assert.deepEqual(JSON.parse(JSON.stringify(f.actions)), [
    ["list", { id: "alex", orgId: "west" }, { threadId: "thread-1", page: 3, channel: "INSTAGRAM" }],
  ]);
  assert.match(html, /Backyard crew/);
  assert.match(html, /Your business/);
  assert.match(html, /Dec 26, 2026/);
  assert.match(html, /&lt;img/);
  assert.match(html, /Message removed/);
  assert.match(html, /Front yard\nAttachment in Business Suite/);
  assert.match(html, /Design idea\nShared content in Business Suite/);
  assert.match(
    html,
    /href="https:\/\/business.facebook.com\/latest\/inbox\/all" target="_blank" rel="noopener noreferrer"/,
  );
  assert.doesNotMatch(html, /<img|deleted-private|<textarea|sms:|\/api\/inbox\/send/);
  const list = await f.render({ ...query, threadId: undefined });
  assert.equal(findForm(list), undefined);
  assert.match(renderToStaticMarkup(list), /page=4&amp;orgId=west&amp;mobile=1/);
});

test("mark read binds the viewed version, refuses changed accounts and warns on a newer delivery", async () => {
  const f = fixture();
  const submit = findForm(await f.render());
  assert.equal(typeof submit, "function");
  for (const actor of [
    { ...manager, id: "other" },
    { ...manager, orgId: "east" },
    { ...manager, internalUser: true },
    { ...manager, calendarAccessRole: "WORKER" },
  ]) {
    f.state.actor = actor;
    await assert.rejects(submit(), /redirect \/app\/inbox\?orgId=west/);
  }
  assert.equal(f.actions.length, 1);
  f.state.actor = manager;
  f.state.success = false;
  await assert.rejects(submit(), /review=1/);
  assert.deepEqual(JSON.parse(JSON.stringify(f.actions.at(-1))), [
    "mark",
    { id: "alex", orgId: "west" },
    "thread-1",
    11,
  ]);
  assert.match(renderToStaticMarkup(await f.render({ ...query, review: "1" })), /Check for new messages/);
  f.state.success = true;
  await assert.rejects(
    submit(),
    (error) => error.message === "redirect " + metaHref(parseMetaView("west", query)),
  );
  f.state.locale = "es";
  assert.match(renderToStaticMarkup(await f.render()), /Marcar como leída/);
});

test("practice allows local replies during a live hold and keeps guidance private", async () => {
  const f = fixture({
    guide: { paused: true, checklist: "Confirm site access privately." },
    reply: { mode: "practice", maxBytes: 999, expiresAt: null },
    delivery: "simulated",
  });
  const html = renderToStaticMarkup(await f.render());
  assert.match(html, /Reply to Instagram · 4423/);
  assert.match(html, /Live messaging paused · Practice only/);
  assert.match(html, /Simulate reply/);
  assert.match(html, /Practice reply/);
  assert.match(html, /Confirm site access privately/);
  assert.match(html, /<textarea[^>]*><\/textarea>/);
  assert.doesNotMatch(html, /Send reply|business.facebook.com|Accepted by Meta/);
  assert.equal(f.actions.length, 1);
  assert.doesNotMatch(renderToStaticMarkup(await f.render({ ...query, threadId: undefined })), /<textarea/);
  f.state.reply.mode = "live";
  assert.doesNotMatch(renderToStaticMarkup(await f.render()), /<textarea|Send reply/);
});

test("live composer labels Meta acceptance separately from delivery and respects gated modes", async () => {
  const f = fixture({
    reply: { mode: "live", maxBytes: 999, expiresAt: new Date("2035-01-01T10:10:00Z") },
    delivery: "accepted",
  });
  const html = renderToStaticMarkup(await f.render());
  assert.match(html, /<textarea/);
  assert.match(html, /Send reply/);
  assert.match(html, /0 \/ 999 bytes/);
  assert.match(html, /Accepted by Meta/);
  assert.match(html, /Reply by Jan 1, 2035/);
  assert.doesNotMatch(html, /Delivered|Simulate reply|Reply in Meta Business Suite/);
  f.state.locale = "es";
  assert.match(renderToStaticMarkup(await f.render()), /Enviar respuesta/);
  for (const mode of ["disabled", "paused", "expired", "uncertain", "unavailable"]) {
    f.state.reply.mode = mode;
    assert.doesNotMatch(renderToStaticMarkup(await f.render()), /<textarea|Enviar respuesta/);
  }
});
