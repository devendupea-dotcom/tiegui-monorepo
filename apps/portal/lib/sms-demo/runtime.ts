import { getTwilioOrgRuntimeConfigByOrgId, validateTwilioOrgConfig } from "@/lib/twilio-org";
import { prisma } from "@/lib/prisma";
import { prompt, replyText, type DemoScenario, type Turn } from "./core";
// Never fall back to the global/master Twilio account.
export async function demoRuntime() {
  const orgId=process.env.SMS_DEMO_ORG_ID?.trim();
  const expectedSid=process.env.SMS_DEMO_ACCOUNT_SID?.trim();
  const expectedPhone=process.env.SMS_DEMO_PHONE?.trim();
  const origin=process.env.SMS_DEMO_PUBLIC_ORIGIN?.trim();
  const key=process.env.AZURE_OPENAI_API_KEY?.trim();
  const endpoint=process.env.AZURE_OPENAI_ENDPOINT?.trim();
  const model=process.env.OPENAI_CONVERSATIONAL_SMS_MODEL?.trim();
  if (process.env.SMS_DEMO_ENABLED!=="true" || !orgId || !expectedSid || !expectedPhone || !origin || !key || !endpoint || !model || !process.env.SMS_DEMO_SHARED_SECRET || !process.env.SMS_DEMO_TURNSTILE_SECRET) throw new Error("demo_not_configured");
  if (expectedSid===process.env.TWILIO_ACCOUNT_SID?.trim()) throw new Error("demo_master_account_forbidden");
  const org=await prisma.organization.findUnique({where:{id:orgId},select:{name:true,website:true}});
  if (!org || !/tiegui/i.test(org.name) || !org.website || !/^https?:\/\/(www\.)?tieguisolutions\.com\/?$/i.test(org.website)) throw new Error("demo_org_identity_unverified");
  const config=await getTwilioOrgRuntimeConfigByOrgId(orgId);
  if (!config || config.status!=="ACTIVE" || config.twilioSubaccountSid!==expectedSid || config.phoneNumber!==expectedPhone) throw new Error("demo_account_unverified");
  if (new URL(origin).protocol!=="https:") throw new Error("demo_origin_invalid");
  return { config, origin, key, endpoint, model };
}
export async function verifyDemoSender(config: Awaited<ReturnType<typeof demoRuntime>>["config"]) {
  const verified=await validateTwilioOrgConfig({twilioSubaccountSid:config.twilioSubaccountSid,twilioAuthToken:config.twilioAuthToken,messagingServiceSid:config.messagingServiceSid,phoneNumber:config.phoneNumber});
  if (!verified.ok) throw new Error("demo_sender_unverified");
}
export async function demoAnswer(runtime: Awaited<ReturnType<typeof demoRuntime>>, scenario: DemoScenario, history: Turn[]) {
  const base=runtime.endpoint.replace(/\/$/,"");
  const url=base.endsWith("/openai/v1") ? `${base}/responses` : base.endsWith("/openai") ? `${base}/v1/responses` : `${base}/openai/v1/responses`;
  const result=await fetch(url,{method:"POST",headers:{Authorization:`Bearer ${runtime.key}`,"Content-Type":"application/json"},body:JSON.stringify({model:runtime.model,max_output_tokens:180,store:false,instructions:prompt(scenario),input:history}),signal:AbortSignal.timeout(10000)});
  if (!result.ok) throw new Error("demo_ai_unavailable");
  const payload=await result.json();
  const text=payload.output_text || payload.output?.flatMap((o:{content?:{type:string;text?:string}[]})=>o.content||[]).filter((o:{type:string})=>o.type==="output_text").map((o:{text:string})=>o.text).join("");
  return replyText(typeof text==="string" ? text : "");
}
