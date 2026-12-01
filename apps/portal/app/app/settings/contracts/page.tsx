import Link from "next/link";
import ContractTemplateLibrary from "@/components/invoices/contract-template-library";
import {
  getParam,
  resolveAppScope,
  requireAppOrgActor,
  withOrgQuery,
} from "../../_lib/portal-scope";
export const dynamic = "force-dynamic";
export default async function ContractsPage(props: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await props.searchParams;
  const scope = await resolveAppScope({
    nextPath: "/app/settings/contracts",
    requestedOrgId: getParam(params?.orgId),
  });
  const actor = await requireAppOrgActor(
    "/app/settings/contracts",
    scope.orgId,
  );
  const canManage =
    actor.internalUser ||
    actor.calendarAccessRole === "OWNER" ||
    actor.calendarAccessRole === "ADMIN";
  return (
    <>
      <section className="field-work-hero contract-page-header">
        <Link
          className="fieldboard-link"
          href={withOrgQuery("/app/settings", scope.orgId, scope.internalUser)}
        >
          ← Settings
        </Link>
        <p className="fieldboard-kicker">BILLING &amp; AGREEMENTS</p>
        <h1>Contract library</h1>
        <p className="muted">
          Save your scope of work, payment terms, or existing PDF to attach to
          an invoice.
        </p>
      </section>
      <section className="card">
        <ContractTemplateLibrary orgId={scope.orgId} canManage={canManage} />
      </section>
    </>
  );
}
