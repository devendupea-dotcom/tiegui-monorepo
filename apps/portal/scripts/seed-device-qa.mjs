/**
 * Repeatable, local-only records for checking the real signed-in portal.
 * Explicitly forbidden on production, shared preview, or when SMS is enabled.
 */
import { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";

const db = new URL(process.env.DATABASE_URL || "https://invalid.example");
const password = process.env.TIEGUI_QA_PASSWORD;
if (
  process.env.TIEGUI_QA_SEED !== "1" ||
  process.env.NODE_ENV === "production" ||
  process.env.TWILIO_SEND_ENABLED !== "false" ||
  db.protocol !== "postgresql:" ||
  db.hostname !== "127.0.0.1" ||
  db.pathname !== "/tiegui_device" ||
  !password || password.length < 12
) {
  throw new Error("Use an explicitly authorized loopback tiegui_device database, a test password, and disabled SMS.");
}

const prisma = new PrismaClient();
const OWNER = "device-qa-owner";
const CEDAR = "device-qa-cedar";
const MAPLE = "device-qa-maple";
const COMPLETE = new Date("2026-01-01T12:00:00Z");
try {
  await prisma.$transaction(async (tx) => {
    for (const [id, name] of [[CEDAR, "Cedar Yard Studio"], [MAPLE, "Maple Works Studio"]]) {
      const safe = { name, onboardingCompletedAt: COMPLETE, messagingLaunchMode: "LIVE_SMS", invoiceCollectionsEnabled: false, package: "MESSAGING_ENABLED" };
      await tx.organization.upsert({ where: { id }, create: { id, ...safe }, update: safe });
    }
    const email = "device.owner@example.test";
    const passwordHash = await hash(password, 12);
    await tx.user.upsert({
      where: { id: OWNER },
      create: { id: OWNER, email, name: "Morgan Tester", orgId: CEDAR, role: "CLIENT", calendarAccessRole: "OWNER", passwordHash },
      update: { passwordHash },
    });
    for (const organizationId of [CEDAR, MAPLE]) {
      await tx.organizationMembership.upsert({
        where: { organizationId_userId: { organizationId, userId: OWNER } },
        create: { organizationId, userId: OWNER, role: "OWNER" },
        update: { role: "OWNER", status: "ACTIVE" },
      });
    }
    for (const [slug, orgId, name, phoneE164] of [
      ["avery", CEDAR, "Avery Cole", "+12535550110"],
      ["jordan", MAPLE, "Jordan River", "+12535550113"],
    ]) {
      const customerId = "device-customer-" + slug;
      const leadId = "device-lead-" + slug;
      await tx.customer.upsert({ where: { id: customerId }, create: { id: customerId, orgId, name, phoneE164 }, update: {} });
      await tx.lead.upsert({ where: { id: leadId }, create: { id: leadId, orgId, customerId, contactName: name, phoneE164, ...(slug === "jordan" ? { lastInboundAt: new Date() } : {}) }, update: {} });
    }
    await tx.message.upsert({
      where: { id: "device-inbound-jordan" },
      create: { id: "device-inbound-jordan", orgId: MAPLE, leadId: "device-lead-jordan", direction: "INBOUND", fromNumberE164: "+12535550113", toNumberE164: "+12535550199", body: "Could you take a look at the patio next week?" },
      update: {},
    });
    await tx.estimate.upsert({
      where: { id: "device-estimate-patio" },
      create: { id: "device-estimate-patio", orgId: MAPLE, leadId: "device-lead-jordan", estimateNumber: "EST-0004", title: "Patio walkthrough", customerName: "Jordan River", total: "125", subtotal: "125" },
      update: {},
    });
    await tx.invoice.upsert({
      where: { id: "device-invoice-patio" },
      create: { id: "device-invoice-patio", orgId: MAPLE, customerId: "device-customer-jordan", invoiceNumber: "INV-0004", issueDate: COMPLETE, dueDate: COMPLETE, subtotal: "125", total: "125", balanceDue: "125" },
      update: {},
    });
  });
  console.log("Local QA workspaces initialized with synthetic leads, inbox, estimate, and invoice.");
} finally {
  await prisma.$disconnect();
}
