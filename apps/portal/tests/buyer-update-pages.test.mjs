import assert from "node:assert/strict";
import test from "node:test";
import {
  buyerUpdatePageSize,
  getBuyerUpdatePage,
  getBuyerUpdateView,
  getBuyerUpdateWhere,
} from "../app/app/builder/buyer-update-pages.ts";

test("buyer review query is explicitly project-scoped independently of history", () => {
  assert.equal(getBuyerUpdateView(["review"]), "all");
  assert.equal(getBuyerUpdateView("review"), "review");
  assert.deepEqual(getBuyerUpdateWhere("our-project", "review"), {
    buyerProjectId: "our-project",
    kind: "BUYER",
    reviewedAt: null,
  });
  assert.deepEqual(getBuyerUpdateWhere("our-project", "all"), { buyerProjectId: "our-project" });
});
test("buyer update pages can reach older history and retain a bounded window", () => {
  assert.equal(buyerUpdatePageSize, 20);
  assert.deepEqual(getBuyerUpdatePage("51", 1001), { page: 51, max: 51, skip: 1000, from: 1001, through: 1001 });
  assert.deepEqual(getBuyerUpdatePage("999", 980), { page: 49, max: 49, skip: 960, from: 961, through: 980 });
  assert.deepEqual(getBuyerUpdatePage(["3"], 0), { page: 1, max: 1, skip: 0, from: 0, through: 0 });
  assert.equal(getBuyerUpdatePage("1e2", 1001).page, 1);
});
