import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
const code=ts.transpileModule(fs.readFileSync(new URL('../app/api/inbox/conversations/[leadId]/follow-up/route.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
function harness({denied=false,worker=false,throughAt='2026-09-22T10:00:00.000Z'}={}){
 const writes=[];let workerChecks=0;
 class AppApiError extends Error {constructor(message,status){super(message);this.status=status;}}
 const db={lead:{findUnique:async()=>({id:'lead',orgId:'org',conversationHandledThroughAt:null}),update:async x=>writes.push(x)},leadNote:{create:async x=>writes.push(x)}};
 db.$transaction=async cb=>cb(db);
 const common={NextResponse:{json:(body,options)=>({body,status:options?.status||200})},prisma:db,AppApiError,
 requireAppApiActor:async()=>({id:'actor'}),assertOrgWriteAccess:()=>{if(denied)throw new AppApiError('Forbidden',403);},canManageAnyOrgJobs:()=>!worker,assertCanMutateLeadJob:async()=>{workerChecks++;},
 loadInboxFollowUps:async()=>new Map([['lead',{status:'waiting_reply',throughAt}]])};
 const exports={};vm.runInNewContext(code,{exports,require:()=>common,Date,Map});
 return {writes,checks:()=>workerChecks,call:(action='handle',stamp=throughAt)=>exports.POST({json:async()=>({action,throughAt:stamp})},{params:Promise.resolve({leadId:'lead'})})};
}
test('mark handled persists reviewed time and actor audit atomically',async()=>{const h=harness();assert.equal((await h.call()).status,200);assert.equal(h.writes[0].data.conversationHandledThroughAt.toISOString(),'2026-09-22T10:00:00.000Z');assert.equal(h.writes[1].data.createdByUserId,'actor');});
test('read-only or wrong-org actor cannot write',async()=>{const h=harness({denied:true});assert.equal((await h.call()).status,403);assert.equal(h.writes.length,0);});
test('workers must pass assignment checks',async()=>{const h=harness({worker:true});await h.call();assert.equal(h.checks(),1);});
test('new customer activity rejects stale handled click',async()=>{const h=harness();assert.equal((await h.call('handle','2026-09-21T10:00:00.000Z')).status,409);assert.equal(h.writes.length,0);});
test('undo preserves communication history and clears marker',async()=>{const h=harness();await h.call('reopen');assert.equal(h.writes[0].data.conversationHandledThroughAt,null);});
test('unsupported action has no side effects',async()=>{const h=harness();assert.equal((await h.call('delete')).status,400);assert.equal(h.writes.length,0);});
