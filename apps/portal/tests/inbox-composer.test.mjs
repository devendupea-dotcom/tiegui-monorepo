import assert from "node:assert/strict";
import test from "node:test";
import { beginComposerSend, finishComposerSend, emptyComposer } from "../lib/inbox-composer.ts";

test("network uncertainty preserves the draft and reuses the operation on retry", () => {
  const sending = beginComposerSend({ ...emptyComposer, draft: "  Please call tomorrow  " }, "org/customer-a", () => "first");
  const failed = finishComposerSend(sending, sending.attempt, "Could not confirm", false);
  assert.equal(failed.draft, "  Please call tomorrow  ");
  assert.equal(failed.sending, false);
  const retry = beginComposerSend(failed, "org/customer-a", () => { throw Error("Must reuse identity"); });
  assert.equal(retry.attempt.idempotencyKey, "first");
});

test("acknowledgment clears only the sent draft and allows an intentional identical new message", () => {
  const sending = beginComposerSend({ ...emptyComposer, draft: "Hello" }, "org/a", () => "one");
  const done = finishComposerSend(sending, sending.attempt, "Queued", true);
  assert.equal(done.draft, "");
  assert.equal(done.attempt, null);
  const next = beginComposerSend({ ...done, draft: "Hello" }, "org/a", () => "two");
  assert.equal(next.attempt.idempotencyKey, "two");
});

test("edited text and another customer's draft survive a late completion", () => {
  const sending = beginComposerSend({ ...emptyComposer, draft: "First draft" }, "org/a", () => "one");
  const other = beginComposerSend({ ...emptyComposer, draft: "Other customer" }, "org/b", () => "two");
  assert.equal(finishComposerSend({ ...sending, draft: "New notes" }, sending.attempt, "Sent", true).draft, "New notes");
  assert.equal(finishComposerSend(other, sending.attempt, "Sent", true), other);
});

test("double taps are ignored while sending and changed retry content gets a new identity", () => {
  const sending = beginComposerSend({ ...emptyComposer, draft: "Hello" }, "org/a", () => "one");
  assert.equal(beginComposerSend(sending, "org/a", () => { throw Error("Duplicate send"); }), sending);
  const failed = finishComposerSend(sending, sending.attempt, "Failed", false);
  assert.equal(beginComposerSend({ ...failed, draft: "Changed" }, "org/a", () => "two").attempt.idempotencyKey, "two");
});

test("a confirmed delivery failure retains text but permits a new deliberate send", () => {
  const sending = beginComposerSend({ ...emptyComposer, draft: "Hello" }, "org/a", () => "one");
  const failed = finishComposerSend(sending, sending.attempt, "Delivery failed", false, false);
  assert.equal(failed.draft, "Hello");
  assert.equal(beginComposerSend(failed, "org/a", () => "two").attempt.idempotencyKey, "two");
});
