import assert from "node:assert/strict";
import test from "node:test";
import { parseWorkspaceAccent, workspaceAccentStorageKey, workspaceAccents } from "../lib/workspace-accent.ts";

test("workspace accents accept only the curated palette and reset invalid values to Forest", () => {
  for (const accent of workspaceAccents) assert.equal(parseWorkspaceAccent(accent), accent);
  for (const invalid of [null, "", "blue", "url(foo)", {}, "OCEAN"]) assert.equal(parseWorkspaceAccent(invalid), "forest");
});

test("accent storage separates accounts in the same browser", () => {
  assert.equal(workspaceAccentStorageKey("user-one"), "tiegui-workspace-accent:user-one");
  assert.notEqual(workspaceAccentStorageKey("user-two"), workspaceAccentStorageKey("user-one"));
});
