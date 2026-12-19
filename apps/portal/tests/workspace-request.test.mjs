import assert from "node:assert/strict";
import test from "node:test";
import { workspaceBody, workspaceQuery } from "../lib/workspace-request.ts";

test("dispatch board, lookups and links keep the selected organization", () => {
  const selected = "second & company";
  const board = new URLSearchParams(workspaceQuery(selected, {
    date: "2027-01-12", today: "2027-01-01", orgId: "default",
  }));
  assert.deepEqual(board.getAll("orgId"), [selected]);
  assert.equal(board.get("date"), "2027-01-12");
  assert.equal(board.get("today"), "2027-01-01");
  const lookup = new URLSearchParams(workspaceQuery(selected, { q: "Jordan & Co." }));
  assert.equal(lookup.get("q"), "Jordan & Co.");
  assert.equal(lookup.get("orgId"), selected);
  assert.equal(new URLSearchParams(workspaceQuery(selected)).get("orgId"), selected);
});

test("dispatch writes use the current workspace even with stale draft data", () => {
  const draft = { serviceType: "Repair", orgId: "default", customerId: null };
  assert.deepEqual(JSON.parse(workspaceBody("second", draft)), { ...draft, orgId: "second" });
  assert.equal(draft.orgId, "default");
  const columns = [{ crewId: null, jobIds: ["one", "two"] }];
  assert.deepEqual(JSON.parse(workspaceBody("second", { columns })), { columns, orgId: "second" });
});

test("material and purchase order searches keep filters separate from the workspace", () => {
  const filters = { q: "nails & washers", active: "true", page: "2", jobId: "job-B" };
  assert.deepEqual(Object.fromEntries(new URLSearchParams(workspaceQuery("B", filters))), {
    ...filters, orgId: "B",
  });
  const order = { title: "Supply order", jobId: "job-B", lineItems: [{ name: "Nails", quantity: "2" }] };
  assert.deepEqual(JSON.parse(workspaceBody("B", order)), { ...order, orgId: "B" });
  const material = { name: "Nails", baseCost: "5.00", active: true };
  assert.deepEqual(JSON.parse(workspaceBody("B", material)), { ...material, orgId: "B" });
});
