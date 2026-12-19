import { isEndeavorTeamConversationEnabled, unseenTeamMessages } from "@/lib/buyer-team-conversation";
import { getRequestLocale } from "@/lib/i18n";
import { buildWorkspaceHref } from "@/lib/workspace-tools";
import { endeavorSampleProjects, endeavorDemoProjectName } from "@/lib/endeavor-demo";
import { notFound, redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import { normalizeEnvValue } from "@/lib/env";
import { prisma } from "@/lib/prisma";
import { formatBuyerProjectStageLabel } from "@/lib/buyer-projects";
import { formatContractProjectStatusLabel, formatPaymentMilestoneStatusLabel } from "@/lib/contract-projects";
import { getParam, requireAppOrgActor, resolveAppScope, withOrgQuery } from "../../_lib/portal-scope";
import { dealerProjectsNeedingAttention, unreadBuyerUpdate } from "../dealer-queues";
import styles from "./workboard.module.css";

export const dynamic = "force-dynamic";
const path = "/app/builder/workboard";
const stages = ["COMPARE_HOMES", "FINANCING_BUDGET", "LAND_FEASIBILITY", "ORDER_DELIVERY", "SETUP_FINISH", "MOVE_IN"] as const;
const views = ["all", "attention", "buyer_review", "team_unseen", "completed", "any", "demo"] as const;
const pageSize = 18;

async function requireManager(orgId: string) {
  const actor = await requireAppOrgActor(path, orgId);
  if (orgId !== normalizeEnvValue(process.env.ENDEAVOR_ORG_ID) ||
      (!actor.internalUser && actor.calendarAccessRole !== "OWNER" && actor.calendarAccessRole !== "ADMIN")) notFound();
  return actor;
}

async function saveInternalStep(form: FormData) {
  "use server";
  const orgId=String(form.get("orgId") ?? "");
  const actor=await requireManager(orgId);
  const id=String(form.get("id") ?? "");
  const stamp=String(form.get("updatedAt") ?? "");
  const updatedAt=new Date(stamp);
  const raw=form.get("internalNextStep");
  const next=typeof raw==="string"?raw.trim():null;
  const params=new URLSearchParams();
  if (form.get("mobile") === "1") params.set("mobile", "1");
  const view=String(form.get("view")??"all");
  if (views.some(x=>x===view)) params.set("view",view);
  const stage=String(form.get("stage")??"");
  if (stages.some(x=>x===stage)) params.set("stage",stage);
  const search=String(form.get("q")??"").trim().slice(0,100);
  if (search) params.set("q",search);
  const page=String(form.get("page")??"");
  if (/^[1-9]\d{0,4}$/.test(page)) params.set("page",page);
  const back=(key:string)=>withOrgQuery(`${path}?${params.toString()}&${key}`,orgId,actor.internalUser || actor.accessibleOrgs.length > 1);
  if (!id || id.length>100 || !Number.isFinite(updatedAt.getTime()) || next===null || next.length>600) redirect(back("error=invalid-step"));
  const result=await prisma.buyerProject.updateMany({
    where:{id,orgId,updatedAt,journeyCompletedAt:null},
    data:{internalNextStep:next||null},
  });
  if (result.count!==1) redirect(back("error=project-changed"));
  revalidatePath(path);
  redirect(back("saved=internal-step"));
}

function displayDate(value: Date, locale: string) {
  return new Intl.DateTimeFormat(locale,{month:"short",day:"numeric",year:"numeric",timeZone:"America/Los_Angeles"}).format(value);
}

export default async function DealerWorkboard({searchParams}: {searchParams?:Promise<Record<string,string|string[]|undefined>>}) {
  const params=await searchParams;
  const scope=await resolveAppScope({nextPath:path,requestedOrgId:getParam(params?.orgId)});
  const actor = await requireManager(scope.orgId);
  const scopeLinks = actor.internalUser || actor.accessibleOrgs.length > 1;
  const mobile = getParam(params?.mobile) === "1";
  const link = (url: string) => buildWorkspaceHref(url, { orgId: scopeLinks ? scope.orgId : null, mobile });
  const showTeam = isEndeavorTeamConversationEnabled(scope.orgId);
  const locale = await getRequestLocale();
  const tr = (en: string, es: string) => locale === "es" ? es : en;

  const viewValue=getParam(params?.view);
  const view=views.find(x=>x===viewValue && (showTeam || x!=="team_unseen"))??"all";
  const stage=stages.find(x=>x===getParam(params?.stage));
  const q=getParam(params?.q).slice(0,100);
  const now=new Date();
  const needsAttention = dealerProjectsNeedingAttention(scope.orgId, now);
  const buyerReview = { orgId: scope.orgId, journeyUpdates: { some: unreadBuyerUpdate } } as const;
  const teamReview = { orgId: scope.orgId, teamMessages: { some: unseenTeamMessages(actor.id) } } as const;
  const where:Prisma.BuyerProjectWhereInput={
    orgId:scope.orgId,
    ...(view==="buyer_review"?{journeyUpdates: buyerReview.journeyUpdates}:view==="team_unseen"?{teamMessages:teamReview.teamMessages}:view==="completed"?{journeyCompletedAt:{not:null}}:view==="demo"?{}:view==="any"?{}:{journeyCompletedAt:null}),
    ...(view==="demo"?{AND:[endeavorSampleProjects(scope.orgId)]}:view==="attention"?{AND:[needsAttention]}:{}),
    ...(stage?{currentStage:stage}:{}),
    ...(q?{OR:[{buyerName:{contains:q,mode:"insensitive"}},{projectName:{contains:q,mode:"insensitive"}},{buildZip:{startsWith:q}},{selectedHomeTitle:{contains:q,mode:"insensitive"}},{buildCity:{contains:q,mode:"insensitive"}},{email:{contains:q,mode:"insensitive"}}]}:{})
  };
  const [total, attention, awaitingReview, complete, teamPending]=await Promise.all([
    prisma.buyerProject.count({where}),
    prisma.buyerProject.count({where:needsAttention}),
    prisma.buyerProject.count({where:buyerReview}),
    prisma.buyerProject.count({where:{orgId:scope.orgId,journeyCompletedAt:{not:null}}}),
    showTeam ? prisma.buyerProject.count({where:teamReview}) : Promise.resolve(0),
  ]);
  const maxPage=Math.max(1,Math.ceil(total/pageSize));
  const requestedPage=Number(getParam(params?.page)||1);
  const page=Number.isSafeInteger(requestedPage)?Math.min(maxPage,Math.max(1,requestedPage)):1;
  const rows=await prisma.buyerProject.findMany({
    where,orderBy:[{updatedAt:"desc"},{id:"asc"}],skip:(page-1)*pageSize,take:pageSize,
    select:{
      id:true,updatedAt:true,buyerName:true,projectName:true,sourcePath:true,currentStage:true,selectedHomeTitle:true,
      buildCity:true,buildZip:true,internalNextStep:true,financingStatus:true,landStatus:true,
      journeyCompletedAt:true,
      contractProject:{select:{orgId:true,contractStatus:true,paymentStatus:true}},
      lead:{select:{id:true,orgId:true,status:true,nextFollowUpAt:true,assignedTo:{select:{
        name:true,role:true,organizationMemberships:{where:{organizationId:scope.orgId,status:"ACTIVE"},select:{id:true},take:1},
      }}}},
    },
  });
  function href(nextView:string,nextPage=1) {
    const search=new URLSearchParams({view:nextView});
    if (stage) search.set("stage",stage);
    if(q) search.set("q",q);
    if(nextPage>1) search.set("page",String(nextPage));
    return link(`${path}?${search.toString()}`);
  }

  return (
    <div className={styles.board}>
      <header className={styles.hero} data-workspace-no-fade>
        <a href={link("/app/builder")}>{scope.internalUser ? "← Back Room" : tr("← Projects", "← Proyectos")}</a>
        <h1>{scope.internalUser ? "Dealer Workboard" : tr("Home projects", "Proyectos de vivienda")}</h1>
        <p>{tr("Track each buyer from home selection to move-in and leave the team a clear next step.", "Sigue cada proyecto desde la selección de la vivienda hasta la mudanza y define el próximo paso.")}</p>
      </header>
      <section className="card" data-workspace-no-fade>
        <div className={styles.tools}>
          <nav className={styles.views} aria-label={tr("Project views", "Vistas de proyectos")}>
            <a className={`btn ${view==="all"?"primary":"secondary"}`} aria-current={view==="all"?"page":undefined} href={href("all")}>{tr("Active", "Activos")}</a>
            <a className={`btn ${view==="attention"?"primary":"secondary"}`} aria-current={view==="attention"?"page":undefined} href={href("attention")}>{tr("Needs attention", "Requieren atención")} · {attention}</a>
            <a className={`btn ${view==="buyer_review"?"primary":"secondary"}`} aria-current={view==="buyer_review"?"page":undefined} href={href("buyer_review")}>{tr("Buyer updates", "Novedades de compradores")} · {awaitingReview}</a>
            {showTeam && <a className={`btn ${view==="team_unseen"?"primary":"secondary"}`} aria-current={view==="team_unseen"?"page":undefined} href={href("team_unseen")}>{tr("Unseen team messages", "Mensajes del equipo sin ver")} · {teamPending}</a>}
            <a className={`btn ${view==="completed"?"primary":"secondary"}`} aria-current={view==="completed"?"page":undefined} href={href("completed")}>{tr("Completed", "Completados")} · {complete}</a>
            <a className={`btn ${view==="any"?"primary":"secondary"}`} aria-current={view==="any"?"page":undefined} href={href("any")}>{tr("All projects", "Todos los proyectos")}</a>
            <a className={`btn ${view==="demo"?"primary":"secondary"}`} aria-current={view==="demo"?"page":undefined} href={href("demo")}>{tr("Demo projects", "Proyectos de ejemplo")}</a>
          </nav>
          {view==="demo" && <p className="muted">{tr("Only sample projects are shown. Changes to these projects are saved.", "Solo se muestran ejemplos. Los cambios se guardan.")}</p>}
          <form action={path} method="get" className={styles.filters}>
            {scopeLinks?<input type="hidden" name="orgId" value={scope.orgId}/>:null}
            {mobile && <input type="hidden" name="mobile" value="1"/>}
            <input type="hidden" name="view" value={view}/>
            <label>{tr("Find buyer, email, model, city or ZIP", "Buscar por comprador, correo, modelo, ciudad o código postal")}<input name="q" type="search" defaultValue={q} maxLength={100}/></label>
            <label>{tr("Stage", "Etapa")}<select name="stage" defaultValue={stage??""}><option value="">{tr("All stages", "Todas las etapas")}</option>{stages.map(value=><option key={value} value={value}>{formatBuyerProjectStageLabel(value, locale)}</option>)}</select></label>
            <button type="submit" className="btn secondary">{tr("Apply filters", "Aplicar filtros")}</button>
            {q || stage ? <a className="btn secondary" href={link(`${path}?view=${view}`)}>{tr("Clear filters", "Borrar filtros")}</a> : null}
          </form>
        </div>
        <p className="muted">{total} {total===1?tr("project", "proyecto"):tr("projects", "proyectos")} · {tr("Most recently updated first.", "Más recientes primero.")}</p>
        {params?.saved==="internal-step"?<p role="status">{tr("Internal next step saved.", "Se guardó el próximo paso.")}</p>:null}
        {params?.error==="project-changed"?<p role="alert">{tr("This project changed. Review the latest details, then save again.", "Este proyecto cambió. Revisa los datos actuales y vuelve a guardar.")}</p>:null}
        {params?.error==="invalid-step"?<p role="alert">{tr("That update couldn't be saved. Keep the next step under 600 characters.", "No se pudo guardar. Escribe un próximo paso de hasta 600 caracteres.")}</p>:null}
      </section>
      {rows.length===0?<section className="card">{q || stage ? tr("No projects match these filters.", "No hay proyectos que coincidan con estos filtros.") : view === "buyer_review" ? tr("No buyer updates waiting for review.", "No hay novedades pendientes de revisión.") : view === "team_unseen" ? tr("No unseen team messages.", "No hay mensajes del equipo sin ver.") : view === "attention" ? tr("No projects need attention.", "Ningún proyecto requiere atención.") : tr("No projects in this view yet.", "Aún no hay proyectos en esta vista.")}</section>:null}
      <div className={styles.cards}>
        {rows.map(row=>{
          const lead=row.lead?.orgId===scope.orgId?row.lead:null;
          const contactable=lead&&!["DNC","NOT_INTERESTED"].includes(lead.status);
          const assignee=lead?.assignedTo;
          const validOwner=assignee&&(assignee.role==="INTERNAL"||assignee.organizationMemberships.length>0);
          const contract=row.contractProject?.orgId===scope.orgId?row.contractProject:null;
          const overdue=contactable&&lead.nextFollowUpAt&&lead.nextFollowUpAt<now;
          return (
            <article className={`card ${styles.record}`} key={row.id} data-workspace-no-fade>
              <header><h2>{endeavorDemoProjectName(scope.orgId, row)}</h2><p className="muted">{row.buyerName} · {formatBuyerProjectStageLabel(row.currentStage, locale)}</p></header>
              <div><strong>{tr("Internal next step", "Próximo paso del equipo")}</strong><p className={styles.step}>{row.internalNextStep||tr("No next step recorded.", "Sin próximo paso.")}</p></div>
              <div className={styles.filters}>
                <a className="btn secondary" href={link(`/app/builder/projects/${encodeURIComponent(row.id)}${view === "demo" ? "?from=demo" : view === "buyer_review" ? "?updates=review#buyer-updates" : view === "team_unseen" ? "?teamView=unseen#team-conversation" : ""}`)}>{view === "buyer_review" ? tr("Review buyer update", "Revisar novedad") : view === "team_unseen" ? tr("Open team conversation", "Abrir conversación del equipo") : tr("Open project", "Abrir proyecto")}</a>
                {lead?<a className="btn secondary" href={link(`/app/jobs/${encodeURIComponent(lead.id)}`)}>{tr("Open lead", "Abrir consulta")}</a>:null}
              </div>
              <details className={styles.projectDetails}>
                <summary>{tr("Project details", "Detalles del proyecto")}</summary>
                <dl className={styles.facts}>
                    <div><dt>{tr("Home", "Vivienda")}</dt><dd>{row.selectedHomeTitle||tr("Not selected", "Sin seleccionar")}</dd></div>
                    <div><dt>{tr("Location", "Ubicación")}</dt><dd>{[row.buildCity,row.buildZip].filter(Boolean).join(" ")||tr("Not recorded", "Sin datos")}</dd></div>
                    <div><dt>{tr("Lead owner", "Responsable de la consulta")}</dt><dd>{validOwner ? assignee.name || tr("Assigned team member", "Miembro del equipo asignado") : lead ? tr("Unassigned", "Sin asignar") : tr("No linked lead", "Sin consulta vinculada")}</dd></div>
                    <div><dt>{tr("Follow-up", "Seguimiento")}</dt><dd>{contactable&&lead.nextFollowUpAt?`${overdue?tr("Overdue · ", "Vencido · "):""}${displayDate(lead.nextFollowUpAt, locale)}`:lead&& !contactable?tr("Lead closed", "Consulta cerrada"):tr("Not scheduled", "Sin programar")}</dd></div>
                    <div><dt>{tr("Land status", "Estado del terreno")}</dt><dd>{row.landStatus||tr("Not recorded", "Sin datos")}</dd></div>
                    <div><dt>{tr("Financing status", "Estado de la financiación")}</dt><dd>{row.financingStatus||tr("Not recorded", "Sin datos")}</dd></div>
                    <div><dt>{tr("Contract", "Contrato")}</dt><dd>{contract?formatContractProjectStatusLabel(contract.contractStatus, locale):tr("No contract yet", "Aún no hay contrato")}</dd></div>
                    {contract?<div><dt>{tr("Payment status", "Estado del pago")}</dt><dd>{formatPaymentMilestoneStatusLabel(contract.paymentStatus, locale)}</dd></div>:null}
                    <div><dt>{tr("Updated", "Actualizado")}</dt><dd>{displayDate(row.updatedAt, locale)}</dd></div>
                </dl>
              </details>
              {!row.journeyCompletedAt? <details className={styles.edit}>
                <summary>{tr("Edit internal next step", "Editar el próximo paso")}</summary>
                <form action={saveInternalStep} className={styles.edit}>
                  <input type="hidden" name="orgId" value={scope.orgId}/>
                  <input type="hidden" name="id" value={row.id}/>
                  <input type="hidden" name="updatedAt" value={row.updatedAt.toISOString()}/>
                  {mobile && <input type="hidden" name="mobile" value="1"/>}
            <input type="hidden" name="view" value={view}/><input type="hidden" name="stage" value={stage??""}/><input type="hidden" name="q" value={q}/><input type="hidden" name="page" value={page}/>
                  <label>{tr("Next step for the team", "Próximo paso del equipo")}<textarea name="internalNextStep" defaultValue={row.internalNextStep??""} rows={3} maxLength={600}/></label>
                  <p className="muted">{tr("Team only. Saving doesn't notify the buyer or change the buyer's journey.", "Solo para el equipo. Guardar no avisa al comprador ni cambia la etapa del proyecto.")}</p>
                  <button className="btn primary" type="submit">{tr("Save next step", "Guardar próximo paso")}</button>
                </form>
              </details>:null}
            </article>
          );
        })}
      </div>
      {maxPage>1?<nav className={styles.filters} aria-label={tr("Project pages", "Páginas de proyectos")}>
        {page>1?<a className="btn secondary" href={href(view,page-1)}>{tr("Previous", "Anterior")}</a>:null}<span>{tr("Page", "Página")} {page} {tr("of", "de")} {maxPage}</span>{page<maxPage?<a className="btn secondary" href={href(view,page+1)}>{tr("Next", "Siguiente")}</a>:null}
      </nav>:null}
    </div>
  );
}
