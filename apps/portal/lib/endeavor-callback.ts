import { prisma } from "@/lib/prisma";
import { lockInboundLeadPhone } from "@/lib/website-intake-dedupe";
import { sendOutboundSms } from "@/lib/sms";
import { recordOutboundSmsCommunicationEvent } from "@/lib/communication-events";
import { parseSmsComplianceKeyword } from "@/lib/sms-compliance";
import {
  allowsEndeavorCallback, allowsEndeavorOfficeVoice, buildEndeavorCallbackReply, ENDEAVOR_CALLBACK_DISCLOSURE,
  ENDEAVOR_CALLBACK_INTRO, ENDEAVOR_CALLBACK_SENDER, ENDEAVOR_PHONE_ONLY_DISCLOSURE, isFreshEndeavorCallbackOffer,
} from "@/lib/endeavor-callback-policy";

export async function offerEndeavorCallback(input: {
  callSid: string; orgId: string; leadId: string; caller: string; smsOffered: boolean;
}) {
  const { smsOffered, ...record } = input;
  if (!allowsEndeavorOfficeVoice(input.orgId, ENDEAVOR_CALLBACK_SENDER) ||
      !/^CA[0-9a-f]{32}$/i.test(input.callSid)) return null;
  const offer = await prisma.endeavorCallbackConsent.upsert({
    where: { callSid: input.callSid },
    create: { ...record, sender: ENDEAVOR_CALLBACK_SENDER,
      disclosure: smsOffered ? ENDEAVOR_CALLBACK_DISCLOSURE : ENDEAVOR_PHONE_ONLY_DISCLOSURE },
    update: {},
  });
  return offer.orgId === input.orgId && offer.leadId === input.leadId &&
    offer.caller === input.caller && !offer.pressedAt &&
    isFreshEndeavorCallbackOffer(offer.offeredAt, new Date()) ? offer.disclosure : null;
}

export async function acceptEndeavorCallback(input: {
  callSid: string; orgId: string; caller: string; to: string; digits: string;
}) {
  if (input.digits !== "1" || !allowsEndeavorCallback(input.orgId, input.to)) return false;
  const reservation = await prisma.$transaction(async tx => {
    await lockInboundLeadPhone(tx, input.orgId, input.caller);
    const offer = await tx.endeavorCallbackConsent.findUnique({ where: { callSid: input.callSid } });
    const now = new Date();
    if (!offer || offer.orgId !== input.orgId || offer.caller !== input.caller ||
        offer.sender !== input.to || offer.disclosure !== ENDEAVOR_CALLBACK_DISCLOSURE ||
        offer.digits === "2" || !isFreshEndeavorCallbackOffer(offer.offeredAt, now)) return null;
    if (offer.introMessageId) {
      const prior = await tx.message.findUnique({ where: { id: offer.introMessageId } });
      return { message: prior, alreadyReserved: true as const };
    }
    const call = await tx.call.findFirst({
      where: { twilioCallSid: offer.callSid, orgId: offer.orgId, leadId: offer.leadId,
        fromNumberE164: offer.caller, toNumberE164: offer.sender, direction: "INBOUND",
        communicationEvents: { some: { type: "NO_ANSWER" }, none: { type: "OWNER_ANSWERED" } } },
      select: { id: true },
    });
    if (!call) return null;
    const message = await tx.message.create({ data: {
      orgId: offer.orgId, leadId: offer.leadId, direction: "OUTBOUND", type: "AUTOMATION",
      fromNumberE164: offer.sender, toNumberE164: offer.caller, body: ENDEAVOR_CALLBACK_INTRO,
    } });
    await tx.endeavorCallbackConsent.update({
      where: { callSid: offer.callSid },
      data: { pressedAt: now, digits: input.digits, introMessageId: message.id },
    });
    return { message, alreadyReserved: false as const };
  });
  if (!reservation?.message) return false;
  if (reservation.alreadyReserved) return providerAccepted(reservation.message);
  const sent = await dispatchEndeavorCallbackMessage(reservation.message);
  return providerAccepted(sent);
}

export async function requestEndeavorPhoneCallback(input: {
  callSid: string; orgId: string; caller: string; to: string; digits: string;
}) {
  if (input.digits !== "2" || !allowsEndeavorOfficeVoice(input.orgId, input.to)) return false;
  return prisma.$transaction(async tx => {
    await lockInboundLeadPhone(tx, input.orgId, input.caller);
    const offer = await tx.endeavorCallbackConsent.findUnique({ where: { callSid: input.callSid } });
    const now = new Date();
    if (!offer || offer.orgId !== input.orgId || offer.caller !== input.caller ||
        offer.sender !== input.to || offer.digits === "1" ||
        !isFreshEndeavorCallbackOffer(offer.offeredAt, now)) return false;
    if (offer.phoneRequestedAt) return true;
    const lead = await tx.lead.findFirst({
      where: { id: offer.leadId, orgId: offer.orgId, phoneE164: offer.caller, deletedAt: null },
      select: { id: true },
    });
    if (!lead) return false;
    await tx.leadNote.create({
      data: { orgId: offer.orgId, leadId: lead.id,
        body: `Call me back (phone only)\nReturn number: ${offer.caller}\nSource: Endeavor unattended call, press 2\nRequested at: ${now.toISOString()}` },
    });
    await tx.lead.updateMany({
      where: { id: lead.id, orgId: offer.orgId,
        OR: [{ manualFollowUpAt: null }, { manualFollowUpAt: { gt: now } }] },
      data: { manualFollowUpAt: now },
    });
    await tx.endeavorCallbackConsent.update({
      where: { callSid: offer.callSid }, data: { digits: "2", pressedAt: now, phoneRequestedAt: now },
    });
    return true;
  });
}

function providerAccepted(message: { providerMessageSid: string | null; status: string | null }) {
  return Boolean(message.providerMessageSid && message.status && message.status !== "FAILED");
}

type ReservedMessage = {
  id: string;
  orgId: string;
  leadId: string;
  fromNumberE164: string;
  toNumberE164: string;
  body: string;
};

async function dispatchEndeavorCallbackMessage(message: ReservedMessage, actorUserId?: string) {
  // The reservation is committed before Twilio I/O. A timeout or process
  // crash leaves a claimed attempt and is never retried automatically.
  const result = await sendOutboundSms({
    orgId: message.orgId, leadId: message.leadId, fromNumberE164: message.fromNumberE164,
    toNumberE164: message.toNumberE164, body: message.body, endeavorCallbackMessageId: message.id,
    compliance: { leadId: message.leadId, useCase: "CONVERSATIONAL" },
  });
  return prisma.$transaction(async tx => {
    const saved = await tx.message.update({ where: { id: message.id }, data: {
      providerMessageSid: result.providerMessageSid,
      status: result.providerMessageSid ? result.status : "FAILED",
    } });
    await recordOutboundSmsCommunicationEvent(tx, {
      orgId: message.orgId, leadId: message.leadId, messageId: message.id, actorUserId,
      body: message.body, fromNumberE164: message.fromNumberE164, toNumberE164: message.toNumberE164,
      providerMessageSid: saved.providerMessageSid, status: saved.status, occurredAt: saved.createdAt,
      deliveryNotice: result.notice, providerStatus: result.providerStatus,
      providerErrorCode: result.providerErrorCode, providerErrorMessage: result.providerErrorMessage,
      providerAcceptedUnknown: result.providerAcceptedUnknown, failure: result.failure,
    });
    return saved;
  });
}

export async function sendEndeavorCallbackReply(input: {
  orgId: string; leadId: string; recipient: string; actorId: string; staff: unknown; scheduledAt: unknown;
}) {
  const now = new Date();
  const body = buildEndeavorCallbackReply(input.staff, input.scheduledAt, now);
  if (!body || !allowsEndeavorCallback(input.orgId, ENDEAVOR_CALLBACK_SENDER)) return null;
  const reserved = await prisma.$transaction(async tx => {
    await lockInboundLeadPhone(tx, input.orgId, input.recipient);
    const offer = await tx.endeavorCallbackConsent.findFirst({
      where: { orgId: input.orgId, leadId: input.leadId, caller: input.recipient,
        sender: ENDEAVOR_CALLBACK_SENDER, introMessageId: { not: null }, digits: "1",
        pressedAt: { gte: new Date(now.getTime() - 7 * 86_400_000) } },
      orderBy: { offeredAt: "desc" },
    });
    if (!offer?.introMessageId || offer.replyMessageId) return null;
    const intro = await tx.message.findUnique({ where: { id: offer.introMessageId } });
    if (!intro || !providerAccepted(intro)) return null;
    const inbound = await tx.message.findFirst({
      where: { orgId: input.orgId, leadId: input.leadId, direction: "INBOUND",
        fromNumberE164: input.recipient, toNumberE164: ENDEAVOR_CALLBACK_SENDER,
        providerMessageSid: { not: null }, createdAt: { gt: intro.createdAt } },
      orderBy: { createdAt: "desc" },
    });
    if (!inbound || !inbound.body.trim() || parseSmsComplianceKeyword(inbound.body)) return null;
    const message = await tx.message.create({ data: {
      orgId: input.orgId, leadId: input.leadId, direction: "OUTBOUND", type: "MANUAL",
      fromNumberE164: ENDEAVOR_CALLBACK_SENDER, toNumberE164: input.recipient, body,
    } });
    await tx.endeavorCallbackConsent.update({
      where: { callSid: offer.callSid }, data: { replyMessageId: message.id },
    });
    return message;
  });
  if (!reserved) return null;
  return dispatchEndeavorCallbackMessage(reserved, input.actorId);
}
