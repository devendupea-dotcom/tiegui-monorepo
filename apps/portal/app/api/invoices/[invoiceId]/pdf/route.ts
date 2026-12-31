import { invoiceLogo } from "@/lib/photo-publication";
import { NextResponse } from "next/server";
import type { InvoiceTerms } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  AppApiError,
  assertOrgReadAccess,
  canManageAnyOrgJobs,
  requireAppApiActor,
} from "@/lib/app-api-permissions";
import {
  buildInvoiceWorkerLeadAccessWhere,
  DEFAULT_INVOICE_TERMS,
  formatInvoiceNumber,
  getInvoiceActionContext,
  getInvoiceReadJobContext,
  normalizeInvoiceTerms,
} from "@/lib/invoices";
import { normalizeInvoiceTemplate } from "@/lib/invoice-template";
import { buildInvoicePdfV2 } from "@/lib/invoice-pdf";
import { capturePortalError, trackPortalEvent } from "@/lib/telemetry";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = {
  params: Promise<{
    invoiceId: string;
  }>;
};

async function hasInvoiceTermsColumn(): Promise<boolean> {
  const rows = await prisma.$queryRaw<Array<{ exists: boolean }>>`
    SELECT EXISTS (
      SELECT 1
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'Invoice'
        AND column_name = 'terms'
    ) AS "exists"
  `;

  return rows[0]?.exists === true;
}

async function resolveInvoiceTerms(invoiceId: string): Promise<InvoiceTerms> {
  if (!(await hasInvoiceTermsColumn())) {
    return DEFAULT_INVOICE_TERMS;
  }

  const rows = await prisma.$queryRaw<Array<{ terms: string | null }>>`
    SELECT "terms"::text AS "terms"
    FROM "Invoice"
    WHERE "id" = ${invoiceId}
    LIMIT 1
  `;

  return normalizeInvoiceTerms(rows[0]?.terms);
}

async function assertWorkerCanViewInvoice(input: {
  actorId: string;
  orgId: string;
  invoiceId: string;
  leadId: string | null;
}) {
  if (!input.leadId) {
    throw new AppApiError("Workers can only access invoices linked to assigned jobs.", 403);
  }

  const allowed = await prisma.lead.findFirst({
    where: {
      id: input.leadId,
      orgId: input.orgId,
      ...buildInvoiceWorkerLeadAccessWhere({
        actorId: input.actorId,
        invoiceId: input.invoiceId,
      }),
    },
    select: { id: true },
  });

  if (!allowed) {
    throw new AppApiError("Workers can only access invoices for assigned jobs.", 403);
  }
}

export async function GET(req: Request, props: RouteContext) {
  const params = await props.params;
  try {
    const url = new URL(req.url);
    const inline = url.searchParams.get("inline") === "1";

    const actor = await requireAppApiActor();
    const invoice = await prisma.invoice.findUnique({
      where: { id: params.invoiceId },
      select: {
        id: true,
        orgId: true,
        legacyLeadId: true,
        sourceJobId: true,
        invoiceNumber: true,
        status: true,
        subtotal: true,
        taxRate: true,
        taxAmount: true,
        total: true,
        amountPaid: true,
        balanceDue: true,
        issueDate: true,
        dueDate: true,
        notes: true,
        org: {
          select: {
            id: true,
            name: true,
            legalName: true,
            addressLine1: true,
            addressLine2: true,
            city: true,
            state: true,
            zip: true,
            phone: true,
            email: true,
            website: true,
            licenseNumber: true,
            ein: true,
            invoicePaymentInstructions: true,
            invoiceTemplate: true,
            logoPhotoId: true,
          },
        },
        customer: {
          select: {
            name: true,
            phoneE164: true,
            email: true,
            addressLine: true,
          },
        },
        legacyLead: {
          select: {
            id: true,
            contactName: true,
            businessName: true,
            phoneE164: true,
            city: true,
          },
        },
        sourceJob: {
          select: {
            id: true,
            leadId: true,
            customerName: true,
            serviceType: true,
            projectType: true,
          },
        },
        lineItems: {
          select: {
            description: true,
            quantity: true,
            unitPrice: true,
            lineTotal: true,
          },
          orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
        },
      },
    });

    if (!invoice) {
      throw new AppApiError("Invoice not found.", 404);
    }

    const terms = await resolveInvoiceTerms(invoice.id);
    const invoiceActionContext = getInvoiceActionContext({
      legacyLeadId: invoice.legacyLeadId,
      sourceJobId: invoice.sourceJobId,
      sourceJob: invoice.sourceJob,
    });

    assertOrgReadAccess(actor, invoice.orgId);

    if (!actor.internalUser && !canManageAnyOrgJobs(actor) && actor.calendarAccessRole === "WORKER") {
      await assertWorkerCanViewInvoice({
        actorId: actor.id,
        orgId: invoice.orgId,
        invoiceId: invoice.id,
        leadId: invoiceActionContext.leadId,
      });
    }

    const jobContext = getInvoiceReadJobContext({
      legacyLeadId: invoice.legacyLeadId,
      sourceJobId: invoice.sourceJobId,
      legacyLead: invoice.legacyLead,
      sourceJob: invoice.sourceJob,
    });
    const jobLabel = jobContext.primaryLabel;

    const logo = await invoiceLogo({ orgId: invoice.orgId, logoPhotoId: invoice.org.logoPhotoId });

    const pdfBuffer = await buildInvoicePdfV2({
      invoiceNumber: invoice.invoiceNumber,
      status: invoice.status,
      terms,
      template: normalizeInvoiceTemplate(invoice.org.invoiceTemplate),
      issueDate: invoice.issueDate,
      dueDate: invoice.dueDate,
      org: {
        name: invoice.org.name,
        legalName: invoice.org.legalName,
        addressLine1: invoice.org.addressLine1,
        addressLine2: invoice.org.addressLine2,
        city: invoice.org.city,
        state: invoice.org.state,
        zip: invoice.org.zip,
        phone: invoice.org.phone,
        email: invoice.org.email,
        website: invoice.org.website,
        licenseNumber: invoice.org.licenseNumber,
        ein: invoice.org.ein,
        invoicePaymentInstructions: invoice.org.invoicePaymentInstructions,
        logo,
      },
      customer: {
        name: invoice.customer.name,
        phoneE164: invoice.customer.phoneE164,
        email: invoice.customer.email,
        addressLine: invoice.customer.addressLine,
      },
      jobLabel,
      lineItems: invoice.lineItems,
      subtotal: invoice.subtotal,
      taxRate: invoice.taxRate,
      taxAmount: invoice.taxAmount,
      total: invoice.total,
      amountPaid: invoice.amountPaid,
      balanceDue: invoice.balanceDue,
      notes: invoice.notes,
    });

    const fileName = `${formatInvoiceNumber(invoice.invoiceNumber)}.pdf`;

    await trackPortalEvent("Invoice Printed", {
      orgId: invoice.orgId,
      invoiceId: invoice.id,
      actorId: actor.id,
    });

    return new NextResponse(new Uint8Array(pdfBuffer), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${fileName}"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    await capturePortalError(error, {
      route: "GET /api/invoices/[invoiceId]/pdf",
      invoiceId: params.invoiceId,
    });
    if (error instanceof AppApiError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    }
    return NextResponse.json({ ok: false, error: "Failed to generate invoice PDF." }, { status: 500 });
  }
}
