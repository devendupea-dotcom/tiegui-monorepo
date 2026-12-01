import { createHash, randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { sendTwilioMessageWithConfig } from "@/lib/twilio-org";
import { CONSENT_TEXT, CONSENT_VERSION, demoPhone, demoScenarios, scenarioId, validStart } from "@/lib/sms-demo/core";
import { demoRuntime, verifyDemoSender } from "@/lib/sms-demo/runtime";
export const maxDuration=45;
export async function POST(req:Request) {
  const fail=(error:string,status:number)=>NextResponse.json({ok:false,error},{status});
  try {
    const raw=await req.text();if (raw.length>4096) return fail("Request too large.",413);
    const secret=process.env.SMS_DEMO_SHARED_SECRET;
    if (!secret || !validStart(secret,req.headers.get("x-demo-time")||"",raw,req.headers.get("x-demo-signature")||"")) return fail("Unauthorized.",401);
    const input=JSON.parse(raw);const scenario=scenarioId(input.scenario);const phone=demoPhone(input.phone);
    if (!scenario || !phone || input.consent!==true || input.consentVersion!==CONSENT_VERSION || !/^[a-f0-9]{64}$/.test(input.ipHash||"") || !/^[\da-f-]{36}$/i.test(input.requestId||"") || typeof input.token!=="string" || input.token.length>2048) return fail("Choose a demo, enter a US number, and agree to demo texts.",400);
    const runtime=await demoRuntime();
    const challenge=await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify",{method:"POST",body:new URLSearchParams({secret:process.env.SMS_DEMO_TURNSTILE_SECRET!,response:input.token}),signal:AbortSignal.timeout(8000)});
    const verified=await challenge.json();if (!verified.success || verified.hostname!=="www.tieguisolutions.com" || verified.action!=="sms-demo") return fail("Please complete the verification again.",400);
    await verifyDemoSender(runtime.config);
    const id=createHash("sha256").update(`${input.requestId}:${phone}`).digest("hex");const day=new Date().toISOString().slice(0,10);
    const outcome=await prisma.$transaction(async tx=>{
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${phone}))`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${input.ipHash}))`;
      await tx.$executeRaw`DELETE FROM "PublicSmsDemoSession" WHERE "createdAt" < NOW()-INTERVAL '24 hours'`;
      await tx.$executeRaw`DELETE FROM "PublicSmsDemoReceipt" WHERE "createdAt" < NOW()-INTERVAL '24 hours'`;
      await tx.$executeRaw`INSERT INTO "PublicSmsDemoRecipient" ("phone") VALUES (${phone}) ON CONFLICT DO NOTHING`;
      const [recipient]=await tx.$queryRaw<{blocked:boolean}[]>`SELECT "blocked" FROM "PublicSmsDemoRecipient" WHERE "phone"=${phone}`;
      if (!recipient) throw new Error("demo_recipient_unavailable");
      if (recipient.blocked) return "blocked";
      const prior=await tx.$queryRaw<{status:string}[]>`SELECT "status" FROM "PublicSmsDemoSession" WHERE "id"=${id}`;
      if (prior[0]) return prior[0].status==="active" ? "duplicate" : "pending";
      const [counts]=await tx.$queryRaw<{phoneCount:bigint;ipCount:bigint;activeCount:bigint}[]>`SELECT count(*) FILTER(WHERE "phone"=${phone}) AS "phoneCount",count(*) FILTER(WHERE "ipHash"=${input.ipHash}) AS "ipCount",count(*) FILTER(WHERE "phone"=${phone} AND "status" IN ('starting','active') AND "expiresAt">NOW()) AS "activeCount" FROM "PublicSmsDemoSession" WHERE "createdAt">NOW()-INTERVAL '24 hours'`;
      if (!counts) throw new Error("demo_quota_unavailable");
      if (Number(counts.activeCount)>0) return "active";
      if (Number(counts.phoneCount)>=2 || Number(counts.ipCount)>=5) return "limited";
      await tx.$executeRaw`INSERT INTO "PublicSmsDemoQuota" ("day") VALUES (${day}) ON CONFLICT DO NOTHING`;
      const rows=await tx.$queryRaw<{starts:number}[]>`UPDATE "PublicSmsDemoQuota" SET "starts"="starts"+1 WHERE "day"=${day} AND "starts"<30 RETURNING "starts"`;
      if (!rows.length) return "limited";
      const expires=new Date(Date.now()+30*60*1000);
      await tx.$executeRaw`INSERT INTO "PublicSmsDemoSession" ("id","phone","scenario","status","consentVersion","consentText","expiresAt","ipHash") VALUES (${id},${phone},${scenario},'starting',${CONSENT_VERSION},${CONSENT_TEXT},${expires},${input.ipHash})`;
      return "new";
    });
    if (outcome==="duplicate") return NextResponse.json({ok:true,duplicate:true});
    if (outcome!=="new") return fail(outcome==="blocked" ? "This number has opted out. Text START to the demo number to opt back in before starting a new demo." : outcome==="active" ? "You already have a demo running. Reply to that text before starting another." : outcome==="pending" ? "Your first request is already processing. Please check your texts; don’t resubmit." : "Demo limit reached. Please try another day.",429);
    const sent=await prisma.$transaction(async tx=>{
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${phone}))`;
      const [recipient]=await tx.$queryRaw<{blocked:boolean}[]>`SELECT "blocked" FROM "PublicSmsDemoRecipient" WHERE "phone"=${phone}`;
      if (!recipient || recipient.blocked) throw new Error("demo_opted_out_before_send");
      const result=await sendTwilioMessageWithConfig({config:runtime.config,toNumberE164:phone,body:demoScenarios[scenario].opening,requestTimeoutMs:8000});
      // Never retry an uncertain send automatically: reservation remains consumed.
      const status=result.ok ? "active" : result.providerAcceptedUnknown ? "uncertain" : "failed";
      const history=JSON.stringify([{role:"assistant",content:demoScenarios[scenario].opening}]);
      await tx.$executeRaw`UPDATE "PublicSmsDemoSession" SET "status"=${status},"history"=${history}::jsonb,"initialMessageSid"=${result.providerMessageSid} WHERE "id"=${id}`;
      return result;
    },{timeout:15000,maxWait:5000});
    if (!sent.ok) return fail(sent.providerAcceptedUnknown ? "The text may have been accepted. Check your phone before trying again." : "The demo text could not be sent. Please try another day.",502);
    return NextResponse.json({ok:true});
  } catch { console.error("SMS demo start unavailable",{reference:randomUUID()});return fail("The live demo is unavailable right now. Explore the on-page examples instead.",503); }
}
