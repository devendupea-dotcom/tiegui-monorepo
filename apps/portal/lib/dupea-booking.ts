import type { Prisma } from "@prisma/client";
import type { NormalizedWebsiteLeadPayload } from "./public-website-leads";

export const DUPEA_SOURCE = "f7c7037a-a2f4-4f6b-aed1-7d08eaf7d79e";

type Booking = { key: string; revision: number; status: string; starts: string[]; minutes: number };

export function validBooking(value: unknown, key: string): value is Booking {
  const b = value as Booking;
  return !!b && b.key === key && /^dupea\.v1\.[a-f0-9]{64}$/.test(key) &&
    Number.isSafeInteger(b.revision) && b.revision > 0 &&
    ["Submitted", "Approved", "Canceled", "Declined", "Time change suggested"].includes(b.status) &&
    Number.isInteger(b.minutes) && b.minutes > 0 && b.minutes <= 240 &&
    Array.isArray(b.starts) && b.starts.length <= 52 &&
    (b.status === "Approved" ? b.starts.length > 0 : !b.starts.length) &&
    b.starts.every((s, i) => typeof s === "string" && Number.isFinite(Date.parse(s)) &&
      new Date(s).toISOString() === s && (!i || s > b.starts[i-1]!));
}

export async function mirrorBooking(tx: Prisma.TransactionClient, orgId: string,
  contact: NormalizedWebsiteLeadPayload, booking: Booking, hash: string) {
  // Serialize this one source so simultaneous family submissions share a customer.
  const sourceId = DUPEA_SOURCE;
  await tx.websiteLeadSource.update({where:{id:sourceId, orgId, active:true}, data:{lastUsedAt:new Date()}});
  const where = {sourceId_idempotencyKey:{sourceId, idempotencyKey:booking.key}};
  const receipt = await tx.websiteLeadSubmissionReceipt.findUnique({where});
  if (receipt && (receipt.orgId !== orgId || !receipt.createdCustomerId || !receipt.createdLeadId)) throw Error("receipt");
  // Legacy v1 receipts contain only the original hash. Keep their customer and lead IDs.
  const revision = Number(receipt?.requestHash.match(/^mirror:(\d+):/)?.[1] || 0);
  const requestHash = "mirror:" + booking.revision + ":" + hash;
  if (revision >= booking.revision) {
    if (receipt?.requestHash !== requestHash) throw Error("stale booking");
    return {customerId:receipt.createdCustomerId, leadId:receipt.createdLeadId, duplicate:true};
  }

  const phoneE164 = contact.phoneE164;
  const existing = await tx.customer.findFirst({where:{orgId, phoneE164}, orderBy:{createdAt:"desc"}});
  const customer = existing
    ? await tx.customer.update({where:{id:existing.id, orgId},data:{
        name:existing.name || contact.name, email:existing.email || contact.email || null}})
    : await tx.customer.create({data:{orgId, phoneE164, name:contact.name, email:contact.email || null}});
  const customerId = customer.id;
  const status = booking.status === "Approved" ? "BOOKED" :
    ["Canceled","Declined"].includes(booking.status) ? "NOT_INTERESTED" : "NEW";
  const sourceDetail = "DUPEA | " + booking.status + " | " + contact.reason;
  const fields = {customerId, phoneE164, contactName:contact.name, sourceDetail};
  const prior = receipt ? await tx.lead.findFirstOrThrow({where:{id:receipt.createdLeadId!, orgId}}) : null;
  const lead = prior
    ? await tx.lead.update({where:{id:prior.id, orgId},data:{...fields, status:prior.status === "DNC" ? "DNC" : status}})
    : await tx.lead.create({data:{...fields,orgId,status,leadSource:"FORM",sourceType:"ORGANIC"}});
  const leadId = lead.id;
  const noteId = "dupea-note-" + booking.key;
  await tx.leadNote.upsert({where:{id:noteId,orgId,leadId},create:{id:noteId,orgId,leadId,body:contact.message},
    update:{body:contact.message}});

  const prefix = "dupea-event-" + booking.key + "-";
  const ids = booking.starts.map((_,i)=>prefix+i);
  await tx.event.updateMany({where:{orgId,leadId,id:{startsWith:prefix,notIn:ids},status:{not:"CANCELLED"}},
    data:{status:"CANCELLED",busy:false}});
  for (const [i, start] of booking.starts.entries()) {
    const id = ids[i];
    const fields = {customerId, customerName:contact.name, title:"DUPEA: " + contact.reason,
      startAt:new Date(start),endAt:new Date(Date.parse(start)+booking.minutes*60000),
      status:"CONFIRMED" as const, busy:false, syncStatus:"OK" as const};
    await tx.event.upsert({where:{id,orgId,leadId},create:{id,orgId,leadId,type:"ADMIN",provider:"LOCAL",...fields},update:fields});
  }
  const data = {requestHash,createdCustomerId:customerId,createdLeadId:leadId};
  await tx.websiteLeadSubmissionReceipt.upsert({where,create:{...data,orgId,sourceId,idempotencyKey:booking.key},update:data});
  return {customerId,leadId,duplicate:false};
}
