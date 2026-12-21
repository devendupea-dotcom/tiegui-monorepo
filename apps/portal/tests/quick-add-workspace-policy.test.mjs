import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import vm from "node:vm";
import * as workspaceTools from "../lib/workspace-tools.ts";
import { createPaths } from "../lib/today-actions.ts";
import { normalizeManualLeadPhone } from "../lib/phone.ts";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const { renderToStaticMarkup } = require("react-dom/server");

// Render the real menu and toolbar with a selected workspace, without a Next server.
const params = new URLSearchParams("mobile=1&quickAdd=1");
const modules = {
  react: require("react"),
  "react/jsx-runtime": require("react/jsx-runtime"),
  "next/navigation": { useSearchParams: () => params, useRouter: () => ({}) },
  "next/link": { default: ({ href, children }) => modules.react.createElement("a", { href }, children) },
  "next-intl": { useLocale: () => "en" },
  "./client-portal-nav": { navIcons: {} },
  "@/lib/workspace-tools": workspaceTools,
  "@/lib/today-actions": { createPaths },
  "@/lib/phone": { normalizeManualLeadPhone },
};

function load(file, dependencies = modules) {
  const source = readFileSync(new URL("../app/app/" + file + ".tsx", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  vm.runInNewContext(outputText, { exports, require: name => dependencies[name] ?? {}, URLSearchParams });
  return exports;
}
modules["./daily-create-button"] = load("daily-create-button");
const { default: QuickAdd } = load("quick-add-lead-button");
const workspaceRoles = ["WORKER", "WORKER", "READ_ONLY", "OWNER", "ADMIN"].map((role, n) =>
  ({ orgId: String(n), role, allowWorkerLeadCreate: n === 1 }));

function selected(id, options = {}) {
  params.set("orgId", id);
  return QuickAdd({ defaultOrgId: "3", internalUser: false, calendarAccessRole: "OWNER", dailyMenu: true, workspaceRoles, ...options });
}

test("worker with lead entry disabled mounts only the limited menu, even with quickAdd=1", () => {
  const limited = selected("0");
  assert.equal(limited.type, modules["./daily-create-button"].default);
  const menu = renderToStaticMarkup(limited);
  for (const action of ["quickAction=schedule", "quickAction=block", "create=1"]) {
    assert.ok(menu.includes(action + "&amp;orgId=0&amp;mobile=1"));
  }
  assert.match(menu, /\/app\/estimates\?create=1/);
  assert.doesNotMatch(menu, /Add lead|field-notes|invoices/);
  assert.equal(selected("0", { dailyMenu: false }), null);
  assert.equal(selected("2"), null);
  assert.equal(selected("unknown"), null);
});

test("the selected role controls which lead form and invoice links are available", () => {
  const worker = selected("1");
  const menu = renderToStaticMarkup(worker);
  assert.match(menu, /Add lead/);
  assert.match(menu, /field-notes\?orgId=1/);
  assert.doesNotMatch(menu, /invoices/);
  for (const id of ["3", "4", "0"]) {
    const manager = selected(id, { internalUser: id === "0" });
    assert.notEqual(worker.key, manager.key);
    const html = renderToStaticMarkup(manager);
    assert.match(html, /Add lead/);
    assert.match(html, /field-notes/);
    assert.ok(html.includes("/app/invoices?create=1&amp;orgId=" + id + "&amp;mobile=1#create-invoice"));
  }
});

test("dismissing New returns focus to its own trigger and ignores stale close events", () => {
  const events = [];
  const { default: Menu } = load("daily-create-button", {
    ...modules,
    react: {
      useId: () => "create",
      useRef: current => ({ current }),
      useState: value => [value, next => events.push(next)],
    },
  });
  const [button, dialog] = Menu({ orgId: "3" }).props.children;
  button.props.ref.current = { focus: options => events.push(options.preventScroll ? "focus" : "scroll") };
  const element = { close: () => events.push("close") };
  dialog.props.ref.current = element;
  dialog.props.onCancel({ preventDefault: () => events.push("cancel") });
  assert.deepEqual(events, ["cancel", "close", "focus"]);
  events.length = 0;
  dialog.props.onClick({ target: {}, currentTarget: element });
  dialog.props.onClose({ currentTarget: { open: true } });
  assert.deepEqual(events, []);
  dialog.props.onClick({ target: element, currentTarget: element });
  dialog.props.onClose({ currentTarget: { open: false } });
  assert.deepEqual(events, ["close", "focus", false]);
});
