import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const ts=require(process.env.SMS_DEMO_TYPESCRIPT_PATH || 'typescript');
function moduleCode(path){return ts.transpileModule(readFileSync(new URL(path,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;}
const url=code=>'data:text/javascript;base64,'+Buffer.from(code).toString('base64');
const coreUrl=url(moduleCode('../lib/sms-demo/core.ts'));const core=await import(coreUrl);
test('exact scenario routing and constrained US phone validation',()=>{
 for(const id of ['landscaping','therapy','website'])assert.equal(core.scenarioId(id),id);
 for(const id of ['constructor','toString','__proto__','auto',null])assert.equal(core.scenarioId(id),null);
 assert.equal(core.demoPhone('(253) 555-0123'),'+12535550123');assert.equal(core.demoPhone('+1 253 555 0123'),'+12535550123');
 for(const value of ['911','253555','+442055550123','125355501234','words2535550123'])assert.equal(core.demoPhone(value),null);
});
test('distinct prompts stay contextual, transparent, and nonclinical',()=>{
 assert.match(core.prompt('landscaping'),/yard projects/);assert.match(core.prompt('website'),/website project/);assert.match(core.prompt('therapy'),/ONLY for fictional scheduling/);
 for(const id of Object.keys(core.demoScenarios)){assert.match(core.prompt(id),/at most one question/);assert.match(core.prompt(id),/already provided/);assert.match(core.demoScenarios[id].opening,/automated assistant/);assert.match(core.demoScenarios[id].opening,/STOP/);}
});
test('STOP variants, provider opt-outs, output bounds and replay signatures',()=>{
 for(const text of ['stop',' STOPALL ','Cancel','END','QUIT','unsubscribe','revoke','opt out'])assert.equal(core.command(text),'STOP');
 assert.equal(core.command('some text','STOP'),'STOP');assert.equal(core.command('unstoppable'),null);
 assert.equal(core.command('start'),'START');assert.equal(core.command('help'),'HELP');
 assert.throws(()=>core.replyText('What? When?'));assert.throws(()=>core.replyText('x'.repeat(321)));assert.throws(()=>core.replyText('See https://evil.example'));
 const time=String(Date.now()),body='{"scenario":"therapy"}';const sig=core.signedStart('test-secret',time,body);
 assert.ok(core.validStart('test-secret',time,body,sig));assert.ok(!core.validStart('other',time,body,sig));assert.ok(!core.validStart('test-secret',time,body+'x',sig));assert.ok(!core.validStart('test-secret',String(Date.now()-600000),body,sig));
});
async function inboundHarness({scenario='landscaping',blocked=false,turns=0,expired=false,duplicate=false,quota=true,disabled=false,missingRecipient=false}={}){
 let generated=0,selected,stopped=false,historySaved,queries=[];
 const tx={
  $executeRaw:async(parts,...values)=>{const sql=parts.join('?');queries.push(sql);if(sql.includes('"blocked"=true'))stopped=true;if(sql.includes('"history"=?::jsonb'))historySaved=JSON.parse(values[0]);return 1;},
  $queryRaw:async(parts,...values)=>{const sql=parts.join('?');queries.push(sql);if(sql.includes('INSERT INTO "PublicSmsDemoReceipt"'))return duplicate?[]:[{sid:'mock'}];if(sql.includes('SELECT "blocked"'))return missingRecipient?[]:[{blocked}];if(sql.includes('SELECT "id","scenario"'))return expired?[]:[{id:'session1',scenario,turns,history:[{role:'assistant',content:'What would you like to do?'}]}];if(sql.includes('UPDATE "PublicSmsDemoQuota"'))return quota?[{aiTurns:1}]:[];throw Error(sql);}
 };
 const runtimeUrl=url(`export async function demoRuntime(){return {}};export async function demoAnswer(r,s,h){globalThis.__demoTest.selected=s;globalThis.__demoTest.generated++;return 'A patio sounds useful. What size are you thinking?';}`);
 const prismaUrl=url(`export const prisma={ $transaction: async fn=>fn(globalThis.__demoTest.tx) };`);
 const twilioUrl=url(`export async function getTwilioOrgRuntimeConfigByOrgId(){return {twilioSubaccountSid:'ACtest',phoneNumber:'+12535550124',twilioAuthToken:'test-token'}};`);
 globalThis.__demoTest={tx,generated,selected};
 let code=moduleCode('../app/api/public/sms-demo/inbound/route.ts').replaceAll('"@/lib/prisma"',JSON.stringify(prismaUrl)).replaceAll('"@/lib/twilio-org"',JSON.stringify(twilioUrl)).replaceAll('"@/lib/sms-demo/core"',JSON.stringify(coreUrl)).replaceAll('"@/lib/sms-demo/runtime"',JSON.stringify(runtimeUrl));
 const {POST}=await import(url(code+'\n// '+Math.random()));
 process.env.SMS_DEMO_ORG_ID='test-org';process.env.SMS_DEMO_PUBLIC_ORIGIN='https://app.tieguisolutions.com';process.env.SMS_DEMO_ACCOUNT_SID='ACtest';process.env.SMS_DEMO_PHONE='+12535550124';process.env.SMS_DEMO_ENABLED=disabled?'false':'true';
 return {async send(body,signatureOverride){
  const fields={AccountSid:'ACtest',To:'+12535550124',From:'+12535550123',MessageSid:'SM'+'a'.repeat(32),Body:body};
  const {createHmac}=await import('node:crypto');const signature=createHmac('sha1','test-token').update('https://app.tieguisolutions.com/api/public/sms-demo/inbound'+Object.keys(fields).sort().map(k=>k+fields[k]).join('')).digest('base64');
  return POST(new Request('https://app.tieguisolutions.com/api/public/sms-demo/inbound',{method:'POST',headers:{'x-twilio-signature':signatureOverride??signature},body:new URLSearchParams(fields)}));
 },state:()=>({...globalThis.__demoTest,stopped,historySaved,queries})};
}
test('signed inbound preserves each selected scenario and supplied message context',async()=>{
 for(const scenario of ['landscaping','therapy','website']){const h=await inboundHarness({scenario});const r=await h.send('I want a patio in Tacoma, about 400 sq ft.');assert.equal(r.status,200);assert.match(await r.text(),/A patio sounds useful/);assert.equal(h.state().selected,scenario);assert.equal(h.state().historySaved[1].content,'I want a patio in Tacoma, about 400 sq ft.');}
});
test('duplicate, expired, blocked, invalid-signature and disabled requests never call AI',async()=>{
 for(const opts of [{duplicate:true},{expired:true},{blocked:true},{disabled:true},{missingRecipient:true}]){const h=await inboundHarness(opts);const r=await h.send('hello');assert.equal(await r.text(),'<Response></Response>');assert.equal(h.state().generated,0);}
 const h=await inboundHarness();assert.equal((await h.send('hi','bad-signature')).status,403);assert.equal(h.state().queries.length,0);
});
test('STOP still suppresses when sending disabled; START never starts a session',async()=>{
 const h=await inboundHarness({disabled:true});assert.match(await (await h.send('STOP')).text(),/texts stopped/);assert.ok(h.state().stopped);assert.equal(h.state().generated,0);assert.ok(h.state().queries.some(q=>q.includes("'stopped'")));
 const start=await inboundHarness({blocked:true});assert.match(await (await start.send('START')).text(),/opted back in/);assert.equal(start.state().generated,0);
});
test('turn and daily limits close or pause without AI calls',async()=>{
 for(const opts of [{turns:6},{quota:false}]){const h=await inboundHarness(opts);const r=await h.send('another question');assert.equal(r.status,200);assert.equal(h.state().generated,0);assert.ok(h.state().queries.some(q=>q.includes("'complete'")));}
});
async function startHarness(outcome='new') {
 const state={sent:0,verified:0,sessions:[],blocked:false};
 const tx={
  $executeRaw:async(parts,...values)=>{const sql=parts.join('?');if(sql.startsWith('INSERT INTO "PublicSmsDemoSession"'))state.sessions.push({scenario:values[2],consentVersion:values[3]});return 1;},
  $queryRaw:async(parts)=>{const sql=parts.join('?');if(sql.includes('SELECT "blocked"'))return [{blocked:outcome==='blocked'}];if(sql.includes('SELECT "status"'))return outcome==='duplicate'?[{status:'active'}]:[];if(sql.includes('FILTER'))return [{phoneCount:outcome==='limited'?2n:0n,ipCount:0n,activeCount:outcome==='active'?1n:0n}];if(sql.includes('PublicSmsDemoQuota'))return [{starts:1}];throw Error(sql);}
 };
 globalThis.__demoStart={state,tx};
 const prismaUrl=url(`export const prisma={$transaction:async fn=>fn(globalThis.__demoStart.tx)};`);
 const runtimeUrl=url(`export async function demoRuntime(){return {config:{}}};export async function verifyDemoSender(){globalThis.__demoStart.state.verified++}`);
 const twilioUrl=url(`export async function sendTwilioMessageWithConfig(){globalThis.__demoStart.state.sent++;return {ok:true,providerMessageSid:'SMtest'}}`);
 const nextUrl=url(`export const NextResponse={json:(data,init)=>new Response(JSON.stringify(data),{status:init?.status||200,headers:{'Content-Type':'application/json'}})};`);
 let code=moduleCode('../app/api/public/sms-demo/start/route.ts').replaceAll('"next/server"',JSON.stringify(nextUrl)).replaceAll('"@/lib/prisma"',JSON.stringify(prismaUrl)).replaceAll('"@/lib/twilio-org"',JSON.stringify(twilioUrl)).replaceAll('"@/lib/sms-demo/core"',JSON.stringify(coreUrl)).replaceAll('"@/lib/sms-demo/runtime"',JSON.stringify(runtimeUrl));
 const {POST}=await import(url(code+'\n// '+Math.random()));
 process.env.SMS_DEMO_SHARED_SECRET='test-secret';process.env.SMS_DEMO_TURNSTILE_SECRET='turnstile-test';
 return {state,async send(overrides={}){
  const payload={scenario:'therapy',phone:'+12535550123',consent:true,consentVersion:'sms-demo-v1',ipHash:'a'.repeat(64),requestId:'11111111-1111-1111-1111-111111111111',token:'fake-challenge',...overrides};const raw=JSON.stringify(payload),time=String(Date.now());
  const original=globalThis.fetch;globalThis.fetch=async()=>new Response(JSON.stringify({success:true,hostname:'www.tieguisolutions.com',action:'sms-demo'}));
  try{return await POST(new Request('https://app.tieguisolutions.com/api/public/sms-demo/start',{method:'POST',headers:{'x-demo-time':time,'x-demo-signature':core.signedStart('test-secret',time,raw)},body:raw}));}finally{globalThis.fetch=original;}
 }};
}
test('start requires explicit versioned consent and keeps exact chosen scenario',async()=>{
 const rejected=await startHarness();assert.equal((await rejected.send({consent:false})).status,400);assert.equal(rejected.state.sent,0);
 const invalid=await startHarness();assert.equal((await invalid.send({scenario:'constructor'})).status,400);assert.equal(invalid.state.sent,0);
 const valid=await startHarness();assert.equal((await valid.send()).status,200);assert.equal(valid.state.sent,1);assert.deepEqual(valid.state.sessions,[{scenario:'therapy',consentVersion:'sms-demo-v1'}]);
});
test('blocked, already-active and rate-limited starts never send; duplicate does not resend',async()=>{
 for(const outcome of ['blocked','active','limited','duplicate']){const h=await startHarness(outcome);const r=await h.send();assert.equal(r.status,outcome==='duplicate'?200:429);assert.equal(h.state.sent,0);}
});
test('shared-number router sends unsolicited texts to business and only active sessions to demo',async()=>{
 let sessions=[],demoCalls=0;
 const prismaUrl=url(`export const prisma={$queryRaw:async()=>globalThis.__routerTest.sessions};`);
 const inboundUrl=url(`export async function POST(){globalThis.__routerTest.demoCalls++;return new Response('<Response/>')};`);
 const code=moduleCode('../lib/sms-demo/router.ts').replaceAll('"@/lib/prisma"',JSON.stringify(prismaUrl)).replaceAll('"./core"',JSON.stringify(coreUrl)).replaceAll('"@/app/api/public/sms-demo/inbound/route"',JSON.stringify(inboundUrl));
 const {routeDemoInbound}=await import(url(code));
 globalThis.__routerTest={sessions,demoCalls};process.env.SMS_DEMO_ENABLED='true';
 const request=body=>new Request('https://app.tieguisolutions.com/api/twilio/sms/inbound',{method:'POST',body:new URLSearchParams({AccountSid:'ACtest',To:'+12535550124',From:'+12535550123',Body:body})});
 assert.equal(await routeDemoInbound(request('Real inquiry')),null);assert.equal(globalThis.__routerTest.demoCalls,0);
 globalThis.__routerTest.sessions=[{id:'active'}];assert.ok(await routeDemoInbound(request('My patio')) instanceof Response);assert.equal(globalThis.__routerTest.demoCalls,1);
 assert.equal(await routeDemoInbound(request('STOP')),null);assert.equal(globalThis.__routerTest.demoCalls,2);
 process.env.SMS_DEMO_ENABLED='false';assert.equal(await routeDemoInbound(request('hello')),null);
});
