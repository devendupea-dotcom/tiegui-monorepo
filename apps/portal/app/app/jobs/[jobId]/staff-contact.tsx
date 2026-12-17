import { buildWorkspaceHref } from "@/lib/workspace-tools";
import { notFound } from "next/navigation";
import Link from "next/link";
import PendingSubmitButton from "@/components/forms/pending-submit-button";
import { endeavorDemoLeadName } from "@/lib/endeavor-demo";
import { getRequestLocale, getRequestTranslator } from "@/lib/i18n";
import { prisma } from "@/lib/prisma";
import { contactMethod, currentStaffStep, contactMethods, contactTime, handoffMembers, latestStaffContact } from "@/lib/staff-contact";
import { saveStaffContact } from "./contact-action";

type Props = { orgId: string; leadId: string; viewerId: string; saved: string; error: string; page: string; mobile: boolean; backHref: string };

export default async function StaffContact({ orgId, leadId, viewerId, saved, error, page, mobile, backHref }: Props) {
  const [t, locale, lead, members] = await Promise.all([
    getRequestTranslator(), getRequestLocale(),
    prisma.lead.findFirst({
      where: { orgId, id: leadId, deletedAt: null },
      select: {
        id: true, contactName: true, businessName: true, phoneE164: true, sourceDetail: true,
        assignedToUserId: true, updatedAt: true,
        customer: { select: { orgId: true, email: true } },
        buyerProject: { select: { id: true, orgId: true, email: true, updatedAt: true, internalNextStep: true, journeyCompletedAt: true } },
        leadNotes: latestStaffContact(orgId),
      },
    }),
    prisma.organizationMembership.findMany({
      where: handoffMembers(orgId),
      select: { user: { select: { id: true, name: true, email: true } } },
      orderBy: [{ user: { name: "asc" } }, { userId: "asc" }],
    }),
  ]);
  if (!lead || lead.buyerProject && lead.buyerProject.orgId !== orgId) notFound();
  const project = lead.buyerProject;
  const email = project?.email || (lead.customer?.orgId === orgId ? lead.customer.email : null);
  const latest = lead.leadNotes[0];
  const step = currentStaffStep(project, latest);
  const owner = members.find(({ user }) => user.id === lead.assignedToUserId)?.user;
  const ownerName = owner?.name || owner?.email || t("endeavor.contact.unassigned");
  const where = { orgId, leadId };
  const pageSize = 15;
  const count = await prisma.leadNote.count({ where });
  const pages = Math.max(1, Math.ceil(count / pageSize));
  const current = Math.min(pages, Math.max(1, Number.parseInt(page, 10) || 1));
  const notes = await prisma.leadNote.findMany({
    where, orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    skip: (current - 1) * pageSize, take: pageSize, select: latestStaffContact(orgId).select,
  });
  const path = `/app/jobs/${encodeURIComponent(leadId)}`;
  const href = (target: string) => buildWorkspaceHref(target, { orgId, mobile });
  const origin = encodeURIComponent(backHref);
  const staffName = (user: { name: string | null; email: string } | null) => user?.name || user?.email || t("endeavor.contact.team");
  const methodLabel = (value: string | null) => {
    const method = contactMethod(value);
    return method ? t(`endeavor.contact.${method}`) : t("endeavor.contact.note");
  };

  return (
    <div className="job-detail-shell endeavor-contact">
      <header className="card">
        <Link href={backHref}>{t("endeavor.contact.back")}</Link>
        <h1>{endeavorDemoLeadName(orgId, lead)}</h1>
        <p>{[lead.phoneE164, email].filter(Boolean).join(" · ")}</p>
        <dl className="endeavor-contact-summary">
          <div><dt>{t("endeavor.contact.latest")}</dt><dd>{latest ? <>
            <strong>{methodLabel(latest.contactMethod)} · {staffName(latest.createdBy)}</strong>
            <small>{contactTime(latest.createdAt, locale)}</small>{latest.body}
          </> : t("endeavor.contact.none")}</dd></div>
          <div><dt>{t("endeavor.inquiry.nextStep")}</dt><dd>{step ? <>
            <strong>{ownerName}</strong>{step}
          </> : t("endeavor.contact.noStep")}</dd></div>
        </dl>
      </header>

      {members.some(({ user }) => user.id === viewerId) && <section className="card">
        <h2>{t("endeavor.contact.log")}</h2>
        {saved === "contact" && <p role="status">{t("endeavor.contact.saved")}</p>}
        {error === "contact-fields" && <p role="alert">{t("endeavor.contact.invalid")}</p>}
        {error === "contact-changed" && <p role="alert">{t("endeavor.contact.stale")}</p>}
        <form className="endeavor-contact-form" action={saveStaffContact.bind(null, orgId, leadId, mobile, backHref)}>
          <input type="hidden" name="leadVersion" value={lead.updatedAt.toISOString()} />
          <input type="hidden" name="projectVersion" value={project?.updatedAt.toISOString() ?? ""} />
          <label>{t("endeavor.contact.method")}<select name="method" defaultValue="phone">
            {contactMethods.map(key => <option key={key} value={key}>{methodLabel(key)}</option>)}
          </select></label>
          <label>{t("endeavor.contact.outcome")}<textarea name="outcome" required rows={2} maxLength={1000} /></label>
          <label>{t("endeavor.contact.owner")}<select name="owner" defaultValue="">
            <option value="">{t("endeavor.contact.keep")}</option>
            {step && <option value="no-follow-up">{t("endeavor.contact.noOwner")}</option>}
            {members.map(({ user }) => <option key={user.id} value={user.id}>{staffName(user)}</option>)}
          </select></label>
          <label>{t("endeavor.contact.instruction")}<textarea name="instruction" rows={2} maxLength={600} placeholder={t("endeavor.contact.whenAssigning")} /></label>
          <PendingSubmitButton>{t("endeavor.contact.save")}</PendingSubmitButton>
        </form>
      </section>}

      <section className="card" id="history">
        <h2>{t("endeavor.contact.history")}</h2>
        {notes.length ? <ul className="notes-list">{notes.map(note => <li key={note.id} className="notes-item">
          <strong>{methodLabel(note.contactMethod)} · {staffName(note.createdBy)}</strong>
          <small>{contactTime(note.createdAt, locale)}</small><p>{note.body}</p>
          {note.nextInstruction && <p>{t("endeavor.inquiry.nextStep")} · {note.nextOwnerName || t("endeavor.contact.unassigned")} · {note.nextInstruction}</p>}
        </li>)}</ul> : <p>{t("endeavor.contact.empty")}</p>}
        <div className="quick-links">
          {current > 1 && <Link href={href(`${path}?historyPage=${current - 1}&fromLeads=${origin}#history`)}>{t("endeavor.contact.newer")}</Link>}
          {current < pages && <Link href={href(`${path}?historyPage=${current + 1}&fromLeads=${origin}#history`)}>{t("endeavor.contact.older")}</Link>}
          {project && <Link href={href(`/app/builder/projects/${encodeURIComponent(project.id)}`)}>{t("endeavor.inquiry.homeProject")}</Link>}
          <Link href={href(`${path}?tab=overview&fromLeads=${origin}`)}>{t("endeavor.contact.fullRecord")}</Link>
        </div>
      </section>
    </div>
  );
}
