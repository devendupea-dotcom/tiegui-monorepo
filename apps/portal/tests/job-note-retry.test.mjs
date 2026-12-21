import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";

function load(path, modules) {
  const source = readFileSync(new URL("../" + path, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    fileName: path, compilerOptions: {
      jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
    },
  });
  const exports = {};
  runInNewContext(outputText, { exports, require: name => modules[name] });
  return exports;
}

test("the original receipt replays only the same authorized note for that job, actor and workspace", async () => {
  const receipts = new Map(), notes = [];
  const tx = {
    clientMutationReceipt: {
      createMany({ data }) {
        const key = JSON.stringify([data.orgId, data.idempotencyKey]);
        if (receipts.has(key)) return { count: 0 };
        receipts.set(key, { ...data, id: key, responseJson: null });
        return { count: 1 };
      },
      findUnique({ where: { orgId_idempotencyKey: { orgId, idempotencyKey } } }) {
        return receipts.get(JSON.stringify([orgId, idempotencyKey]));
      },
      update({ where: { id }, data }) { Object.assign(receipts.get(id), data); },
    },
    leadNote: { create({ data }) { notes.push(data); return { ...data, id: String(notes.length) }; } },
  };
  const { saveJobNote } = load("lib/save-job-note.ts", {
    "./app-api-error": load("lib/app-api-error.ts", {}),
    "./client-mutation-receipts": load("lib/client-mutation-receipts.ts", {}),
    "./prisma": { prisma: { $transaction: callback => callback(tx) } },
  });
  const input = { orgId: "maple", leadId: "gate", userId: "tester", body: "Gate locked", key: "abc-123" };
  const first = await saveJobNote(input);
  assert.equal((await saveJobNote(input)).note.id, first.note.id);
  await assert.rejects(saveJobNote({ ...input, body: "Gate open" }), e => e.status === 422);
  assert.equal(notes.length, 1);
  for (const changes of [{ userId: "supervisor" }, { leadId: "fence" }, { orgId: "cedar" }, { key: "abc-124" }]) {
    assert.notEqual((await saveJobNote({ ...input, ...changes })).note.id, first.note.id);
  }
  assert.equal(notes.length, 5);
});

// Exercise the hook with in-memory state. No browser storage or network access.
function editorFixture(outcomes) {
  const state = [], attempts = [];
  let cursor = 0, refreshes = 0;
  const { useJobNoteEditor: evaluateEditor } = load("app/app/jobs/job-note-editor.tsx", {
    "react/jsx-runtime": {},
    react: {
      useState(initial) {
        const n = cursor++;
        if (!(n in state)) state[n] = initial;
        return [state[n], value => { state[n] = value; }];
      },
      useRef(initial) {
        const n = cursor++;
        return state[n] ??= { current: initial };
      },
    },
    "next-intl": { useLocale: () => "en" },
    "next/navigation": { useRouter: () => ({ refresh() { refreshes++; } }) },
    "../../offline-sync-bootstrap": { useOutboxOwner: () => "tester" },
    "../_lib/offline-outbox": {
      newJobNote: (userId, jobId, body) => ({ userId, jobId, body, key: crypto.randomUUID() }),
      submitJobNote: async note => { attempts.push(note); return outcomes.shift(); },
    },
  });
  return {
    attempts, refreshes: () => refreshes,
    editor() { cursor = 0; return evaluateEditor("gate", false); },
  };
}

test("retrying a transcribed note never erases an unrelated draft or falsely confirms a failed save", async () => {
  const flow = editorFixture(["unconfirmed", "saved", "saved"]);
  flow.editor().edit("Typed draft");
  await flow.editor().save("Transcribed update");
  assert.equal(flow.editor().retry.voice, true);
  assert.match(flow.editor().message, /unconfirmed/);
  assert.equal(flow.refreshes(), 0);
  await flow.editor().save();
  assert.equal(flow.attempts[0], flow.attempts[1]);
  assert.equal(flow.attempts[1].body, "Transcribed update");
  assert.equal(flow.editor().text, "Typed draft");
  assert.equal(flow.editor().message, "Note saved.");
  await flow.editor().save();
  assert.equal(flow.attempts[2].body, "Typed draft");
  assert.notEqual(flow.attempts[1].key, flow.attempts[2].key);
  assert.equal(flow.editor().text, "");
  assert.equal(flow.refreshes(), 2);
});

test("double taps are locked, undoing edits keeps a retry key, and new edits get a new key", async () => {
  const flow = editorFixture(["unconfirmed", "unconfirmed", "queued"]);
  flow.editor().edit("Initial");
  await Promise.all([flow.editor().save(), flow.editor().save()]);
  assert.equal(flow.attempts.length, 1);
  flow.editor().edit("Initial!");
  assert.equal(flow.editor().retry, null);
  flow.editor().edit("Initial");
  await flow.editor().save();
  assert.equal(flow.attempts[0], flow.attempts[1]);
  flow.editor().edit("New intent");
  await flow.editor().save();
  assert.notEqual(flow.attempts[1].key, flow.attempts[2].key);
  assert.equal(flow.attempts[2].body, "New intent");
  assert.equal(flow.editor().message, "");
  assert.equal(flow.refreshes(), 0);
});
