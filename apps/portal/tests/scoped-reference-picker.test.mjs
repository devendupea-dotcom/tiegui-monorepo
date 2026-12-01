import test from "node:test";
import assert from "node:assert/strict";
import { normalizeScopedReferenceQuery, retainSelectedReferenceOptions } from "../lib/scoped-reference-picker.ts";

test("selected older records remain visible during another search without adding other cached records", () => {
  const recent = { id: "recent", label: "Recent" };
  const picked = { id: "older", label: "Picked older reference" };
  const wrong = { id: "old-unselected", label: "Should not be surfaced" };
  assert.deepEqual(retainSelectedReferenceOptions([recent], ["older", "older", "recent"], [picked, wrong]), [picked, recent]);
  assert.deepEqual(retainSelectedReferenceOptions([], [picked.id], [picked, wrong]), [picked]);
  assert.deepEqual(retainSelectedReferenceOptions([recent], ["unknown"], [picked]), [recent]);
});

test("reference queries normalize user search and stay bounded at 100 characters", () => {
  assert.equal(normalizeScopedReferenceQuery("   Fixture  250    "), "Fixture 250");
  assert.equal(normalizeScopedReferenceQuery("x".repeat(5_000)).length, 100);
});
