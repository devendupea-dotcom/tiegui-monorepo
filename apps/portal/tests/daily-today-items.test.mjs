import assert from "node:assert/strict";
import test from "node:test";
import { splitTodayVisits, uniqueTodayItems } from "../app/app/daily-today-items.ts";

test("a customer with two invoices and a conversation retains all three tasks", () => {
  const messages = [{ id: "1", name: "River" }, { id: "1", name: "River" }];
  const invoices = [{ id: "1", name: "River" }, { id: "2", name: "River" }];
  assert.deepEqual([...uniqueTodayItems(messages), ...uniqueTodayItems(invoices)], [messages[0], ...invoices]);
});

test("a next visit outside the six-row preview appears once and keeps the other stops in order", () => {
  const visits = Array.from({ length: 6 }, (_, i) => ({ id: String(i), complete: i < 4, isNext: false }));
  const upcoming = { id: "7", complete: false, isNext: true };
  const { next, rest } = splitTodayVisits([...visits, upcoming, upcoming]);
  assert.deepEqual(next, upcoming);
  assert.deepEqual(rest, visits);
});

test("a completed stop stays in history and an empty schedule invents no visit", () => {
  const done = { id: "1", complete: true, isNext: true };
  assert.deepEqual(splitTodayVisits([done]), { next: undefined, rest: [done] });
  assert.deepEqual(splitTodayVisits([]), { next: undefined, rest: [] });
});
