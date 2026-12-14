import assert from "node:assert/strict";
import test from "node:test";
import {
  endeavorBuyerBrand,
  getBuyerProjectMetadata,
  isEndeavorBuyerProject,
} from "../lib/buyer-project-brand.ts";

test("only a private project from the configured Endeavor workspace uses Endeavor branding", () => {
  assert.equal(isEndeavorBuyerProject("fixture-endeavor", "fixture-endeavor"), true);
  assert.equal(isEndeavorBuyerProject("fixture-other", "fixture-endeavor"), false);
  assert.equal(isEndeavorBuyerProject("fixture-endeavor", ""), false);
  assert.equal(isEndeavorBuyerProject("", ""), false);
});

test("Endeavor metadata uses the Endeavor icon and doesn't expose project information", () => {
  const metadata = getBuyerProjectMetadata(true);
  assert.deepEqual(metadata.title, { absolute: "My Home Project | Endeavor Homes NW" });
  assert.deepEqual(metadata.icons, { icon: endeavorBuyerBrand.icon, apple: endeavorBuyerBrand.icon });
  assert.equal(metadata.referrer, "no-referrer");
  assert.deepEqual(metadata.robots, { index: false, follow: false });
  assert.doesNotMatch(JSON.stringify(metadata), /TieGui/i);
});

test("unavailable and other workspaces' project links do not show Endeavor branding", () => {
  const metadata = getBuyerProjectMetadata(false);
  assert.deepEqual(metadata.title, { absolute: "Private Home Project" });
  assert.doesNotMatch(JSON.stringify(metadata), /Endeavor|TieGui/i);
});
