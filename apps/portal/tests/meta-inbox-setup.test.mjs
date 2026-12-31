import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import * as jsx from "react/jsx-runtime";
import { Children, createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as connection from "../app/hq/businesses/[orgId]/meta-inbox/connection.ts";

const row = {
  id: "row",
  channel: "INSTAGRAM",
  accountId: "99999999999999999",
  label: "Demo landscaping",
  active: true,
  replyMode: "disabled",
  linkedAt: new Date("2026-01-01T00:00:00Z"),
  lastReceivedAt: null,
};
const target = {
  operation: "disconnect",
  id: row.id,
  version: row.linkedAt.toISOString(),
};
function form(overrides = {}) {
  const result = new FormData();
  for (const [key, value] of Object.entries({
    channel: row.channel,
    accountId: row.accountId,
    label: row.label,
    authorized: "yes",
    ...overrides,
  }))
    result.append(key, value);
  return result;
}
test("a new Meta account needs a unique channel and ID, a name and explicit permission", () => {
  const link = (data) =>
    connection.readConnectionChange({ operation: "link" }, data, []);
  assert.deepEqual(link(form()), {
    action: "link",
    channel: "INSTAGRAM",
    accountId: row.accountId,
    label: row.label,
    authorized: true,
    expectedLinkedAt: null,
  });
  for (const invalid of [
    { authorized: "" },
    { channel: "OTHER" },
    { accountId: "0" },
    { accountId: "01" },
    { accountId: "1e20" },
    { accountId: "2".repeat(33) },
    { label: "   " },
    { label: "a".repeat(81) },
    { label: "Fake\u202Ename" },
  ])
    assert.equal(link(form(invalid)), null);
  const duplicate = form();
  duplicate.append("authorized", "yes");
  assert.equal(link(duplicate), null);
  for (const active of [true, false])
    assert.equal(
      connection.readConnectionChange({ operation: "link" }, form(), [
        { ...row, active },
      ]),
      null,
    );
});
test("disconnect and restore resolve the current scoped row, never browser-supplied details", () => {
  const read = (action, data, rows = [row]) =>
    connection.readConnectionChange(action, data, rows);
  const tampered = form({
    channel: "FACEBOOK",
    accountId: "123",
    label: "Wrong",
  });
  assert.deepEqual(read(target, tampered), {
    action: "disconnect",
    channel: row.channel,
    accountId: row.accountId,
    label: row.label,
    authorized: true,
    expectedLinkedAt: target.version,
  });
  const restore = { ...target, operation: "restore" };
  const disconnected = [{ ...row, active: false }];
  assert.equal(read(restore, form(), disconnected).action, "link");
  assert.equal(read(restore, form()), null);
  assert.equal(read(target, form(), disconnected), null);
  assert.equal(read(target, form({ authorized: "no" })), null);
  assert.equal(read(restore, form({ authorized: "no" }), disconnected), null);
  assert.equal(read(target, form(), []), null);
  assert.equal(read({ ...target, id: "other" }, form()), null);
  assert.equal(read({ ...target, version: "old" }, form()), null);
  assert.equal(read({ ...target, operation: "replace" }, form()), null);
});

function component(file, deps = {}) {
  const code = ts.transpileModule(
    readFileSync(new URL("../" + file, import.meta.url), "utf8"),
    {
      fileName: file,
      compilerOptions: {
        jsx: ts.JsxEmit.ReactJSX,
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    },
  ).outputText;
  const exports = {};
  const modules = {
    "react/jsx-runtime": jsx,
    "next/link": {
      default: ({ href, children }) => createElement("a", { href }, children),
    },
    ...deps,
  };
  runInNewContext(code, {
    exports,
    require: (name) => {
      assert.ok(modules[name], name);
      return modules[name];
    },
  });
  return exports.default;
}
function forms(node) {
  if (!node?.props) return [];
  if (node.type === "form") return [node.props.action];
  return Children.toArray(node.props.children).flatMap(forms);
}
test("HQ checks the actor and workspace on render and again when a form is posted", async () => {
  const org = { id: "demo", name: "Demo" };
  let current = org,
    role = "INTERNAL",
    enabled = true,
    accounts = [];
  const writes = [];
  const Page = component("app/hq/businesses/[orgId]/meta-inbox/page.tsx", {
    "next/cache": { revalidatePath() {} },
    "next/navigation": {
      notFound() {
        throw Error("unavailable");
      },
      redirect(path) {
        throw Error(path);
      },
    },
    "@/lib/session": {
      requireInternalUser: async () => ({ id: "test", role }),
    },
    "@/lib/prisma": {
      prisma: {
        organization: {
          findUnique: async ({ where }) =>
            where.id === org.id ? current : null,
        },
      },
    },
    "@/lib/hq": { formatDateTime: () => "" },
    "@/lib/meta-inbox-store": {
      listMetaAccounts: async () => accounts,
      metaInboxConfigured: () => enabled,
      configureMetaAccount: async (actor, input) => {
        writes.push({ actor, input });
        return true;
      },
    },
    "@/components/forms/pending-submit-button": { default: "button" },
    "../../../hq.module.css": { default: {} },
    "./connection.module.css": { default: {} },
    "./connection": connection,
  });
  const show = async (orgId = org.id) =>
    Page({
      params: Promise.resolve({ orgId }),
      searchParams: Promise.resolve({}),
    });
  await assert.rejects(show("../other"), /unavailable/);
  const [save] = forms(await show());
  role = "CLIENT";
  await assert.rejects(show(), /unavailable/);
  await assert.rejects(save(form()), /unavailable/);
  role = "INTERNAL";
  current = null;
  await assert.rejects(save(form()), /unavailable/);
  current = org;
  accounts = null;
  await assert.rejects(save(form()), /unavailable/);
  accounts = [];
  enabled = false;
  assert.equal(forms(await show()).length, 0);
  await assert.rejects(save(form()), /error=invalid/);
  assert.equal(writes.length, 0);
  enabled = true;
  await assert.rejects(
    save(form({ orgId: "other", replyMode: "live" })),
    /#meta-accounts/,
  );
  assert.equal(writes.length, 1);
  assert.equal(writes[0].actor.orgId, org.id);
  assert.equal(writes[0].actor.id, "test");
  assert.equal("replyMode" in writes[0].input, false);
  accounts = [row];
  enabled = false;
  const actions = forms(await show());
  assert.equal(actions.length, 1);
  await assert.rejects(actions[0](form()), /#meta-accounts/);
  assert.equal(writes[1].input.action, "disconnect");

  enabled = true;
  const render = async (replyMode, active = true) => {
    accounts = [{ ...row, active, replyMode }];
    return renderToStaticMarkup(await show());
  };
  const live = await render("live");
  assert.match(live, /Inbox linked/);
  assert.match(live, /Live for eligible conversations/);
  assert.match(live, /24 hours of an eligible customer message/);
  assert.match(live, /separate written approval/);
  assert.match(live, /Verify incoming delivery first/);
  assert.match(live, /authorize the Page access token/);
  assert.doesNotMatch(live, /name="(?:replyMode|accessToken|password)"/);
  assert.match(await render("paused"), /Paused for review/);
  assert.match(
    await render("practice"),
    /No message goes to Meta or a customer/,
  );
  assert.match(await render("disabled"), /In-app replies · Off/);
  assert.doesNotMatch(await render("practice"), /24 hours/);
  enabled = false;
  assert.doesNotMatch(await render("live"), /Live for eligible conversations/);
  enabled = true;
  assert.doesNotMatch(
    await render("live", false),
    /Live for eligible conversations/,
  );
});
test("Settings gives read-only guidance for each connection state without revealing provider IDs", () => {
  const Card = component("app/app/settings/meta-inbox-card.tsx");
  const render = (accounts, configured = true, spanish = false) =>
    renderToStaticMarkup(
      createElement(Card, {
        accounts,
        configured,
        spanish,
        href: "/app/inbox/meta?orgId=demo",
      }),
    );
  assert.match(render([{ ...row, active: false }]), /No accounts linked/);
  assert.match(render([row], false), /messages are paused/);
  assert.doesNotMatch(
    render([{ ...row, replyMode: "live" }], false),
    /manual text reply/,
  );
  assert.match(render([row]), /No messages received yet/);
  assert.match(render([row], true, true), /Abrir bandeja de Meta/);
  const ready = render([{ ...row, lastReceivedAt: new Date() }]);
  assert.match(ready, /Inbox linked · Instagram/);
  assert.match(
    ready,
    /verify business authorization and Meta messaging permissions/,
  );
  assert.match(ready, /href="\/app\/inbox\/meta\?orgId=demo"/);
  assert.doesNotMatch(ready, /<form|<input|<button|9999999|Demo landscaping/);
});

test("Settings separates incoming events from account-specific practice, approval and live windows", () => {
  const Card = component("app/app/settings/meta-inbox-card.tsx");
  const render = (accounts, spanish = false) =>
    renderToStaticMarkup(
      createElement(Card, {
        accounts,
        configured: true,
        spanish,
        href: "/app/inbox/meta?orgId=demo",
      }),
    );
  const live = { ...row, channel: "FACEBOOK", replyMode: "live" };
  const paused = { ...row, replyMode: "paused", lastReceivedAt: new Date() };
  const practice = { ...row, replyMode: "practice" };
  const mixed = render([live, practice]);
  assert.match(mixed, /Messenger · <\/strong>Owners and admins/);
  assert.match(mixed, /within 24 hours of an eligible customer message/);
  assert.match(mixed, /Instagram · <\/strong>Practice only/);
  assert.match(mixed, /never reach customers/);
  assert.match(render([paused]), /Paused for review/);
  assert.doesNotMatch(
    render([paused, { ...live, active: false }]),
    /manual text reply|Messenger/,
  );
  assert.match(render([paused], true), /En revisión/);
  assert.match(render([practice], true), /Solo práctica/);
  assert.doesNotMatch(render([practice]), /24 hours/);
  assert.equal(
    render([practice, { ...practice, channel: "FACEBOOK" }]).split(
      "Practice only",
    ).length,
    2,
  );
  assert.match(render([live], true), /24 horas/);
  assert.match(render([row], true), /permisos de Meta/);
  assert.doesNotMatch(mixed, /<form|<input|<button|9999999|Demo landscaping/);
});
