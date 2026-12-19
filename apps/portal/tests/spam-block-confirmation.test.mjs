import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  isSpamBlockConfirmed, isSpamBlockRequestConfirmed,
} from "../lib/spam-block-confirmation.ts";

test("manual spam block requires an explicit confirmation field", () => {
  for (const body of [null, {}, { confirmSpamBlock: "true" }, { confirmSpamBlock: false }]) {
    assert.equal(isSpamBlockRequestConfirmed(body), false);
  }
  assert.equal(isSpamBlockConfirmed(null), false);
  assert.equal(isSpamBlockConfirmed(""), false);
  assert.equal(isSpamBlockConfirmed("yes"), true);
  assert.equal(isSpamBlockRequestConfirmed({ confirmSpamBlock: true }), true);
});

test("the list, detail and Inbox reject missing confirmation before mutation", () => {
  for (const [file, name, guard] of [
    ["app/app/jobs/page.tsx", "blockSpamLeadFromListAction", "isSpamBlockConfirmed"],
    ["app/app/jobs/[jobId]/page.tsx", "blockSpamLeadAction", "isSpamBlockConfirmed"],
    ["app/app/jobs/[jobId]/page.tsx", "deleteSpamLeadAction", "isSpamBlockConfirmed"],
    ["app/api/leads/[leadId]/spam/route.ts", "POST", "isSpamBlockRequestConfirmed"],
  ]) {
    const action = readFileSync(new URL("../" + file, import.meta.url), "utf8").split("function " + name + "(")[1];
    assert.ok(action && action.indexOf(guard) > 0);
    assert.ok(action.indexOf(guard) < action.indexOf("prisma.$transaction"));
  }
});
