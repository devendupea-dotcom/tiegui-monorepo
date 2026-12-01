import { prisma } from "@/lib/prisma";
import { getTwilioOrgRuntimeConfigByOrgId } from "@/lib/twilio-org";
import { command, demoPhone, scenarioId, validSignature, type Turn } from "@/lib/sms-demo/core";
import { demoRuntime, demoAnswer } from "@/lib/sms-demo/runtime";
export const maxDuration=45;
function response(body="") { const safe=body.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');return new Response(`<Response>${body?`<Message>${safe}</Message>`:""}</Response>`,{headers:{"Content-Type":"text/xml; charset=utf-8"}}); }
export async function POST(req:Request) {
  try {
    const raw=await req.text();if (raw.length>12000) return new Response("",{status:413});
    const fields=Object.fromEntries(new URLSearchParams(raw));
    const orgId=process.env.SMS_DEMO_ORG_ID;const origin=process.env.SMS_DEMO_PUBLIC_ORIGIN;
    if (!orgId || !origin) return new Response("",{status:503});
    const config=await getTwilioOrgRuntimeConfigByOrgId(orgId);
    if (!config || config.twilioSubaccountSid!==process.env.SMS_DEMO_ACCOUNT_SID || config.phoneNumber!==process.env.SMS_DEMO_PHONE || fields.AccountSid!==config.twilioSubaccountSid || fields.To!==config.phoneNumber || !validSignature(process.env.SMS_DEMO_INBOUND_URL || `${origin.replace(/\/$/,"")}/api/public/sms-demo/inbound`,fields,req.headers.get('x-twilio-signature')||'',config.twilioAuthToken)) return new Response("",{status:403});
    const phone=demoPhone(fields.From);const sid=fields.MessageSid;const body=fields.Body?.trim()||"";
    if (!phone || !/^SM[a-f0-9]{32}$/i.test(sid||"")) return new Response("",{status:400});
    const keyword=command(body,fields.OptOutType);const day=new Date().toISOString().slice(0,10);
    const reply=await prisma.$transaction(async tx=>{
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${phone}))`;
      const receipt=await tx.$queryRaw<{sid:string}[]>`INSERT INTO "PublicSmsDemoReceipt" ("sid") VALUES (${sid}) ON CONFLICT DO NOTHING RETURNING "sid"`;
      if (!receipt.length) return "";
      await tx.$executeRaw`INSERT INTO "PublicSmsDemoRecipient" ("phone") VALUES (${phone}) ON CONFLICT DO NOTHING`;
      if (keyword==="STOP") {
        await tx.$executeRaw`UPDATE "PublicSmsDemoRecipient" SET "blocked"=true,"updatedAt"=NOW() WHERE "phone"=${phone}`;
        await tx.$executeRaw`UPDATE "PublicSmsDemoSession" SET "status"='stopped',"history"='[]'::jsonb WHERE "phone"=${phone}`;
        return fields.OptOutType ? "" : "TieGui Solutions: demo texts stopped. Reply START to opt back in.";
      }
      if (keyword==="START") { await tx.$executeRaw`UPDATE "PublicSmsDemoRecipient" SET "blocked"=false,"updatedAt"=NOW() WHERE "phone"=${phone}`;return fields.OptOutType ? "" : "TieGui Solutions: you’re opted back in. Choose a new demo at https://www.tieguisolutions.com/."; }
      if (keyword==="HELP") return fields.OptOutType ? "" : "TieGui Solutions automated demo. For help: admin@tieguisolutions.com. Reply STOP to end. No real appointments are booked.";
      const [recipient]=await tx.$queryRaw<{blocked:boolean}[]>`SELECT "blocked" FROM "PublicSmsDemoRecipient" WHERE "phone"=${phone}`;
      if (!recipient || recipient.blocked || process.env.SMS_DEMO_ENABLED!=="true") return "";
      const [session]=await tx.$queryRaw<{id:string;scenario:string;history:Turn[];turns:number}[]>`SELECT "id","scenario","history","turns" FROM "PublicSmsDemoSession" WHERE "phone"=${phone} AND "status"='active' AND "expiresAt">NOW() ORDER BY "createdAt" DESC LIMIT 1`;
      if (!session) return "";
      if (!body || body.length>1000 || session.turns>=6) { await tx.$executeRaw`UPDATE "PublicSmsDemoSession" SET "status"='complete' WHERE "id"=${session.id}`;return "That’s the end of this TieGui demo. Explore your own system at https://www.tieguisolutions.com/planner. No booking was made."; }
      const scenario=scenarioId(session.scenario);if (!scenario) return "";
      await tx.$executeRaw`INSERT INTO "PublicSmsDemoQuota" ("day") VALUES (${day}) ON CONFLICT DO NOTHING`;
      const quota=await tx.$queryRaw<{aiTurns:number}[]>`UPDATE "PublicSmsDemoQuota" SET "aiTurns"="aiTurns"+1 WHERE "day"=${day} AND "aiTurns"<180 RETURNING "aiTurns"`;
      let answer="This demo is paused for now. You can explore the examples at tieguisolutions.com/ai-demo.";
      const history:Turn[]=[...session.history,{role:"user",content:body}];
      if (quota.length) { try { answer=await demoAnswer(await demoRuntime(),scenario,history); } catch { await tx.$executeRaw`UPDATE "PublicSmsDemoSession" SET "status"='paused' WHERE "id"=${session.id}`; } }
      else await tx.$executeRaw`UPDATE "PublicSmsDemoSession" SET "status"='complete' WHERE "id"=${session.id}`;
      const stored=JSON.stringify([...history,{role:"assistant",content:answer}]);
      await tx.$executeRaw`UPDATE "PublicSmsDemoSession" SET "history"=${stored}::jsonb,"turns"="turns"+1 WHERE "id"=${session.id}`;
      return answer;
    },{timeout:25000,maxWait:5000});
    return response(reply);
  } catch { console.error("SMS demo webhook unavailable");return new Response("",{status:503}); }
}
