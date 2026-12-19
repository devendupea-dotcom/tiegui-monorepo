// Run only on the disposable verified_sms_qa fixture schema after the SMS reply migration.
// From apps/portal: node --import tsx scripts/qa-verified-sms-replies.cjs
const assert = require('node:assert/strict');
const {createHmac,randomBytes} = require('node:crypto');
const u = new URL(process.env.DATABASE_URL);
assert.equal(u.hostname,'127.0.0.1');assert.equal(u.port,'55538');assert.equal(u.searchParams.get('schema'),'verified_sms_qa');
assert.equal(process.env.TWILIO_SEND_ENABLED,'false');assert.equal(process.env.CONVERSATIONAL_SMS_LLM_ENABLED,'false');
const calls=[];
const emails=[];
process.env.RESEND_API_KEY='re_fixture_not_a_real_key';
process.env.RESEND_FROM='test@example.invalid';
let modelCalls=0;
const modelReply="What is the address of the lawn you would like us to mow?";
global.fetch=async(input,init)=>{
 const url=new URL(String(input));

 if(url.hostname==='api.resend.com'){
   assert.equal(url.pathname,'/emails');assert.equal(init.method,'POST');
   emails.push({data:JSON.parse(init.body),headers:new Headers(init.headers)});
   return Response.json({id:'fixture-email'});
 }
 if(url.hostname==='sms-fixture.example'){
   assert.match(url.pathname,/\/responses$/);modelCalls++;
   return Response.json({output_text:JSON.stringify({confidence:0.99,shouldHandoff:false,workSummary:'Mowing',replyBody:modelReply})});
 }
 assert.equal(url.hostname,'api.twilio.com');
 assert.match(url.pathname,/\/Messages\.json$/);
 assert.equal(init.method,'POST');
 const form=new URLSearchParams(init.body);calls.push(Object.fromEntries(form.entries()));
 return Response.json({sid:'SM'+randomBytes(16).toString('hex'),status:'sent'});
};
const Module=require('node:module');
const realLoad=Module._load;
Module._load=function(name,...args){return name==='server-only'?{}:realLoad.call(this,name,...args);};
const root=process.cwd();
const {prisma}=require(root+'/lib/prisma.ts');
const {encryptTwilioAuthToken}=require(root+'/lib/twilio-config-crypto.ts');
const {POST}=require(root+'/app/api/twilio/sms/inbound/route.ts');
const {processDueSmsDispatchQueue}=require(root+'/lib/sms-dispatch-queue.ts');
const {maybeSendOwnerLeadReviewNotification}=require(root+'/lib/org-owner-notifications.ts');
const suffix=randomBytes(16).toString('hex');
const token='fixture-only-'+suffix, account='AC'+suffix, service='MG'+suffix;
const from='+12535550141', url='http://127.0.0.1:3117/api/twilio/sms/inbound';
const sid=()=> 'SM'+randomBytes(16).toString('hex');
let org;
async function inbound(customer,body,messageId=sid(),signed=true){
 const fields={AccountSid:account,From:customer,To:from,Body:body,MessageSid:messageId};
 const payload=url+Object.keys(fields).sort().map(k=>k+fields[k]).join('');
 const headers=signed?{'x-twilio-signature':createHmac('sha1',token).update(payload).digest('base64')}:{};
 return POST(new Request(url,{method:'POST',body:new URLSearchParams(fields),headers}));
}
const job=(messageId)=>prisma.smsDispatchQueue.findFirstOrThrow({where:{orgId:org.id,replyToMessageSid:messageId}});
const due=(id)=>prisma.smsDispatchQueue.update({where:{id},data:{sendAfterAt:new Date(Date.now()-3000)}});
(async()=>{
 await prisma.smsDispatchQueue.deleteMany({where:{org:{name:'Synthetic SMS QA'}}});
 org=await prisma.organization.create({data:{name:'Synthetic SMS QA',smsFromNumberE164:from,smsQuietHoursStartMinute:0,smsQuietHoursEndMinute:0}});
 await prisma.organizationTwilioConfig.create({data:{organizationId:org.id,twilioSubaccountSid:account,twilioAuthTokenEncrypted:encryptTwilioAuthToken(token),messagingServiceSid:service,phoneNumber:from,status:'ACTIVE'}});
 const first='+12535550142',firstSid=sid();
 assert.equal((await inbound(first,'Can I get a quote for lawn mowing?',firstSid,false)).status,403);
 assert.equal(await prisma.message.count({where:{orgId:org.id}}),0);
 const retries=await Promise.all([inbound(first,'Can I get a quote for lawn mowing?',firstSid),inbound(first,'Can I get a quote for lawn mowing?',firstSid)]);
 assert.deepEqual(retries.map(x=>x.status),[200,200]);
 assert.equal(await prisma.smsDispatchQueue.count({where:{orgId:org.id,replyToMessageSid:firstSid}}),1);
 const valid=await job(firstSid);
 await due(valid.id);
 // Switch only this process after a strict external-fetch mock is installed.
 process.env.TWILIO_SEND_ENABLED='true';
 const report=await processDueSmsDispatchQueue();
 if(report.sent!==1){const j=await job(firstSid); console.error({report,status:j.status,reason:j.lastError,attempts:j.attemptCount});}
 assert.equal(report.sent,1);
 assert.equal(calls.length,1);assert.equal(calls[0].From,from);assert.equal(calls[0].To,first);assert.equal(calls[0].MessagingServiceSid,service);
 assert.match(calls[0].Body,/Reply STOP/i);
 assert.equal(await prisma.smsConsent.count({where:{orgId:org.id,phoneE164:first}}),0);
 assert.equal(await prisma.message.count({where:{orgId:org.id,leadId:valid.leadId,direction:'OUTBOUND',type:'AUTOMATION'}}),1);
 console.log('PASS signed customer SMS → queued once → authorized → mock Twilio → outbound saved; no opt-in created');
 const stop='+12535550143',stopSid=sid();
 assert.equal((await inbound(stop,'Can I get a quote for lawn mowing?',stopSid)).status,200);
 const stopped=await job(stopSid);await due(stopped.id);
 assert.equal((await inbound(stop,'STOP')).status,200);
 await processDueSmsDispatchQueue();
 assert.equal(calls.length,1);
 assert.equal((await prisma.smsDispatchQueue.findUniqueOrThrow({where:{id:stopped.id}})).status,'FAILED');
 assert.equal((await prisma.smsConsent.findFirstOrThrow({where:{orgId:org.id,phoneE164:stop}})).status,'OPTED_OUT');
 console.log('PASS STOP cancels queued reply without dispatching it');
 const human='+12535550144',humanSid=sid();
 await inbound(human,'Can I get a quote for lawn mowing?',humanSid);
 const takeover=await job(humanSid);await due(takeover.id);
 await prisma.leadConversationState.update({where:{leadId:takeover.leadId},data:{stage:'HUMAN_TAKEOVER'}});
 assert.equal((await processDueSmsDispatchQueue()).skippedStale,1);assert.equal(calls.length,1);
 console.log('PASS human takeover suppresses queued AI reply');
 const off='+12535550145',offSid=sid();
 await inbound(off,'Can I get a quote for lawn mowing?',offSid);
 const disabled=await job(offSid);await due(disabled.id);
 await prisma.organization.update({where:{id:org.id},data:{autoReplyEnabled:false}});
 assert.equal((await processDueSmsDispatchQueue()).skippedStale,1);assert.equal(calls.length,1);
 const later=sid();await inbound('+12535550146','I need help with mowing.',later);
 assert.equal(await prisma.smsDispatchQueue.count({where:{orgId:org.id,replyToMessageSid:later}}),0);
 console.log('PASS turning off auto-reply protects already queued jobs and new inbound');
 await prisma.organization.update({where:{id:org.id},data:{autoReplyEnabled:true}});
 const proactive=await prisma.smsDispatchQueue.create({data:{orgId:org.id,leadId:valid.leadId,kind:'MISSED_CALL_INTRO',messageType:'AUTOMATION',fromNumberE164:from,toNumberE164:first,body:'A proactive text',sendAfterAt:new Date(Date.now()-1000)}});
 await processDueSmsDispatchQueue();
 assert.equal(calls.length,1);
 assert.equal((await prisma.smsDispatchQueue.findUniqueOrThrow({where:{id:proactive.id}})).status,'FAILED');
 console.log('PASS proactive send without explicit opt-in cannot borrow an incoming text');
 process.env.CONVERSATIONAL_SMS_LLM_ENABLED='true';process.env.AZURE_OPENAI_API_KEY='synthetic-key-not-real';
 process.env.AZURE_OPENAI_ENDPOINT='https://sms-fixture.example/openai/v1/';
 const aiCustomer='+12535550147',aiSid=sid();
 assert.equal((await inbound(aiCustomer,'Can I get a quote for lawn mowing?',aiSid)).status,200);
 const aiJob=await job(aiSid);

 assert.ok(modelCalls>0,"mock model not called");assert.ok(aiJob.body.includes(modelReply),"queued body: "+aiJob.body);
 await due(aiJob.id);
 assert.equal((await processDueSmsDispatchQueue()).sent,1);
 assert.equal(calls.length,2);assert.ok(calls[1].Body.includes(modelReply));assert.equal(calls[1].To,aiCustomer);
 console.log('PASS mock model generated copy flowed through the real reply queue and mock Twilio');
 assert.equal(emails.length,0,'ordinary intake does not notify the owner');
 const owner='owner@example.invalid';
 await prisma.organizationMessagingSettings.upsert({
   where:{orgId:org.id},update:{ownerAlertEmail:owner,ownerEmailAlertsEnabled:true},
   create:{orgId:org.id,ownerAlertEmail:owner,ownerEmailAlertsEnabled:true},
 });
 const handoff='+12535550148',handoffSid=sid();
 const privateText='Can I speak to a person? My gate code is 987654.';
 assert.equal((await inbound(handoff,privateText,handoffSid)).status,200);
 assert.equal((await inbound(handoff,privateText,handoffSid)).status,200);
 const msg=await prisma.message.findUniqueOrThrow({where:{providerMessageSid:handoffSid}});
 assert.equal(emails.length,1);
 assert.deepEqual(emails[0].data.to,[owner]);
 assert.ok(emails[0].headers.get('idempotency-key'));
 assert.match(emails[0].data.text,new RegExp('/app/inbox\\?orgId='+org.id+'&leadId='+msg.leadId));
 assert.doesNotMatch(emails[0].data.text,/987654|5550148/);
 const checkAgain=await maybeSendOwnerLeadReviewNotification({orgId:org.id,leadId:msg.leadId,reason:'Customer waiting on reply'});
 assert.equal(checkAgain,'duplicate');assert.equal(emails.length,1);
 const ownerAlerts=await prisma.communicationEvent.findMany({where:{orgId:org.id,summary:'Owner alert: Inbox reply needed'}});
 assert.equal(ownerAlerts.length,1);assert.equal(ownerAlerts[0].leadId,null);
 console.log('PASS handoff emails the configured owner once, with the signed-in inbox link and no private customer text');
 console.log('All checks used fictional numbers and mock providers; no external requests were made.');
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>prisma.$disconnect());
