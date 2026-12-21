import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { needsInboxAttention } from '../lib/inbox-follow-up.ts';
import { endeavorInboxDemoWhere, isEndeavorInboxDemo } from '../lib/endeavor-demo.ts';
import * as pagination from '../lib/inbox-conversation-page.ts';
import { workerLeadScope } from '../lib/job-worker-scope.ts';
import { activeBookingEventStatuses, bookingEventTypes } from '../lib/booking-read-model.ts';
const code=ts.transpileModule(fs.readFileSync(new URL('../app/api/inbox/conversations/route.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
function setup({ attention = false } = {}){
 const queries=[];
 const contacts=[
 {id:'new-call',contactName:'New caller',phoneE164:'+15555550100',messages:[{createdAt:new Date('2026-01-01'),body:'Old text',direction:'INBOUND'}],calls:[{startedAt:new Date('2026-09-22'),status:'MISSED'}],events:[]},
 {id:'new-text',contactName:'New texter',phoneE164:'+15555550101',messages:[{createdAt:new Date('2026-09-21'),body:'New text',direction:'INBOUND'}],calls:[{startedAt:new Date('2026-01-02'),status:'ANSWERED'}],events:[]},
 ];
 if(attention)for(let i=0;i<15;i++)contacts.push({
  id:'recent-'+i,contactName:'Recent handled '+i,phoneE164:'+15555550105',
  messages:[{createdAt:new Date('2026-09-24'),body:'Already handled',direction:'INBOUND'}],calls:[],events:[],status:'NEW',
 });
 const common={
 ...pagination, needsInboxAttention, endeavorInboxDemoWhere, isEndeavorInboxDemo, workerLeadScope, activeBookingEventStatuses, bookingEventTypes,
 inboxServerError:(_op,error)=>{throw error;},
 loadInboxFollowUps:async()=>new Map(attention?contacts.map(lead=>[lead.id,{status:lead.id==='new-text'?'waiting_reply':'handled'}]):[]),
 NextResponse:{json:(body)=>body},AppApiError:class extends Error{},
 requireAppApiActor:async()=>({id:'worker',internalUser:false,calendarAccessRole:'WORKER'}),resolveActorOrgId:async()=> 'org',
 deriveLeadBookingProjection:()=>({hasActiveBooking:false,derivedLeadStatus:'NEW'}),sanitizeConversationSnippet:x=>x.body,getLeadSpamReviewByLead:async()=>new Map(),
 prisma:{message:{groupBy:async q=>{queries.push(['sms',q]);return contacts.map(lead => ({leadId:lead.id,_max:{createdAt:lead.messages[0].createdAt}}));}},call:{groupBy:async q=>{queries.push(['call',q]);return contacts.map(lead => ({leadId:lead.id,_max:{startedAt:lead.calls[0].startedAt}}));}},lead:{findMany:async q=>{queries.push(['leads',q]);return q.where.id?.in?contacts.filter(lead=>q.where.id.in.includes(lead.id)):contacts;}}},
 };
 const exports={};vm.runInNewContext(code,{exports,require:()=>common,URL,Date,Map,Set,console});
 return {get:exports.GET,queries};
}
test('combined inbox ranks the latest call above an older text and preserves access scope',async()=>{
 const h=setup();const result=await h.get({url:'https://example.com/api/inbox/conversations?limit=10'});
 assert.equal(result.ok,true);assert.equal(result.conversations[0].leadId,'new-call');assert.equal(result.conversations[0].lastSnippet,'Missed call');
 for(const [,q] of h.queries.slice(0,2)){assert.equal(q.take,11);assert.equal(q.where.orgId,'org');assert.match(JSON.stringify(q.where.lead),/worker/);assert.ok(q.orderBy);}
 const q=h.queries.at(-1)[1];assert.equal(q.take,undefined);assert.equal(q.where.id.in.length,2);assert.equal(q.where.orgId,'org');assert.equal(q.select.messages.where.orgId,'org');assert.equal(q.select.calls.where.orgId,'org');
});
test('Calls sorts and previews calls even when a newer text exists',async()=>{
 const h=setup();const result=await h.get({url:'https://example.com/api/inbox/conversations?channel=call'});
 assert.equal(h.queries.some(([kind])=>kind==='sms'),false);
 assert.equal(result.conversations[0].leadId,'new-call');assert.ok(result.conversations.every(x=>x.lastChannel==='call'));
});
test('Texts sorts and previews texts even when a newer call exists',async()=>{
 const h=setup();const result=await h.get({url:'https://example.com/api/inbox/conversations?channel=sms'});
 assert.equal(h.queries.some(([kind])=>kind==='call'),false);
 assert.equal(result.conversations[0].leadId,'new-text');assert.ok(result.conversations.every(x=>x.lastChannel==='sms'));
});

test('Inbox search and an activity cursor constrain each source before ranking and hydration', async()=>{
 const h=setup();
 const params=new URLSearchParams({q:'New caller',before:'2026-09-24T00:00:00.000Z~boundary',limit:'10'});
 await h.get({url:`https://example.com/api/inbox/conversations?${params}`});
 for(const [kind,q] of h.queries){
  const scope=kind==='leads'?q.where:q.where.lead;
  const [communication,search,boundary,worker]=scope.AND;
  assert.equal(scope.orgId,'org');
  assert.equal(communication.OR[0].messages.some.orgId,'org');
  assert.equal(search.OR[0].contactName.contains,'New caller');
  assert.equal(search.OR[2].customer.is.orgId,'org');
  assert.equal(boundary.OR[0].id.gt,'boundary');
  assert.equal(boundary.OR[0].AND[0].messages.none.orgId,'org');
  assert.equal(boundary.OR[1].AND[1].calls.none.startedAt.gte.toISOString(),'2026-09-24T00:00:00.000Z');
  assert.equal(worker.OR[0].assignedToUserId,'worker');
  assert.deepEqual(worker,workerLeadScope("org","worker"));
 }
});

test('Attention selects a waiting contact outside the newest page before hydration', async()=>{
 const h=setup({attention:true});
 const result=await h.get({url:'https://example.com/api/inbox/conversations?lane=attention&limit=10'});
 assert.deepEqual(Array.from(result.conversations,x=>x.leadId),['new-text']);
 assert.equal(result.nextCursor,null);
 const candidate=h.queries[0][1];
 assert.equal(candidate.where.AND[0].orgId,'org');
 assert.match(JSON.stringify(candidate.where.AND[0]),/worker/);
 assert.equal(candidate.select.messages.where.orgId,'org');
 assert.equal(candidate.select.calls.where.orgId,'org');
 for (const [, query] of h.queries) {
   // An earlier active booking must win even if the latest twelve were cancelled.
   const events = query.select.events;
   assert.equal(events.where.orgId, 'org');
   assert.equal(events.where.type.in, bookingEventTypes);
   assert.equal(events.where.status.in, activeBookingEventStatuses);
   assert.equal(events.take, 1);
 }
 assert.equal(h.queries.at(-1)[1].where.id.in[0],'new-text');
});
