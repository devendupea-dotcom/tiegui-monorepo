import assert from "node:assert/strict";
import test from "node:test";
import { todayActions } from "../lib/today-actions.ts";
import { resolvePortalNavSections } from "../lib/portal-navigation.ts";

const scope = { orgId: "selected & active", portalVertical: "CONTRACTOR", role: "OWNER", internalUser: false, endeavor: false };
const url = href => new URL(href, "https://example.test");
const ids = rows => rows.map(row => row.id);
const entries = actions => Object.fromEntries(actions.map(({ id, href }) => [id, href]));

test("manager actions preserve the selected workspace, creation mode, invoice list and anchor", () => {
  for (const role of ["ADMIN", "OWNER"]) for (const mobile of [true, false]) {
    const { actions, tools } = todayActions({ ...scope, role }, mobile);
    const quick = entries(actions);
    assert.deepEqual(Object.keys(quick), ["addLead", "schedule", "estimate", "fieldNotes", "block", "newInvoice", "invoices"]);
    for (const { href } of [...actions, ...tools]) {
      const target = url(href);
      assert.deepEqual(target.searchParams.getAll("orgId"), [scope.orgId]);
      assert.deepEqual(target.searchParams.getAll("mobile"), mobile ? ["1"] : []);
    }
    assert.equal(url(quick.addLead).searchParams.get("quickAdd"), "1");
    for (const key of ["schedule", "block"]) {
      assert.equal(url(quick[key]).pathname, "/app/calendar");
      assert.equal(url(quick[key]).searchParams.get("quickAction"), key);
    }
    assert.equal(url(quick.estimate).pathname, "/app/estimates");
    assert.equal(url(quick.estimate).searchParams.get("create"), "1");
    assert.equal(url(quick.fieldNotes).pathname, "/app/field-notes");
    assert.equal(url(quick.invoices).pathname, "/app/invoices");
    assert.equal(url(quick.invoices).searchParams.has("create"), false);
    assert.equal(url(quick.newInvoice).pathname, "/app/invoices");
    assert.equal(url(quick.newInvoice).searchParams.get("create"), "1");
    assert.equal(url(quick.newInvoice).hash, "#create-invoice");
  }
});

test("all tools covers the full workspace navigation without duplicate destinations", () => {
  for (const portalVertical of ["CONTRACTOR", "HOMEBUILDER"]) {
    const workspace = { ...scope, portalVertical };
    const { tools, actions } = todayActions(workspace, false);
    const all = [...tools, ...actions];
    assert.equal(new Set(ids(all)).size, all.length);
    for (const link of resolvePortalNavSections(workspace).flatMap(section => section.links)) {
      if (link.id === "today") continue;
      const item = all.find(row => row.id === link.id);
      assert.ok(item, link.id);
      assert.equal(url(item.href).pathname, link.href);
      if (portalVertical === "HOMEBUILDER" && link.builderLabelKey && tools.includes(item)) {
        assert.equal(item.labelKey, link.builderLabelKey);
      }
    }
  }
});

test("workers never get invoice creation and respect each company's lead entry policy", () => {
  for (const allowWorkerLeadCreate of [false, true]) {
    const { actions, tools } = todayActions({ ...scope, role: "WORKER", allowWorkerLeadCreate }, true);
    const links = [...actions, ...tools];
    for (const key of ["addLead", "fieldNotes"]) assert.equal(ids(links).includes(key), allowWorkerLeadCreate);
    for (const key of ["schedule", "block", "estimate", "invoices"]) assert.ok(ids(actions).includes(key));
    assert.ok(!ids(links).includes("newInvoice"));
    assert.equal(new Set(ids(links)).size, links.length);
  }
});

test("read-only shortcuts never start a mutation or standalone scan", () => {
  const { actions, tools } = todayActions({ ...scope, role: "READ_ONLY" }, true);
  assert.deepEqual(ids(actions), ["inbox", "jobs", "calendar"]);
  for (const { href } of [...actions, ...tools]) assert.doesNotMatch(href, /create=|quickAdd=|quickAction=|field-notes/);
});

test("Endeavor preserves its four original destinations and its limited staff navigation", () => {
  const desk = { ...scope, portalVertical: "HOMEBUILDER", endeavor: true };
  const regular = todayActions(desk, true);
  const all = entries(regular.actions);
  for (const key of ["estimate", "fieldNotes", "schedule", "invoices"]) {
    assert.equal(url(all[key]).searchParams.get("orgId"), desk.orgId);
    assert.equal(url(all[key]).searchParams.get("mobile"), "1");
  }
  assert.equal(url(all.addLead).pathname, "/app/builder");
  assert.deepEqual(ids(regular.tools), ["builder", "jobs", "calendar"]);
  for (const role of ["WORKER", "READ_ONLY"]) {
    const limited = todayActions({ ...desk, role }, false);
    assert.deepEqual(ids(limited.actions), ["builder", "jobs", "calendar"]);
    assert.equal(limited.tools.length, 0);
  }
  const hq = todayActions({ ...desk, internalUser: true }, false);
  assert.ok(!ids(hq.tools).includes("customers"));
  assert.ok(ids(todayActions({ ...scope, internalUser: true }, false).tools).includes("customers"));
});
