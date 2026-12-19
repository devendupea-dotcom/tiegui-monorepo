import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { deriveInboxFollowUp } from '../lib/inbox-follow-up.ts';
const code=ts.transpileModule(fs.readFileSync(new URL('../lib/inbox-follow-up-store.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
test('follow-up reads stay tenant scoped and only successful manual texts count as replies',async()=>{
 const queries=[];
 const common={deriveInboxFollowUp,prisma:{message:{findMany:async q=>{queries.push(q);return q.where.direction==='INBOUND'?[{leadId:'lead',createdAt:new Date('2026-09-22T10:00:00Z')}]:[];}},call:{findMany:async q=>{queries.push(q);return [{leadId:'lead',startedAt:new Date('2026-09-22T11:00:00Z'),status:'VOICEMAIL'}];}}}};
 const exports={};vm.runInNewContext(code,{exports,require:()=>common,Map});
 const result=await exports.loadInboxFollowUps('org',[{id:'lead',conversationHandledThroughAt:null}]);
 assert.equal(result.get('lead').status,'needs_callback');
 for(const q of queries){assert.equal(q.where.orgId,'org');assert.equal(q.where.leadId.in[0],'lead');}
 const outgoing=queries.find(q=>q.where.direction==='OUTBOUND');assert.equal(outgoing.where.type,'MANUAL');assert.equal(JSON.stringify(outgoing.where.status.in),JSON.stringify(['SENT','DELIVERED']));
});
