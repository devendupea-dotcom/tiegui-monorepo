import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const fileName = "lead-conversation-tabs.tsx";
const source = readFileSync(new URL("../app/app/jobs/[jobId]/" + fileName, import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
  fileName, compilerOptions: {
    jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
  },
});

function fixture(initial) {
  const href = tab => `/app/jobs/lead-a?tab=${tab}&orgId=one&mobile=1&fromLeads=%2Fapp%2Fjobs%3Fpage%3D2&messagePage=3`;
  const links = { initial, messages: href("messages"), notes: href("notes") };
  const history = [href(initial || "overview")];
  let index = 0, currentPanel;
  const state = new Map();
  const location = { get search() { return new URL(history[index], "https://local.invalid").search; } };
  const dependencies = {
    "next/link": { default: "link" },
    "next/navigation": { useSearchParams: () => new URLSearchParams(location.search) },
    "react/jsx-runtime": { jsx: (type, props) => ({ type, ...props }) },
    react: {
      useState: initialValue => {
        if (!state.has(currentPanel)) state.set(currentPanel, initialValue);
        return [state.get(currentPanel), value => state.set(currentPanel, value)];
      },
    },
  };
  const exports = {};
  runInNewContext(outputText, {
    exports, require: name => dependencies[name], URLSearchParams,
    window: { location, history: {
      pushState(_state, _title, path) { history.splice(++index, Infinity, path); },
    } },
  });
  const chips = () => exports.LeadConversationLinks({ links });
  return {
    links, history, chips,
    move(n) { index += n; },
    click(tab) {
      let prevented = false;
      chips().find(link => link.href === links[tab]).onNavigate({ preventDefault: () => { prevented = true; } });
      return prevented;
    },
    returnPath: () => exports.LeadReturnPath({ links, fallback: "overview" }).value,
    panel(tab, children) {
      currentPanel = tab;
      return exports.LeadConversationPanel({ initial, tab, children });
    },
  };
}

test("both conversation entry points use native history and retain scoped pagination and drafts", () => {
  for (const initial of ["messages", "notes"]) {
    const other = initial === "notes" ? "messages" : "notes";
    const f = fixture(initial);
    const draft = { text: "Unsent idea" };
    assert.equal(f.panel(initial, draft).hidden, false);
    assert.equal(f.panel(other), null, "defer the hidden thread until it can measure its scroll height");
    assert.ok(f.chips().every(link => link.prefetch === false && link.scroll === false));
    assert.equal(f.click(other), true);
    assert.equal(f.history[1], f.links[other]);
    assert.equal(f.returnPath(), f.links[other]);
    assert.equal(f.panel(other).hidden, false);
    const hidden = f.panel(initial, draft);
    assert.equal(hidden.children, draft);
    assert.equal(hidden.hidden, true);
    assert.equal(hidden.style.display, "none");
    assert.equal(f.click(other), true);
    assert.equal(f.history.length, 2, "the active tab must not add duplicate history");
    f.move(-1);
    assert.equal(f.panel(initial, draft).hidden, false);
    assert.equal(f.panel(other).hidden, true);
    assert.equal(f.returnPath(), f.links[initial]);
    f.move(1);
    assert.equal(f.chips().find(link => link["aria-current"] === "page").href, f.links[other]);
    assert.equal(f.click(initial), true);
    assert.equal(f.history[2], f.links[initial]);
  }
});

test("unloaded conversation tabs retain ordinary server navigation and action return paths", () => {
  const f = fixture(null);
  assert.equal(f.click("messages"), false);
  assert.equal(f.click("notes"), false);
  assert.equal(f.history.length, 1);
  assert.equal(f.returnPath(), "overview");
});

test("conversation data is bounded, scoped and remains behind lead access checks", () => {
  const page = readFileSync(new URL("../app/app/jobs/[jobId]/page.tsx", import.meta.url), "utf8");
  assert.ok(page.indexOf("if (!workerAllowed)") < page.indexOf("take: conversationTab ?"));
  assert.match(page, /messages: \{\s+where: \{ orgId: scope.orgId \}/);
  assert.match(page, /take: conversationTab \? messagePageSize \+ 1 : 1/);
  assert.match(page, /messageCount = lead.messages.length > messagePageSize\s+\? await prisma.message.count/);
  assert.match(page, /threadMessages = messagePage > 1\s+\? await prisma.message.findMany/);
  assert.match(page, /threadWhere = \{ orgId: scope.orgId, leadId: lead.id \}/);
  assert.match(page, /readOnlyHistory=\{messagePage > 1\}/);
  assert.match(page, /conversationKey = JSON.stringify\(\[scope.orgId, lead.id, viewer.id\]\)/);
  assert.match(page, /action=\{addJobNoteAction\}[\s\S]*?value=\{notesHref\}/);
});
