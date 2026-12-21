import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { endeavorInboxDemoWhere, hasEndeavorInboxDemo, isEndeavorInboxDemo } from "../lib/endeavor-demo.ts";

const ei = "endeavor-test-workspace";
const fixture = { phoneE164: "+15005550102", sourceDetail: null };
test("only Endeavor sees the demo view and seeded identities are never guessed from a name", () => {
  assert.equal(hasEndeavorInboxDemo(ei, ei), true);
  assert.equal(hasEndeavorInboxDemo(ei, ""), false);
  assert.equal(isEndeavorInboxDemo(ei, fixture, ei), true);
  assert.equal(isEndeavorInboxDemo("another-tenant", fixture, ei), false);
  assert.equal(isEndeavorInboxDemo(ei, { phoneE164: "+12025550179", sourceDetail: null }, ei), false);
  assert.equal(isEndeavorInboxDemo(ei, { phoneE164: "+12025550179", sourceDetail: "endeavor-demo-flow:website-inquiry" }, ei), true);
  assert.equal(isEndeavorInboxDemo(ei, { phoneE164: "+12025550179", sourceDetail: "customer asked about a demo" }, ei), false);
});
test("demo and real queries are disjoint and the real query retains null source leads", () => {
  assert.deepEqual(endeavorInboxDemoWhere("another-tenant", true, ei), { id: { in: [] } });
  assert.deepEqual(endeavorInboxDemoWhere("another-tenant", false, ei), {});
  const [phone, source] = endeavorInboxDemoWhere(ei, false, ei).AND;
  assert.deepEqual(phone.OR[0], { phoneE164: null });
  assert.deepEqual(source.OR[0], { sourceDetail: null });
  assert.equal(isEndeavorInboxDemo(ei, { phoneE164: null, sourceDetail: null }, ei), false);
  assert.deepEqual(endeavorInboxDemoWhere(ei, true, ei).OR[0].phoneE164.in, phone.OR[1].phoneE164.notIn);
  assert.deepEqual(endeavorInboxDemoWhere(ei, true, ei).OR[1].sourceDetail.in, source.OR[1].sourceDetail.notIn);
});
test("the Inbox scopes samples before paging and never gives a sample thread real-send controls", () => {
  const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
  const list = read("app/api/inbox/conversations/route.ts");
  assert.match(list, /const leadWhere:[\s\S]*?AND: \[[\s\S]*?endeavorInboxDemoWhere\(orgId, lane === "demo"\),\s*\],\s*\};/);
  assert.match(read("app/api/inbox/outbound/route.ts"), /AND: \[endeavorInboxDemoWhere\(orgId, false\)\]/);
  const inbox = read("app/app/inbox/unified-inbox.tsx");
  assert.match(inbox, /!isDemoThread && canManage && canComposeMessages/);
  assert.match(inbox, /isDemoThread \? \(es \? " • Ejemplo" : " • Sample"\)/);
});

test("project samples match both seed markers in one configured workspace", async () => {
  const { endeavorSampleProjects } = await import("../lib/endeavor-demo.ts");
  assert.deepEqual(endeavorSampleProjects("other", ei), {id: {in: []}});
  assert.deepEqual(endeavorSampleProjects(ei, ""), {id: {in: []}});
  const filter = endeavorSampleProjects(ei, ei);
  assert.equal(filter.orgId, ei);
  assert.equal(filter.OR.length, 3);
  for (const row of filter.OR) {
    const stage = row.sourcePath.split("/").at(-1);
    assert.deepEqual(row.lead.is, {orgId: ei, sourceDetail: "endeavor-demo-flow:" + stage, deletedAt: null});
  }
});
