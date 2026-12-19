import { Buffer } from 'node:buffer';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const ts=require('typescript');
const code=ts.transpileModule(readFileSync(new URL('../app/ai-demo/scenarios.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
const {industries,plannerLink}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
test('all ten examples carry their exact workflow into the planner',()=>{
 const ids=new Set();
 for(const industry of industries) for(const scenario of industry.scenarios){
  const url=new URL(plannerLink(industry,scenario),'https://example.com');
  assert.equal(url.pathname,'/planner');assert.equal(url.searchParams.get('demo'),industry.id);assert.equal(url.searchParams.get('scenario'),scenario.id);
  assert.ok(scenario.facts.length>=4);assert.ok(scenario.missing.length>=2);assert.ok(scenario.shortDraft.length<scenario.draft.length);assert.ok(scenario.review.length>30);assert.ok(scenario.handoff.length>=20);
  ids.add(industry.id+':'+scenario.id);
 }
 assert.equal(ids.size,10);
});
test('uncertain information stays unconfirmed in prepared outputs',()=>{
 const wall=industries[0].scenarios[1];assert.match(wall.draft,/waiting on confirmation/);
 const auto=industries[1].scenarios[0];assert.match(auto.draft,/Inspection is needed/);
 const listing=industries[2].scenarios[0];assert.ok(!listing.draft.includes('2022'));
 const scope=industries[3].scenarios[0];assert.match(scope.draft,/not an agreed delivery date/);
});
