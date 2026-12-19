import assert from "node:assert/strict";
import test from "node:test";
import { hashPassword, isValidPassword, verifyPassword } from "../lib/passwords.ts";

test("new passwords require 15 characters and fit bcrypt without truncation", () => {
  assert.equal(isValidPassword("a".repeat(14)), false);
  assert.equal(isValidPassword("a".repeat(15)), true);
  assert.equal(isValidPassword("a".repeat(72)), true);
  assert.equal(isValidPassword("a".repeat(73)), false);
  assert.equal(isValidPassword("🌿".repeat(14)), false);
  assert.equal(isValidPassword("🌿".repeat(18)), true);
  assert.equal(isValidPassword("🌿".repeat(19)), false);
});

test("shorter existing credentials can still sign in", async () => {
  const hash = await hashPassword("legacy-only");
  assert.equal(await verifyPassword("legacy-only", hash), true);
});

test("hashPassword and verifyPassword round-trip valid credentials", async () => {
  const password = "TieGui123!Secure";
  const hash = await hashPassword(password);

  assert.notEqual(hash, password);
  assert.equal(await verifyPassword(password, hash), true);
  assert.equal(await verifyPassword("wrong-password", hash), false);
});
