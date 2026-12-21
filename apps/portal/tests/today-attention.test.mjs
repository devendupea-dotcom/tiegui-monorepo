import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { needsInboxAttention } from '../lib/inbox-follow-up.ts';
import { endeavorInboxDemoWhere } from '../lib/endeavor-demo.ts';
const code=ts.transpileModule(fs.readFileSync(new URL('../lib/today-attention.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
test('Today counts every pending customer, including activity beyond the first batch',async()=>{
 const queries=[];
 const rows=Array.from({length:205},(_,i)=>({id:String(i).padStart(3,'0'),status:'NEW',conversationHandledThroughAt:null,nextFollowUpAt:null,manualFollowUpAt:null,events:[]}));
 const common={needsInboxAttention,prisma:{lead:{findMany:async q=>{queries.push(q);return q.cursor?rows.slice(200):rows.slice(0,200);}}},loadInboxFollowUps:async(org,batch)=>new Map(batch.map(row=>[row.id,{status:row.id==='000'?'handled':'waiting_reply',throughAt:new Date(Date.UTC(2026,8,22,0,Number(row.id))).toISOString()}]))};
 const exports={};vm.runInNewContext(code,{exports,require:()=>({...common,endeavorInboxDemoWhere}),Date});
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

test("Today gives explicit reminders priority and does not double-count a lead", async () => {
  const now = new Date("2026-12-21T19:00Z");
  const earlier = new Date("2026-12-21T17:00Z");
  const upcoming = new Date("2026-12-21T21:00Z");
  const records = [
    ["reply", "replied", earlier], ["handled", "handled", now],
    ["booked", "replied", earlier], ["waiting", "waiting_reply", earlier],
    ["later", "replied", upcoming], ["inbound", "waiting_reply", null],
    ["blocked", "replied", earlier], ["missed", "needs_callback", null],
  ];
  const batch = records.map(([id, , manualFollowUpAt]) => ({
    id, status: id === "blocked" ? "DNC" : "NEW", manualFollowUpAt, nextFollowUpAt: earlier,
    events: id === "booked" ? [{ id: "visit" }] : [],
  }));
  const common = {
    endeavorInboxDemoWhere: (orgId, demo) => endeavorInboxDemoWhere(orgId, demo, "company"),
    needsInboxAttention, activeBookingEventStatuses: ["SCHEDULED"], bookingEventTypes: ["JOB"],
    workerLeadScope: (orgId, assignedToUserId) => ({ orgId, assignedToUserId }),
    prisma: { lead: { findMany: async ({where}) => {
      assert.equal(where.orgId, "company");
      assert.equal(where.AND[0].assignedToUserId, "worker");
      assert.deepEqual(where.AND[1], endeavorInboxDemoWhere("company", false, "company"));
      assert.equal(where.deletedAt, null);
      return batch;
    } } },
    loadInboxFollowUps: async () => new Map(records.map(([id, status]) => [id, { status, throughAt: now.toISOString() }])),
  };
  const exports = {};
  vm.runInNewContext(code, { exports, require: () => common, Date });
  const result = await exports.loadTodayAttention("company", now, 4, "worker");
  assert.equal(result.count, 5);
  assert.deepEqual({ ...result.counts }, { calls: 1, replies: 1, reminders: 3 });
  assert.deepEqual(Array.from(result.preview, item => item.id), ["reply", "waiting", "handled", "missed"]);
  assert.equal(result.preview[0].at, earlier.toISOString());
  assert.equal(result.preview[3].reminderAt, null);
});
