import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { resolveBusinessQuestion } from '../lib/conversational-sms-business-answer.ts';
const code = ts.transpileModule(fs.readFileSync(new URL('../lib/conversational-sms.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
function load(stage,autoReplyEnabled=true){
 const queued=[],updates=[];
 const organization={id:'org',name:'Example',autoReplyEnabled,smsAgentPlaybook:{publicServiceAreaAnswer:'Tacoma and Lakewood.'}};
 const state={id:'state',stage,workSummary:'Retaining wall',addressCity:'Tacoma',bookingOptions:[{id:'A',label:'Tuesday at 4 p.m.'}]};
 const update=async x=>{updates.push(x);return {};};
 const db={lead:{update},leadConversationState:{update}};
 db.$transaction=async fn=>fn(db);
 const common={
   prisma:db,resolveBusinessQuestion,
   getConversationOrgConfig:async()=>organization,getConversationLead:async()=>({id:'lead',orgId:'org',phoneE164:'+15555550100'}),
   getOrCreateConversationState:async()=>state,buildTemplateBundle:()=>({}),
   getSmsConsentState:async()=>({status:'OPTED_IN'}),cancelQueuedAutomation:async()=>{},
   sanitizeMessageBody:x=>x,hasStopKeyword:()=>false,hasStartKeyword:()=>false,shouldRouteInboundSmsToHuman:()=>false,
   buildConversationalSmsLlmCacheKey:x=>JSON.stringify(x),
   maybeInterpretConversationalSmsTurn:async()=>({businessQuestion:'SERVICE_AREA',confidence:0.95,shouldHandoff:false}),
   withSignature:({body})=>body,queueConversationReply:async x=>queued.push(x),
 };
 const exports={};
 vm.runInNewContext(code,{exports,require:()=>common,console,Date,Map,Set});
 return {run:exports.handleConversationalSmsInbound,queued,updates,state};
}
for(const stage of ['ASKED_WORK','ASKED_ADDRESS','ASKED_TIMEFRAME','OFFERED_BOOKING']){
 test(`business question preserves ${stage} and existing booking data`,async()=>{
  const h=load(stage); const before=JSON.stringify(h.state);
  const result=await h.run({orgId:'org',leadId:'lead',inboundBody:'What areas do you serve?',inboundMessageSid:'SM_fixture'});
  assert.equal(result.action,'ANSWERED');assert.equal(result.stage,stage);
  assert.equal(h.queued.length,1);assert.equal(h.queued[0].replyToMessageSid,'SM_fixture');assert.equal(h.queued[0].body,'Tacoma and Lakewood.');
  assert.equal(JSON.stringify(h.state),before);
  for(const update of h.updates){assert.equal('workSummary' in update.data,false);assert.equal('bookingOptions' in update.data,false);assert.equal('stage' in update.data,false);}
 });
}
test('human takeover does not restart AI answering when its pause expires',async()=>{
 const h=load('HUMAN_TAKEOVER');const result=await h.run({orgId:'org',leadId:'lead',inboundBody:'What areas do you serve?'});
 assert.equal(result.action,'IGNORED');assert.equal(h.queued.length,0);
});

test('automatic replies switched off do not queue a response', async()=>{
 const h=load('ASKED_WORK',false);
 const result=await h.run({orgId:'org',leadId:'lead',inboundBody:'What areas do you serve?',inboundMessageSid:'SM_fixture'});
 assert.equal(result.action,'IGNORED');assert.equal(h.queued.length,0);
});
