import { prisma } from "@/lib/prisma";
import { command, demoPhone } from "./core";
import { POST as demoInbound } from "@/app/api/public/sms-demo/inbound/route";
export async function routeDemoInbound(req:Request):Promise<Response|null> {
  // Opt-outs remain mirrored after disabling the demo; normal business compliance
  // still handles the same request and its provider auto-confirmation.
  if (!process.env.SMS_DEMO_ORG_ID || !process.env.SMS_DEMO_ACCOUNT_SID || !process.env.SMS_DEMO_PHONE) return null;
  const raw=await req.text();if(raw.length>12000)return null;
  const data=Object.fromEntries(new URLSearchParams(raw));const phone=demoPhone(data.From);
  if(!phone || data.AccountSid!==process.env.SMS_DEMO_ACCOUNT_SID || data.To!==process.env.SMS_DEMO_PHONE)return null;
  try{
    if(command(data.Body||'',data.OptOutType)) {
      const response=await demoInbound(new Request(req.url,{method:'POST',headers:req.headers,body:raw}));
      // A configuration/storage failure must fail closed; Twilio retries it instead
      // of silently acknowledging an opt-out that was not mirrored.
      return response.status===200 ? null : response;
    }
    if(process.env.SMS_DEMO_ENABLED!=="true")return null;
    const sessions=await prisma.$queryRaw<{id:string}[]>`SELECT "id" FROM "PublicSmsDemoSession" WHERE "phone"=${phone} AND "status"='active' AND "expiresAt">NOW() LIMIT 1`;
    return sessions.length ? demoInbound(new Request(req.url,{method:'POST',headers:req.headers,body:raw})) : null;
  }catch{return new Response('',{status:503});}
}
