import assert from "node:assert/strict";
import test from "node:test";
import {
  dailyNavigation,
  isBuilderWorkspace,
  resolvePortalNavSections,
} from "../lib/portal-navigation.ts";

function hrefsFor(input) {
  return resolvePortalNavSections(input).flatMap((section) =>
    section.links.map((link) => link.href),
  );
}

test("contractor client navigation keeps shared operational modules visible", () => {
  const hrefs = hrefsFor({
    internalUser: false,
    portalVertical: "CONTRACTOR",
  });

  assert.ok(hrefs.includes("/app/dispatch"));
  assert.ok(hrefs.includes("/app/expenses"));
  assert.ok(hrefs.includes("/app/field-notes"));
  assert.ok(hrefs.includes("/app/jobs/records"));
  assert.equal(hrefs.includes("/app/builder"), false);
});

test("homebuilder clients get builder workspace without losing shared modules", () => {
  const hrefs = hrefsFor({
    internalUser: false,
    portalVertical: "HOMEBUILDER",
  });

  assert.equal(isBuilderWorkspace({ internalUser: false, portalVertical: "HOMEBUILDER" }), true);
  assert.ok(hrefs.includes("/app/builder"));
  assert.ok(hrefs.includes("/app/dispatch"));
  assert.ok(hrefs.includes("/app/expenses"));
  assert.ok(hrefs.includes("/app/field-notes"));
});

test("internal preview does not turn on builder-only navigation globally", () => {
  const hrefs = hrefsFor({
    internalUser: true,
    portalVertical: "CONTRACTOR",
  });

  assert.equal(isBuilderWorkspace({ internalUser: true, portalVertical: "HOMEBUILDER" }), false);
  assert.equal(hrefs.includes("/app/builder"), false);
  assert.ok(hrefs.includes("/app/dispatch"));
});

test("Endeavor hides the Customers directory without changing other workspace links", () => {
  for (const internalUser of [true, false]) {
    const scope = { internalUser, portalVertical: "HOMEBUILDER", endeavorOrgId: "endeavor" };
    const other = hrefsFor({ ...scope, orgId: "other" });
    assert.ok(other.includes("/app/customers"));
    assert.deepEqual(hrefsFor({ ...scope, orgId: "endeavor" }), other.filter((href) => href !== "/app/customers"));
    assert.deepEqual(hrefsFor({ ...scope, orgId: null }), other);
    assert.deepEqual(hrefsFor({ ...scope, orgId: null, endeavorOrgId: null }), other);
  }
});

test("Daily list keeps every allowed destination exactly once and groups the same core tabs on phones", () => {
  for (const scope of [
    { internalUser: false, portalVertical: "CONTRACTOR" },
    { internalUser: false, portalVertical: "HOMEBUILDER" },
    { internalUser: true, orgId: "preview", endeavorOrgId: "preview" },
    { internalUser: false, portalVertical: "HOMEBUILDER", endeavorWorkspace: true },
  ]) {
    const source = resolvePortalNavSections(scope);
    const { primarySections, moreSections, mobileTabs } = dailyNavigation(source, scope.endeavorWorkspace);
    const before = source.flatMap(section => section.links);
    const after = [...primarySections, ...moreSections].flatMap(section => section.links);
    assert.deepEqual(after.map(link => link.href).sort(), hrefsFor(scope).sort());
    assert.equal(new Set(after.map(link => link.id)).size, before.length);
    assert.ok(after.every(link => before.includes(link)));
    if (scope.endeavorWorkspace) {
      assert.deepEqual(primarySections, source);
      assert.deepEqual(mobileTabs, []);
      assert.deepEqual(moreSections, []);
    } else {
      assert.deepEqual(mobileTabs.map(link => link.id), ["today", "inbox", "calendar", "jobs"]);
      assert.deepEqual(primarySections[0].links.map(link => link.id), ["today", "inbox", "calendar"]);
      assert.ok(moreSections.some(section => section.links.some(link => link.id === "dispatch")));
    }
  }
});
