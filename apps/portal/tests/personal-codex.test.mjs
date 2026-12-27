import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { containsCredential, copyReviewedDraft } from "../lib/codex-draft.ts";

function clipboard(t, writeText) {
  const original = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { clipboard: { writeText } } });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "navigator", original);
    else delete globalThis.navigator;
  });
}

test("only a reviewed draft copies, with exact whitespace and no implicit extra content", async t => {
  const writes = [];
  clipboard(t, text => writes.push(text));
  const draft = "  Revisa este ejemplo.\nWhat is missing?  ";
  assert.equal(await copyReviewedDraft(draft, false), "blocked");
  assert.equal(await copyReviewedDraft("   ", true), "blocked");
  assert.equal(await copyReviewedDraft(draft, true), "copied");
  assert.deepEqual(writes, [draft]);
});

test("common pasted credentials are blocked and a clipboard denial falls back to manual copy", async t => {
  let writes = 0;
  clipboard(t, () => { writes++; throw Error("clipboard denied"); });
  for (const example of ["sk-ant-api03-fixture", "sk-proj-fixture", "api_key: test", "Bearer sample",
    "password=test", "github_pat_example", "-----BEGIN PRIVATE KEY-----"]) {
    assert.equal(await copyReviewedDraft(example, true), "blocked");
  }
  assert.equal(writes, 0);
  assert.equal(containsCredential("Check task-long-string-with-dashes"), false);
  assert.equal(await copyReviewedDraft("Select me", true), "manual");
  assert.equal(writes, 1);
});

test("Codex uses fixed destinations without drafts, provider requests or persisted state", () => {
  const view = readFileSync(new URL("../app/app/settings/ai/codex-panel.tsx", import.meta.url), "utf8");
  const copier = readFileSync(new URL("../lib/codex-draft.ts", import.meta.url), "utf8");
  assert.deepEqual([...view.matchAll(/href=(\S+)/g)].map(m => m[1]), [
    '"codex://threads/new"', '"https://chatgpt.com/codex"',
  ]);
  assert.match(view, /rel="noreferrer noopener"/);
  assert.doesNotMatch(view + copier, /fetch\(|XMLHttpRequest|sendBeacon|window\.open|localStorage|sessionStorage|indexedDB|clipboard\.read|console\./);
});
