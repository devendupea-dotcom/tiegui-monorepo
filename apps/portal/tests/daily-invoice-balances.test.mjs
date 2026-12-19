import test from "node:test";
import assert from "node:assert/strict";
import { Prisma } from "@prisma/client";
import { registerBalances } from "../app/app/invoices/register-balances.ts";

const invoice = (status, amount) => ({ status, balanceDue: new Prisma.Decimal(amount) });

test("the invoice register shows draft balances separately from unpaid issued balances", () => {
  const rows = [
    invoice("DRAFT", "125.00"),
    invoice("SENT", "0.10"),
    invoice("PARTIAL", "79.75"),
    invoice("OVERDUE", "0.20"),
  ];
  const { toCollect, unsent } = registerBalances(rows);
  assert.equal(toCollect.toFixed(2), "80.05");
  assert.equal(unsent.toFixed(2), "125.00");
  assert.equal(rows[1].balanceDue.toFixed(2), "0.10");
});

test("a draft-only register has no collections and credits cannot offset outstanding invoices", () => {
  const draftOnly = registerBalances([invoice("DRAFT", "45.25")]);
  assert.equal(draftOnly.toCollect.toString(), "0");
  assert.equal(draftOnly.unsent.toString(), "45.25");
  const rows = [invoice("SENT", "6.30"), invoice("PARTIAL", "-4.50"), invoice("PAID", "0")];
  const { toCollect, unsent } = registerBalances(rows);
  assert.equal(toCollect.toFixed(2), "6.30");
  assert.equal(unsent.toString(), "0");
});
