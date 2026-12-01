import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { needsInboxAttention } from '../lib/inbox-follow-up.ts';
const code=ts.transpileModule(fs.readFileSync(new URL('../lib/today-attention.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
test('Today counts every pending customer, including activity beyond the first batch',async()=>{
 const queries=[];
 const rows=Array.from({length:205},(_,i)=>({id:String(i).padStart(3,'0'),status:'NEW',conversationHandledThroughAt:null,nextFollowUpAt:null}));
 const common={needsInboxAttention,prisma:{lead:{findMany:async q=>{queries.push(q);return q.cursor?rows.slice(200):rows.slice(0,200);}}},loadInboxFollowUps:async(org,batch)=>new Map(batch.map(row=>[row.id,{status:row.id==='000'?'handled':'waiting_reply',throughAt:new Date(Date.UTC(2026,8,22,0,Number(row.id))).toISOString()}]))};
 const exports={};vm.runInNewContext(code,{exports,require:()=>common,Date});
 const result=await exports.loadTodayAttention('org');
 assert.equal(result.count,204);assert.equal(result.preview.length,5);assert.equal(result.preview[0].id,'204');
 assert.equal(queries[1].cursor.id,'199');assert.equal(queries[1].skip,1);
 for(const q of queries){assert.equal(q.where.orgId,'org');assert.equal(q.take,200);}
});
test('Inbox and Today share attention rules for handled, replied, overdue, and blocked contacts',()=>{
 const now=new Date('2026-09-22');
 for(const status of ['handled','replied']) assert.equal(needsInboxAttention({followUp:{status},nextFollowUpAt:'2026-01-01'},now),false);
 for(const status of ['waiting_reply','needs_callback']) assert.equal(needsInboxAttention({followUp:{status}},now),true);
 assert.equal(needsInboxAttention({followUp:{status:'no_action'},nextFollowUpAt:'2026-01-01'},now),true);
 assert.equal(needsInboxAttention({followUp:{status:'no_action'}},now),false);
 assert.equal(needsInboxAttention({followUp:{status:'waiting_reply'},leadStatus:'DNC'},now),false);
});
