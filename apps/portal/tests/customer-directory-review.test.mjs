import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
const ts = createRequire(import.meta.url)("typescript");
const file = (name) => fs.readFileSync(new URL(`../${name}`, import.meta.url), "utf8");
const plain = (x) => JSON.parse(JSON.stringify(x));
function load(name, mocks = {}) {
  const source = ts.transpileModule(file(name), { fileName: name, reportDiagnostics: true, compilerOptions: {
    jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
  } });
  assert.equal(source.diagnostics.length, 0, name);
  const exports = {};
  runInNewContext(source.outputText, { exports, URLSearchParams, require: (k) => {
    if (!Object.hasOwn(mocks,k)) throw Error(`Unexpected dependency ${k}`);
    return mocks[k];
  } });
  return exports;
}
const directory = load("lib/customer-directory.ts");
const routes = load("lib/legacy-operations-links.ts");
const nav = load("lib/portal-navigation.ts");
test("Leads and Customers have separate destinations and the builder keeps its Buyers link", () => {
  const ordinary = plain(nav.resolvePortalNavSections({ internalUser: false, portalVertical: "CONTRACTOR" }));
  const links = ordinary.flatMap(x => x.links);
  assert.equal(links.find(x=>x.id === "customers").href, "/app/customers");
  assert.equal(links.find(x=>x.id === "jobs").href, "/app/jobs");
  assert.equal(links.find(x=>x.id === "jobs").builderLabelKey, "buyers");
  assert.equal(JSON.parse(file("messages/en.json")).appNav.jobs, "Leads");
  assert.equal(JSON.parse(file("messages/es.json")).appNav.customers, "Clientes");
});
test("legacy Operations links preserve query without allowing an external destination", () => {
  for (const [section, target] of Object.entries({ jobs:"/app/jobs/records", dispatch:"/app/dispatch",
    materials:"/app/materials", "purchase-orders":"/app/purchase-orders", expenses:"/app/expenses", "field-notes":"/app/field-notes" })) {
    assert.equal(routes.resolveLegacyOperationsLink(section, { orgId:"org a", mobile:"1" }), `${target}?orgId=org+a&mobile=1`);
  }
  for (const bad of ["unknown","https://example.com","__proto__"]) assert.equal(routes.resolveLegacyOperationsLink(bad),null);
});
test("directory combines query, organization, and worker grants", () => {
  const owner=plain(directory.customerDirectoryWhere({ orgId:"one",workerId:null }));
  const worker=plain(directory.customerDirectoryWhere({orgId:"two",workerId:"worker-two"}, "(555) 123"));
  assert.equal(owner.orgId,"one");
  assert.equal(worker.orgId,"two");
  assert.equal(worker.AND[0].OR[1].leads.some.orgId,"two");
  assert.equal(worker.AND[1].OR[2].phoneE164.contains,"555123");
});
test("pagination never loads more than 30 customers per request", () => {
  assert.deepEqual(plain(directory.customerDirectoryPage("2",391)),{page:2,pageCount:14,skip:30,take:30});
  assert.equal(directory.customerDirectoryPage("9999999", 31).page,2);
  assert.equal(directory.customerDirectoryPage("-5", 0).page,1);
});
test("customer detail reads only within the resolved workspace and checks the viewer first", async () => {
  const calls=[];
  const view=load("app/app/customers/[customerId]/page.tsx",{
    "./profile.module.css":{default:{}},
    "@/lib/i18n":{getRequestI18nContext:async()=>({locale:"en"})},
    "@/lib/contractor-practice":{failedSampleNudge:{}},
    "next/link":{default:"link"},
    "next/navigation":{notFound:()=>{throw Error("not found");}},
    "react/jsx-runtime":{},
    "@/lib/prisma":{prisma:{customer:{findFirst:async q=>{calls.push(["query",plain(q.where)]);return null;}}}},
    "@/lib/customer-directory":directory,
    "../../_lib/portal-scope":{getParam:v=>v||"",resolveAppScope:async()=>({orgId:"safe-org"})},
    "../../_lib/portal-viewer":{requireAppPageViewer:async()=>{calls.push(["viewer"]);return {id:"worker"};},isWorkerScopedPageViewer:()=>true},
  });
  await assert.rejects(view.default({params:Promise.resolve({customerId:"fictional-customer"})}),/not found/);
  assert.equal(calls[0][0],"viewer");
  assert.equal(calls[1][1].orgId,"safe-org");
  assert.equal(calls[1][1].id,"fictional-customer");
  assert.equal(calls[1][1].AND[0].OR[0].createdByUserId,"worker");
});
test("settings defaults keep the literal template placeholder, not a translation key", () => {
  for (const locale of ["en","es"]) assert.ok(JSON.parse(file(`messages/${locale}.json`)).settings.ghostTemplateDefault.includes("{{name}}"));
  const settings=file("app/app/settings/page.tsx");
  assert.match(settings, /messages\.settings\.ghostTemplateDefault/);
  assert.doesNotMatch(settings, /t\.raw\("settings\.ghostTemplateDefault"\)/);
});
