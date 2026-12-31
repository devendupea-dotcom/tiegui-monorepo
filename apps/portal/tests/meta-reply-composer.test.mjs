import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import {
  byteLength,
  draftChanged,
  newDraft,
  prepareReply,
  replyIdentity,
} from "../app/app/inbox/meta/reply-state.ts";

const target = {
  orgId: "landscape",
  actorId: "alex",
  threadId: "ig2",
  version: 4,
  mode: "practice",
  maxBytes: 999,
  expiresAt: null,
};
const draft = newDraft(target, "  Thursday is available.  ");
const unexpected = () => assert.fail("Should not create a new operation");

test("manual text replies use UTF-8 byte limits and refuse blank or expired messages", () => {
  assert.equal(byteLength("🚜é"), 6);
  for (const text of ["  ", "é".repeat(500), "🚜".repeat(250)]) {
    assert.equal(prepareReply(newDraft(target, text), target, unexpected), null);
  }
  const text = "🚜".repeat(249) + "abc";
  assert.equal(prepareReply(newDraft(target, text), target, () => "first").body, text);
  const expired = { ...target, mode: "live", expiresAt: Date.now() - 1 };
  assert.equal(prepareReply(newDraft(expired, "Hello"), expired, unexpected), null);
});

test("a changed person, workspace, conversation, revision or delivery mode cannot submit an old draft", () => {
  for (const field of ["orgId", "actorId", "threadId"]) {
    const other = { ...target, [field]: "other" };
    assert.notEqual(replyIdentity(other), replyIdentity(target));
    assert.equal(prepareReply(draft, other, unexpected), null);
  }
  for (const change of [{ version: 5 }, { mode: "live" }]) {
    const newer = { ...target, ...change };
    assert.equal(draftChanged(draft, newer), true);
    assert.equal(prepareReply(draft, newer, unexpected), null);
  }
  for (const mode of ["disabled", "paused", "unavailable", "expired", "uncertain"]) {
    const blocked = { ...target, mode };
    assert.equal(prepareReply(newDraft(blocked, "Hi"), blocked, unexpected), null);
  }
  for (const status of ["sending", "stale"])
    assert.equal(prepareReply({ ...draft, status }, target, unexpected), null);
});

test("unknown outcomes retain one operation for the exact same draft and never silently change recipients", () => {
  const attempt = prepareReply(draft, target, () => "key");
  assert.deepEqual(attempt, {
    orgId: "landscape",
    actorId: "alex",
    threadId: "ig2",
    version: 4,
    mode: "practice",
    body: "Thursday is available.",
    clientKey: "key",
  });
  const unknown = { ...draft, attempt, status: "uncertain" };
  assert.equal(prepareReply(unknown, target, unexpected), attempt);
  assert.equal(prepareReply({ ...unknown, text: "Different message" }, target, unexpected), null);
  assert.equal(
    prepareReply({ ...unknown, attempt: { ...attempt, actorId: "sam" } }, target, unexpected),
    null,
  );
  assert.equal(prepareReply({ ...unknown, status: "failed" }, target, () => "second").clientKey, "second");
});

const transpile = (file) =>
  ts.transpileModule(readFileSync(new URL("../app/app/inbox/meta/" + file, import.meta.url), "utf8"), {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;
const stateCode = transpile("reply-state.ts");
const componentCode = transpile("reply-composer.tsx");

// Drive click handlers without real network or browser persistence. The same
// captured handler runs twice before the next render to model rapid taps.
function mount(responses) {
  const calls = [];
  const state = [];
  const hooks = [];
  let index = 0;
  let refreshes = 0;
  const transport = {};
  vm.runInNewContext(stateCode, {
    exports: transport,
    TextEncoder,
    async fetch(path, options) {
      calls.push([path, JSON.parse(options.body)]);
      const response = responses.shift();
      if (response instanceof Error) throw response;
      return response;
    },
  });
  const dependencies = {
    react: {
      useState(value) {
        const i = index++;
        if (!(i in state)) state[i] = typeof value === "function" ? value() : value;
        return [
          state[i],
          (next) => {
            state[i] = next;
          },
        ];
      },
      useId: () => "hint",
      useRef: () => (hooks[index++] ??= { current: null }),
      useEffect: () => {},
    },
    "react/jsx-runtime": {
      jsx: (type, props) => ({ type, props }),
      jsxs: (type, props) => ({ type, props }),
    },
    "next/navigation": {
      useRouter: () => ({
        refresh() {
          refreshes++;
        },
      }),
    },
    "./reply-state": transport,
    "./meta.module.css": { default: {} },
  };
  const exports = {};
  vm.runInNewContext(componentCode, {
    exports,
    require: (name) => dependencies[name],
    crypto: globalThis.crypto,
    AbortController,
    window: { setTimeout, clearTimeout },
  });
  function render(next = target) {
    index = 0;
    const fields = [];
    function visit(node) {
      if (!node || !node.props) return;
      fields.push(node);
      [].concat(node.props.children || []).forEach(visit);
    }
    visit(exports.default({ target: next, es: false, participant: "Instagram · 7777", livePaused: false }));
    const buttons = fields.filter((node) => node.type === "button");
    const textarea = fields.find((node) => node.type === "textarea")?.props;
    return {
      textarea,
      buttons,
      action: buttons.at(-1)?.props,
      status: fields.find((node) => node.props.role)?.props.children,
    };
  }
  return { render, calls, refreshes: () => refreshes };
}

test("rapid clicks commit once, an uncertain reply stays visible and retry reuses its key", async () => {
  const c = mount([new Error("network"), Response.json({ status: "simulated" })]);
  const blank = c.render();
  assert.equal(blank.action.disabled, true);
  blank.textarea.onChange({ currentTarget: { value: draft.text } });
  assert.equal(c.calls.length, 0);
  const pending = c.render().action;
  await Promise.all([pending.onClick(), pending.onClick()]);
  assert.equal(c.calls.length, 1);
  assert.equal(c.calls[0][0], "/api/inbox/meta/reply");
  const unknown = c.render();
  assert.match(unknown.status, /unconfirmed/);
  assert.equal(unknown.textarea.value, draft.text);
  assert.equal(unknown.textarea.readOnly, true);
  assert.equal(c.calls.length, 1);
  await unknown.action.onClick();
  assert.deepEqual(c.calls[0], c.calls[1]);
  assert.equal(c.render().textarea.value, "");
  assert.match(c.render().status, /Practice reply saved/);
});

test("a background update needs explicit review before the revised send, and a practice draft cannot turn live", async () => {
  const c = mount([Response.json({ status: "failed" }, { status: 422 })]);
  c.render().textarea.onChange({ currentTarget: { value: "Hello" } });
  const updated = { ...target, version: 5 };
  const stale = c.render(updated);
  assert.match(stale.status, /changed/);
  stale.action.onClick();
  assert.equal(c.calls.length, 0);
  await c.render(updated).action.onClick();
  assert.equal(c.calls[0][1].version, 5);
  assert.equal(c.render(updated).textarea.value, "Hello");
  const live = c.render({ ...updated, mode: "live" });
  assert.equal(live.textarea.readOnly, true);
  assert.match(live.status, /mode changed/);
  live.action.onClick();
  assert.equal(c.calls.length, 1);
});

test("only explicit same-mode acceptance clears the draft and never claims delivery", async () => {
  for (const [response, accepted] of [
    [Response.json({ status: "simulated" }), false],
    [Response.json({ status: "accepted" }, { status: 503 }), false],
    [new Response("<html></html>"), false],
    [Response.json({ status: "accepted" }), true],
  ]) {
    const c = mount([response]);
    const live = { ...target, mode: "live" };
    c.render(live).textarea.onChange({ currentTarget: { value: "Can we visit tomorrow?" } });
    await c.render(live).action.onClick();
    const result = c.render(live);
    assert.equal(!result.textarea.value, accepted);
    assert.match(result.status, accepted ? /Meta accepted.*Delivery is unconfirmed/ : /Reply unconfirmed/);
  }
});
