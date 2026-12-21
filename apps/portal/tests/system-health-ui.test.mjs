import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { runInNewContext } from "node:vm";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const { createElement } = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

function compile(file) {
  const source = readFileSync(new URL("../" + file, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    fileName: file,
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  return (deps = {}) => {
    const exports = {};
    runInNewContext(outputText, { exports, require: name => deps[name] ?? require(name) });
    return exports;
  };
}

const types = compile("lib/system-health-types.ts")();
const dashboard = compile("app/hq/health/health-dashboard.tsx");
const link = compile("app/hq/health/health-link.tsx");
const checkedAt = "2026-12-21T17:05:00Z";
function issue(area, status) {
  return { id: area, area, status, title: "Sample " + area, detail: "Check status",
    href: null, retryable: true, occurredAt: checkedAt };
}
function report(issues = []) {
  const monitors = types.healthAreas.map(area => ({
    area, href: null, status: issues.find(item => item.area === area)?.status ?? "healthy",
    count: 0, lastRunAt: null, detail: "Sample check",
  }));
  return { checkedAt, monitors, issues, history: [issue("intake", "healthy")] };
}
function render(snapshot, locale = "en", error = null) {
  const { default: Dashboard } = dashboard({
    "@/lib/system-health-types": types,
    "@/lib/dialog-focus": {},
    "./health.module.css": { default: {} },
    "next-intl": { useLocale: () => locale },
    "./use-health": { useHealth(url, parse) {
      assert.equal(url, "/api/hq/health");
      return { data: snapshot && parse(snapshot), error, loading: false };
    } },
  });
  return renderToStaticMarkup(createElement(Dashboard));
}

test("HQ health renders six systems and never treats an unknown first run as healthy or retryable", () => {
  assert.match(render(report()), /6\/6 healthy/);
  const first = render(report([issue("automations", "unknown")]));
  assert.match(first, /Awaiting verification/);
  assert.doesNotMatch(first, /All systems healthy|Needs attention|<dialog/);
  assert.match(render(report(), "es"), /Estado del sistema.*6\/6 en orden.*Historial reciente.*Recuperado/);
});

test("only supported open problems can be retried and historical records stay read-only", () => {
  const snapshot = report([issue("messaging", "critical"), issue("notifications", "warning"), issue("payments", "warning")]);
  const html = render(snapshot);
  assert.equal((html.match(/<dialog/g) || []).length, 2);
  assert.match(html, /No text will be sent/);
  assert.match(html, /Retry delivery/);
  assert.match(html, /current and unread/);
  snapshot.issues.forEach(row => { row.retryable = false; });
  assert.doesNotMatch(render(snapshot), /<dialog/);
});

test("HQ health rejects partial snapshots, unsafe destinations and malformed timestamps", () => {
  const partial = report();
  partial.monitors.pop();
  assert.throws(() => render(partial));
  const duplicate = report();
  duplicate.monitors[0] = duplicate.monitors[1];
  assert.throws(() => render(duplicate));
  const unsafe = report([issue("calendar", "critical")]);
  unsafe.issues[0].href = "//example.test/";
  assert.throws(() => render(unsafe));
  assert.throws(() => render({ ...report(), checkedAt: "invalid" }));
  assert.match(render(null, "en", "access"), /Sign in to HQ/);
  assert.match(render(report(), "en", "unavailable"), /Previous report/);
});

test("HQ header fetches just a count off the dashboard and never duplicates report requests", () => {
  for (const current of [true, false]) {
    const { default: Link } = link({
      "../hq.module.css": { default: {} },
      "next/navigation": { usePathname: () => current ? "/hq/health" : "/hq" },
      "next-intl": { useLocale: () => "es" },
      "./use-health": { useHealth(url, parse) {
        assert.equal(url, current ? null : "/api/hq/health?summary=1");
        return { data: parse({ count: 125 }) };
      } },
    });
    const html = renderToStaticMarkup(createElement(Link));
    if (current) assert.doesNotMatch(html, /por revisar/);
    else assert.match(html, /99\+.*125 por revisar/);
  }
});
