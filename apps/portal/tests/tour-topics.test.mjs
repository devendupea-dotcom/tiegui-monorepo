import assert from "node:assert/strict";
import test from "node:test";
import { todayActions } from "../lib/today-actions.ts";
import { tourTopics } from "../lib/tour-topics.ts";

const owner = { orgId: "test-company-id", internalUser: false, role: "OWNER", endeavor: false, portalVertical: "CONTRACTOR" };
const builder = { ...owner, portalVertical: "HOMEBUILDER" };
const desk = { ...builder, endeavor: true };
const items = topics => topics.flatMap(topic => topic.items);
const icons = topics => items(topics).map(row => row.icon);
const byIcon = topics => Object.fromEntries(items(topics).map(row => [row.icon, row]));

test("both languages keep every tour compact and within the workspace’s available actions", () => {
  const extras = ["today", "preferences", "language", "search", "new", "company", "bell"];
  for (const base of [owner, builder, desk, { ...desk, internalUser: true }]) {
    for (const role of ["OWNER", "ADMIN", "WORKER", "READ_ONLY"]) {
      for (const allowWorkerLeadCreate of [false, true]) {
        const workspace = Object.freeze({ ...base, role, allowWorkerLeadCreate });
        const { actions, tools } = todayActions(workspace, false);
        const allowed = new Set([...extras, ...actions.map(row => row.id), ...tools.map(row => row.id)]);
        if (tools.length) allowed.add("all");
        const en = tourTopics(workspace, base.internalUser, false);
        const es = tourTopics(workspace, base.internalUser, true);
        assert.deepEqual(icons(en), icons(es));
        assert.equal(en.length, es.length);
        for (const topics of [en, es]) {
          assert.ok(topics.length >= 2 && topics.length <= 8);
          assert.doesNotMatch(JSON.stringify(topics), /test-company-id|team (chat|messages)|chat de equipo|mensajes del equipo/i);
          for (const topic of topics) {
            assert.ok(topic.title && topic.intro && topic.items.length >= 1 && topic.items.length <= 3);
            assert.doesNotMatch(topic.title + topic.intro, /[:;]/);
            for (const row of topic.items) {
              assert.ok(allowed.has(row.icon), row.icon);
              assert.ok(row.label && row.detail && row.detail.length <= 80, row.detail);
              assert.doesNotMatch(row.label + row.detail, /[:;]/);
            }
          }
        }
      }
    }
  }
});

test("owners and admins learn where to start, what gets reviewed, and how to return", () => {
  for (const role of ["OWNER", "ADMIN"]) {
    const scope = { ...owner, role };
    const en = tourTopics(scope, false, false);
    const es = tourTopics(scope, false, true);
    assert.ok(en.length >= 5 && en.length <= 8);
    assert.match(en[0].intro, /sidebar.*bottom tabs.*More/);
    assert.match(es[0].intro, /lateral.*abajo.*Más/);
    const english = byIcon(en);
    const spanish = byIcon(es);
    for (const id of ["today", "search", "new", "addLead", "inbox", "customers", "calendar", "schedule", "block", "fieldNotes",
      "estimate", "invoices", "newInvoice", "all", "jobRecords", "dispatch", "materials", "purchaseOrders", "expenses", "preferences", "bell", "language"]) {
      assert.ok(english[id], id);
    }
    assert.match(english.fieldNotes.detail, /review.*correct.*before saving/i);
    assert.match(spanish.fieldNotes.detail, /revisa.*corrige.*antes de guardar/i);
    assert.equal(spanish.estimate.label, "Nuevo estimado");
    assert.match(english.invoices.detail, /list.*existing/i);
    assert.match(english.newInvoice.detail, /draft.*before sending/i);
    assert.match(english.bell.detail, /optional.*Home Screen/i);
    assert.equal(english.language.label, "Español");
    assert.equal(spanish.language.label, "English");
    assert.match(en.at(-1).intro, /Preferences.*App tour/);
    assert.match(es.at(-1).intro, /Preferencias.*Recorrido/);
  }
});

test("restricted workers can still plan and estimate, while viewers only get existing records", () => {
  for (const es of [false, true]) {
    for (const allowWorkerLeadCreate of [false, true]) {
      const worker = { ...owner, role: "WORKER", allowWorkerLeadCreate };
      const rows = byIcon(tourTopics(worker, false, es));
      assert.equal(Boolean(rows.addLead), allowWorkerLeadCreate);
      assert.equal(Boolean(rows.fieldNotes), allowWorkerLeadCreate);
      assert.ok(rows.schedule && rows.block && rows.estimate && rows.invoices);
      assert.ok(!rows.newInvoice && !rows.bell);
    }
    const viewer = tourTopics({ ...owner, role: "READ_ONLY" }, false, es);
    assert.match(JSON.stringify(viewer[0]), /read-only|solo lectura/i);
    for (const id of ["new", "addLead", "fieldNotes", "schedule", "block", "estimate", "newInvoice", "bell"]) {
      assert.ok(!icons(viewer).includes(id), id);
    }
    assert.ok(["inbox", "jobs", "calendar", "invoices"].every(id => icons(viewer).includes(id)));
  }
});

test("Endeavor uses the staff menu, with no general portal tabs or unassigned actions", () => {
  for (const role of ["WORKER", "READ_ONLY"]) {
    const en = tourTopics({ ...desk, role }, false, false);
    const es = tourTopics({ ...desk, role }, false, true);
    assert.deepEqual(icons(en), ["builder", "jobs", "calendar", "preferences", "language"]);
    assert.deepEqual(en[0].items.map(row => row.label), ["Projects", "Inquiries", "Schedule"]);
    assert.deepEqual(es[0].items.map(row => row.label), ["Proyectos", "Consultas", "Calendario"]);
    assert.match(en[0].intro, /top menu/);
  }
  const en = byIcon(tourTopics(desk, false, false));
  assert.equal(en.addLead.label, "Add inquiry");
  assert.ok(en.all && en.newInvoice && en.fieldNotes);
  assert.ok(!en.customers && !en.inbox && !en.search && !en.new);
  assert.equal(byIcon(tourTopics(desk, false, true)).addLead.label, "Añadir consulta");
});

test("HQ distinguishes company selection from cross-company search, including internal Endeavor access", () => {
  const internal = { ...desk, internalUser: true };
  const hq = tourTopics(internal, true, false);
  const rows = byIcon(hq);
  assert.equal(rows.company.label, "Choose company");
  assert.match(rows.company.detail, /switch/);
  assert.equal(rows.search.label, "Search leads");
  assert.ok(rows.inbox && rows.bell && !rows.customers && !rows.new);
  assert.equal(byIcon(tourTopics(internal, true, true)).company.label, "Elegir empresa");
  assert.ok(!icons(tourTopics(internal, false, false)).includes("company"));
});

test("other homebuilders see the labels used by their own All tools menu", () => {
  const en = byIcon(tourTopics(builder, false, false));
  assert.equal(en.calendar.label, "Timeline");
  assert.equal(en.jobRecords.label, "Projects");
  assert.equal(en.dispatch.label, "Schedule");
  assert.match(en.all.detail, /Selections/);
  assert.equal(en.invoices.label, "Invoices");
  assert.equal(byIcon(tourTopics({ ...builder, role: "READ_ONLY" }, false, true)).invoices.label, "Pagos");
});
