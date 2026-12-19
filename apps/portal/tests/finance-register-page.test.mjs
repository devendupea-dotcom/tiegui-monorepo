import test from "node:test";
import assert from "node:assert/strict";
import { financeRegisterPage, FINANCE_REGISTER_PAGE_SIZE } from "../lib/finance-register-page.ts";

test("finance registers cover more than the old 200-item cap without missing rows", () => {
  const ids = Array.from({ length: 1001 }, (_, i) => i);
  const all = [];
  for (let i = 1; i <= 34; i++) {
    const page = financeRegisterPage(String(i), ids.length);
    all.push(...ids.slice(page.offset, page.offset + FINANCE_REGISTER_PAGE_SIZE));
  }
  assert.deepEqual(all, ids);
  assert.deepEqual(financeRegisterPage("999999999", 1001), {
    page: 34, pageCount: 34, total: 1001, offset: 990, first: 991, last: 1001,
  });
});

test("missing, malformed, or zero pages are safe and empty results show no phantom range", () => {
  for (const value of [null, "", "x", "0", "-20", "1e9"]) {
    assert.equal(financeRegisterPage(value, 1001).page, 1);
  }
  assert.deepEqual(financeRegisterPage("20", 0), {
    page: 1, pageCount: 1, total: 0, offset: 0, first: 0, last: 0,
  });
});
