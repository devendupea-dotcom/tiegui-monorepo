import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { runInNewContext } from "node:vm";

const require = createRequire(import.meta.url);
const ts = require("typescript");

function compile(file) {
  const source = readFileSync(new URL("../" + file, import.meta.url), "utf8");
  const { outputText, diagnostics } = ts.transpileModule(source, {
    fileName: file,
    reportDiagnostics: true,
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  assert.equal(diagnostics.length, 0, file);
  return (dependencies = {}, clock = Date) => {
    const exports = {};
    runInNewContext(outputText, { exports, Date: clock, URL, URLSearchParams, require: (name) => dependencies[name] ?? require(name) });
    return exports;
  };
}

const dates = compile("lib/calendar/dates.ts")();
const workspace = compile("lib/workspace-tools.ts")();
const page = compile("app/hq/calendar/page.tsx");
const jsx = (type, props) => ({ type, ...props });
const flatten = (node) => Array.isArray(node) ? Array.from(node).flatMap(flatten)
  : node && typeof node === "object" ? [node, ...flatten(node.children)] : [node];

class Clock extends Date {
  constructor(...args) {
    super(...(args.length ? args : ["2027-01-01T03:30:00Z"])); // Still Dec 31 in Pacific time.
  }
}

async function schedule(params, events = [], count = events.length) {
  const prisma = {
    organization: { findMany: async () => [{ id: "cedar", name: "Cedar" }] },
    user: { findMany: async () => [] },
    lead: { findMany: async () => [], count: async () => 0 },
    event: { findMany: async () => events, count: async () => count },
  };
  const component = page({
    "react/jsx-runtime": { jsx, jsxs: jsx, Fragment: "fragment" },
    "next/link": { default: "a" },
    "../hq.module.css": { default: {} },
    "./calendar.module.css": { default: {} },
    "@/lib/session": { requireInternalUser: async (path) => assert.equal(path, "/hq/calendar") },
    "@/lib/prisma": { prisma },
    "@/lib/calendar/dates": dates,
    "@/lib/workspace-tools": workspace,
    "@/lib/hq": { formatDateTime: String, formatLabel: String },
    "../lead-queues": { followUpsInRange: () => ({}) },
    "@/lib/manual-follow-up": compile("lib/manual-follow-up.ts")(),
  }, Clock);
  const nodes = flatten(await component.default({ searchParams: Promise.resolve(params) }));
  const grid = nodes.find((node) => node?.["aria-label"] === "Choose a day");
  assert.ok(grid);
  const links = flatten(grid).filter((node) => node?.type === "a");
  const linkTo = (label) => nodes.find((node) => node?.type === "a" && node.children === label)?.href;
  return { nodes, links, linkTo };
}

const query = (href) => Object.fromEntries(new URL(href, "https://local.invalid").searchParams);
const key = (link) => query(link.href).date;

test("HQ renders every empty date across a year change and preserves filters on day links", async () => {
  const filters = { orgId: "cedar", assignedToUserId: "unassigned", mobile: "1" };
  for (const days of [7, 14, 30]) {
    const { nodes, links, linkTo } = await schedule({ ...filters, date: "2026-12-30", days: String(days) });
    assert.ok(nodes.includes("No events in this date range."));
    assert.equal(links.length, days);
    assert.equal(key(links.find((link) => link["aria-current"] === "date")), "2026-12-31");
    assert.equal(key(links.find((link) => link["data-selected"])), "2026-12-30");
    for (const [index, link] of links.entries()) {
      const date = new Date(Date.UTC(2026, 11, 30 + index)).toISOString().slice(0, 10);
      assert.match(link.href, /^\/hq\/calendar\?/);
      assert.deepEqual(query(link.href), { ...filters, days: "1", date });
      assert.equal(link.prefetch, false);
    }
    assert.deepEqual(query(linkTo("Open workspace calendar")), { orgId: "cedar", mobile: "1", date: "2026-12-30", view: days === 7 ? "week" : "month" });
  }
});

test("day view keeps the surrounding week and stays in HQ for an unknown workspace", async () => {
  const { links, linkTo } = await schedule({ days: "1", date: "2027-01-01", orgId: "unknown" });
  assert.equal(links.length, 7);
  assert.equal(key(links[0]), "2026-12-27");
  assert.equal(key(links[6]), "2027-01-02");
  assert.equal(links[5]["data-selected"], true);
  assert.deepEqual(query(linkTo("View week")), { orgId: "unknown", days: "7", date: "2026-12-27" });
  assert.equal(linkTo("Open workspace calendar"), undefined);
});

test("HQ marks Pacific event dates only when the agenda covers the entire grid", async () => {
  const events = [{ id: "demo", org: { name: "Cedar" }, title: "Inspection", type: "JOB", startAt: new Date("2027-01-01T03:00:00Z") }];
  const marked = ({ links }) => links.filter((link) => link["aria-label"].includes("scheduled")).map(key);
  assert.deepEqual(marked(await schedule({}, events)), ["2026-12-31"]);
  assert.deepEqual(marked(await schedule({}, events, 101)), []);
  assert.deepEqual(marked(await schedule({ days: "1" }, events)), []);
});
