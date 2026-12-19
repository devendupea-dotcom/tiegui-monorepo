import { Buffer } from 'node:buffer';
import process from 'node:process';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
const require = createRequire(import.meta.url);
const ts = require('typescript');
const compile = code => 'data:text/javascript;base64,' + Buffer.from(ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText).toString('base64');
const libURL=compile(readFileSync(new URL('../lib/planner.ts',import.meta.url),'utf8'));
const lib=await import(libURL);
const next=pathToFileURL(require.resolve('next/server')).href;
const bodyURL=compile(readFileSync(new URL('../lib/request-body.ts',import.meta.url),'utf8'));
const contactRoute=await import(compile(readFileSync(new URL('../app/api/contact/route.ts',import.meta.url),'utf8').replace('"next/server"',JSON.stringify(next)).replace('"../../../lib/request-body"',JSON.stringify(bodyURL))));
const business={company:'Cedar Yard Studio',industry:'Landscaping',challenge:'We miss calls on site and need better project qualification.',website:'',tools:'Email',volume:'10–50 per month',budget:'$1,000–$3,000',timing:'Within 1–3 months'};
const questions={understanding:'A clearer inquiry process.',questions:Array.from({length:3},(_,i)=>({question:`Question ${i+1}?`,hint:'Describe your process.'}))};
const plan={title:'A more useful inquiry path',summary:'Collect the project details before review.',headline:'Outdoor spaces, thoughtfully built.',subheading:'Patios and retaining walls in Tacoma.',callToAction:'Tell us about your project',pages:Array.from({length:3},(_,i)=>({title:`Page ${i+1}`,purpose:'Explain services.'})),workflow:Array.from({length:3},(_,i)=>({title:`Step ${i+1}`,detail:'Review the project.',humanReview:true})),priorities:['First','Next','Later'].map(phase=>({phase,title:'Clarify the next step',reason:'Keep the scope practical.'})),qualification:['What service do you need?','Where is your project?'],assumptions:['Service area must be confirmed.','Integrations require review.'],successMeasures:['Track qualified inquiries.','Track response time.']};
const answers=questions.questions.map(q=>({question:q.question,answer:'Tacoma. Owner reviews all estimates.'}));
function request(body,origin='https://www.tieguisolutions.com') { return new Request('https://www.tieguisolutions.com/api/planner',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(body)}); }
test('planner rules and signed handoff',async t=>{
 const originalFetch=globalThis.fetch;
 const originalEnv={...process.env};

 try {
 await t.test('reject incomplete and oversized inputs',()=>{
  assert.throws(()=>lib.readPlannerInput({action:'questions',business:{...business,challenge:'too short'}}));
  assert.throws(()=>lib.readPlannerInput({action:'plan',business,answers:[]}));
  assert.throws(()=>lib.readPlannerInput({action:'questions',business,websiteTrap:'bot'}));
  assert.equal(lib.readPlannerInput({action:'plan',business,answers}).answers.length,3);
 });
 await t.test('validate plan shape and bound the portal brief',()=>{
  assert.equal(lib.validateSchema(plan,lib.planSchema),true);
  assert.equal(lib.validateSchema({...plan,pages:[]},lib.planSchema),false);
  const huge='x'.repeat(1500);const b=Object.fromEntries(Object.keys(business).map(k=>[k,huge]));
  const maxPlan={...plan,summary:huge,pages:Array(5).fill({title:huge,purpose:huge}),workflow:Array(5).fill({title:huge,detail:huge}),priorities:Array(3).fill({phase:huge,title:huge}),assumptions:[huge,huge]};
  const brief=lib.makeBrief(b,Array(3).fill({question:huge,answer:huge}),maxPlan);
  assert.ok(brief.length<=2700);assert.ok(`Company: ${'x'.repeat(120)}\n\n${brief}`.length<=3000);
 });
 await t.test('industry, budget, and volume shape plans without network calls',()=>{
  globalThis.fetch=()=>{throw Error('No network allowed');};
  delete process.env.OPENAI_API_KEY;
  for(const industry of ['Landscaping & trades','Auto services','Real estate','Therapy & coaching','Professional services','Retail & hospitality','Something else']) {
   const b={...business,industry}; assert.equal(lib.buildQuestions(b).questions.length,3);
   assert.ok(lib.validateSchema(lib.buildPlan(b,answers),lib.planSchema));
  }
  const lean=lib.buildPlan({...business,budget:'Under $1,000'},answers);
  const busy=lib.buildPlan({...business,budget:'$7,500+',volume:'More than 200 per month',tools:'Jobber'},answers);
  assert.match(lean.priorities[0].reason,/one focused page/);assert.match(busy.workflow[1].detail,/Jobber/);
  assert.notEqual(lean.priorities[1].title,busy.priorities[1].title);
  assert.match(lib.buildPlan({...business,industry:'Therapy & coaching'},answers).workflow[0].detail,/without medical/);
  assert.equal(lib.buildPlan({...business,timing:'Just exploring'},answers).priorities[0].title,'Validate the scope');
 });
 await t.test('reject cross-site and oversized contact requests before forwarding', async () => {
  process.env.TIEGUI_WEBSITE_LEAD_SOURCE_ID = 'test-source';
  process.env.TIEGUI_WEBSITE_LEAD_SOURCE_SECRET = 'test-only-secret';
  let calls = 0;
  globalThis.fetch = async () => { calls++; throw new Error('Unexpected request'); };
  assert.equal((await contactRoute.POST(request({}, 'https://unrelated.example'))).status, 403);
  assert.equal((await contactRoute.POST(request(null))).status, 400);
  const oversized = request({ challenge: '🌿'.repeat(11000) });
  assert.equal(oversized.headers.has('content-length'), false);
  assert.equal((await contactRoute.POST(oversized)).status, 413);
  assert.equal(calls, 0);
 });
 await t.test('incomplete phone numbers give a useful error without forwarding',async()=>{
  process.env.TIEGUI_WEBSITE_LEAD_SOURCE_ID='test-source';process.env.TIEGUI_WEBSITE_LEAD_SOURCE_SECRET='test-only-secret';
  globalThis.fetch=()=>{throw Error('Must reject before forwarding');};
  const r=await contactRoute.POST(request({name:'Test Person',company:'Test',email:'test@example.com',phone:'555-0100',challenge:'Testing submission validation'}));
  assert.equal(r.status,400);assert.match((await r.json()).error,/area code/);
 });
 await t.test('reviewed brief arrives intact at signed intake without SMS consent',async()=>{
  process.env.TIEGUI_WEBSITE_LEAD_SOURCE_ID='test-source';process.env.TIEGUI_WEBSITE_LEAD_SOURCE_SECRET='test-only-secret';process.env.TIEGUI_WEBSITE_LEAD_ENDPOINT='https://test.invalid/intake';
  process.env.PLANNER_EMAIL_ENABLED='true';
  process.env.RESEND_API_KEY='test-email-key';process.env.PLANNER_EMAIL_FROM='TieGui <notifications@example.com>';
  const brief=lib.makeBrief(business,answers,plan);
  globalThis.fetch=async(url,opts)=>{if(url==='https://api.resend.com/emails'){const mail=JSON.parse(opts.body);assert.deepEqual(mail.to,['admin@tieguisolutions.com']);assert.equal(mail.reply_to,'test@example.com');assert.ok(mail.text.includes(brief));assert.equal(opts.headers['Idempotency-Key'],'planner-notification:test-only-id');return Response.json({id:'email-test-id'});}assert.equal(url,'https://test.invalid/intake');const p=JSON.parse(opts.body);assert.equal(p.reason,'TieGui project blueprint');assert.ok(p.message.endsWith(brief));assert.ok(p.message.length<=3000);assert.equal(p.smsOptIn,false);assert.ok(opts.headers['X-TieGui-Signature']);return Response.json({leadId:'test-only-id'});};
  const r=await contactRoute.POST(request({name:'Test Person',company:business.company,email:'test@example.com',phone:'2025550100',challenge:business.challenge,plannerBrief:brief,smsConsent:false,sourcePath:'/planner'}));assert.equal(r.status,200);assert.deepEqual(await r.json(),{ok:true,emailNotificationSent:true});
 });
 await t.test('notification failure preserves the saved lead and permits a deduplicated retry',async()=>{
  const body={name:'Test',company:'Test',email:'test@example.com',phone:'2025550100',challenge:business.challenge,plannerBrief:'Reviewed test brief',submissionId:'retry-test',smsConsent:false};
  const keys=[];let sends=0;
  globalThis.fetch=async(url,opts)=>{
   if(url==='https://api.resend.com/emails'){sends++;return sends===1?Response.json({error:'outage'},{status:503}):Response.json({id:'retry-email-id'});}
   keys.push(opts.headers['X-TieGui-Idempotency-Key']);return Response.json({leadId:'same-lead',duplicate:keys.length>1});
  };
  const failed=await contactRoute.POST(request(body));assert.equal(failed.status,502);assert.equal((await failed.json()).saved,true);
  const retry=await contactRoute.POST(request(body));const receipt=await retry.json();assert.equal(receipt.ok,true);assert.deepEqual(receipt,{ok:true,emailNotificationSent:true});assert.equal(keys[0],keys[1]);
 });
 await t.test('SMS consent timestamps do not change retry identity, but edited content does',async()=>{
  const body={name:'Test',company:'Test',email:'test@example.com',phone:'2025550100',challenge:business.challenge,plannerBrief:'Reviewed test brief',submissionId:'consented-retry',smsConsent:true};
  const OriginalDate=globalThis.Date;let now='2026-10-09T12:00:00.000Z';
  const keys=[],payloads=[];
  process.env.PLANNER_EMAIL_ENABLED='false';
  globalThis.fetch=async(url,opts)=>{keys.push(opts.headers['X-TieGui-Idempotency-Key']);payloads.push(JSON.parse(opts.body));return Response.json({leadId:'test-lead'});};
  globalThis.Date=class extends OriginalDate {constructor(...args){super(...(args.length?args:[now]));}};
  try {
   assert.equal((await contactRoute.POST(request(body))).status,200);
   now='2026-10-09T12:00:01.000Z';
   assert.equal((await contactRoute.POST(request(body))).status,200);
   assert.notEqual(payloads[0].smsConsentCapturedAt,payloads[1].smsConsentCapturedAt);
   assert.equal(keys[0],keys[1]);
   await contactRoute.POST(request({...body,plannerBrief:'Owner revised the project scope'}));
   assert.notEqual(keys[1],keys[2]);
  } finally {globalThis.Date=OriginalDate;}
 });
 } finally { globalThis.fetch=originalFetch;for(const k of Object.keys(process.env))if(!(k in originalEnv))delete process.env[k];Object.assign(process.env,originalEnv); }
});

const chat = await import(compile(readFileSync(new URL("../lib/chat-handoff.ts", import.meta.url), "utf8")));

test("website chat passes only the visitor's text into an editable planner draft", () => {
  const payload = chat.makeChatHandoff([
    { role: "user", content: "I run an auto shop." },
    { role: "assistant", content: "A generated reply" },
    { role: "user", content: "Our budget is $3,000." },
  ]);
  payload.business.company = "Unrelated field";
  assert.deepEqual(chat.readChatHandoff(JSON.stringify(payload)), {
    challenge: "I run an auto shop.\n\nOur budget is $3,000.",
    industry: "Auto services",
  });
});

test("planner discards invalid, expired and oversized chat drafts", () => {
  const draft = chat.makeChatHandoff([{ role: "user", content: "A".repeat(1800) }]);
  assert.equal(draft.business.challenge.length, 1500);
  assert.equal(chat.readChatHandoff("invalid"), null);
  assert.equal(chat.readChatHandoff(JSON.stringify({ ...draft, savedAt: Date.now() - 86400001 })), null);
  assert.equal(chat.readChatHandoff(JSON.stringify({ ...draft, business: { challenge: "A".repeat(1501) } })), null);
});
