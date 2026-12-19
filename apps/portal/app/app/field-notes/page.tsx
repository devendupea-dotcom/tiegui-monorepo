import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { normalizeEnvValue } from "@/lib/env";
import { customerLeadScope } from "@/lib/customer-directory";
import {
  practicePhone,
  practiceSource,
  practiceWorkspace,
} from "@/lib/contractor-practice";
import {
  isWorkerScopedPageViewer,
  requireAppPageViewer,
} from "../_lib/portal-viewer";
import { getParam, resolveAppScope } from "../_lib/portal-scope";
import FieldNotesScanner from "./field-notes-scanner";

export const dynamic = "force-dynamic";

export default async function FieldNotesPage(props: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const searchParams = await props.searchParams;
  const requestedOrgId = getParam(searchParams?.orgId);
  const scope = await resolveAppScope({
    nextPath: "/app/field-notes",
    requestedOrgId,
  });

  const leadId = getParam(searchParams?.leadId);
  const viewer = await requireAppPageViewer({
    nextPath: "/app/field-notes",
    orgId: scope.orgId,
  });
  const lead = leadId
    ? await prisma.lead.findFirst({
        where: {
          id: leadId,
          ...customerLeadScope({
            orgId: scope.orgId,
            workerId: isWorkerScopedPageViewer(viewer) ? viewer.id : null,
          }),
        },
        select: {
          id: true,
          phoneE164: true,
          sourceDetail: true,
          customer: {
            select: {
              orgId: true,
              id: true,
              name: true,
              email: true,
              phoneE164: true,
              addressLine: true,
            },
          },
        },
      })
    : null;
  if (
    leadId &&
    (!lead?.customer ||
      lead.customer.orgId !== scope.orgId ||
      lead.phoneE164 !== lead.customer.phoneE164)
  )
    notFound();
  const practice =
    scope.internalUser &&
    lead?.sourceDetail === practiceSource &&
    lead.phoneE164 === practicePhone &&
    Boolean(
      await prisma.organization.findFirst({
        where: { id: scope.orgId, ...practiceWorkspace },
        select: { id: true },
      }),
    );
  return (
    <FieldNotesScanner
      key={scope.orgId + ":" + leadId}
      orgId={scope.orgId}
      orgName={scope.orgName}
      internalUser={scope.internalUser}
      mobile={getParam(searchParams?.mobile) === "1"}
      linked={lead?.customer ? { leadId, ...lead.customer } : null}
      practice={practice}
      cloud={Boolean(normalizeEnvValue(process.env.OPENAI_API_KEY))}
    />
  );
}
