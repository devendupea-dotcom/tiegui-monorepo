import Link from "next/link";
import { notFound } from "next/navigation";
import PendingSubmitButton from "@/components/forms/pending-submit-button";
import { canManageAnyOrgJobs } from "@/lib/app-api-permissions";
import { getRequestLocale, getRequestTranslator } from "@/lib/i18n";
import { leadRecoveryWindowMs, recoverableLeadWhere } from "@/lib/lead-recovery";
import { prisma } from "@/lib/prisma";
import { getParam, requireAppOrgActor, resolveAppScope } from "../../_lib/portal-scope";
import { restoreLeadAction } from "../lead-recovery-actions";

const path = "/app/jobs/deleted";
const pageSize = 50;

export default async function DeletedLeadsPage(props: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await props.searchParams;
  const scope = await resolveAppScope({ nextPath: path, requestedOrgId: getParam(params.orgId) });
  const actor = await requireAppOrgActor(path, scope.orgId);
  if (!canManageAnyOrgJobs(actor)) notFound();

  const pageParam = getParam(params.page);
  const requestedPage = /^[1-9]\d{0,6}$/.test(pageParam) ? Number(pageParam) : 1;
  const where = recoverableLeadWhere(actor.orgId, new Date());
  const [t, locale, count] = await Promise.all([
    getRequestTranslator(),
    getRequestLocale(),
    prisma.lead.count({ where }),
  ]);
  const pageCount = Math.max(1, Math.ceil(count / pageSize));
  const page = Math.min(requestedPage, pageCount);
  const leads = await prisma.lead.findMany({
    where,
    select: { id: true, contactName: true, businessName: true, phoneE164: true, deletedAt: true },
    orderBy: [{ deletedAt: "desc" }, { id: "asc" }],
    skip: (page - 1) * pageSize,
    take: pageSize,
  });

  const formatDeadline = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  });
  const orgQuery = new URLSearchParams({ orgId: actor.orgId });
  const pageHref = (value: number) => `${path}?${orgQuery}&page=${value}`;
  const result = getParam(params.result);

  return (
    <section className="card">
      <Link className="table-link" href={`/app/jobs?${orgQuery}`}>{t("leadRecovery.back")}</Link>
      <h1>{t("leadRecovery.title")}</h1>
      <p>{t("leadRecovery.description")}</p>
      {result === "restored" ? <p role="status">{t("leadRecovery.restored")}</p> : null}
      {result === "unavailable" ? <p role="alert">{t("leadRecovery.unavailable")}</p> : null}
      {leads.length ? (
        <ul className="dashboard-list">
          {leads.map(({ id, contactName, businessName, phoneE164, deletedAt }) => {
            if (!deletedAt) return null;
            const name = contactName || businessName || phoneE164 || "Lead";
            const deadline = new Date(deletedAt.getTime() + leadRecoveryWindowMs);
            return (
              <li key={id} className="dashboard-list-row">
                <div>
                  <strong>{name}</strong>
                  {phoneE164 && name !== phoneE164 ? <div className="muted">{phoneE164}</div> : null}
                  <div className="muted">{t("leadRecovery.deadline", { time: formatDeadline.format(deadline) })}</div>
                </div>
                <form action={restoreLeadAction.bind(null, actor.orgId, id, deletedAt.toISOString())}>
                  <PendingSubmitButton className="btn secondary" aria-label={t("leadRecovery.restoreNamed", { lead: name })}>
                    {t("leadRecovery.restore")}
                  </PendingSubmitButton>
                </form>
              </li>
            );
          })}
        </ul>
      ) : <p className="muted">{t("leadRecovery.empty")}</p>}
      {pageCount > 1 ? (
        <nav className="quick-links" aria-label={t("leadRecovery.pages")}>
          {page > 1 ? <Link className="btn secondary" href={pageHref(page - 1)}>{t("leadRecovery.previous")}</Link> : null}
          {page < pageCount ? <Link className="btn secondary" href={pageHref(page + 1)}>{t("leadRecovery.next")}</Link> : null}
        </nav>
      ) : null}
    </section>
  );
}
