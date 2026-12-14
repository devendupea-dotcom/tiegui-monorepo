import { endeavorDemoProjectName } from "@/lib/endeavor-demo";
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
const views = ["all", "attention", "buyer_review", "completed", "any"] as const;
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

function displayDate(value: Date) {
  return new Intl.DateTimeFormat("en-US",{month:"short",day:"numeric",year:"numeric",timeZone:"America/Los_Angeles"}).format(value);
}

export default async function DealerWorkboard({searchParams}: {searchParams?:Promise<Record<string,string|string[]|undefined>>}) {
  const params=await searchParams;
  const scope=await resolveAppScope({nextPath:path,requestedOrgId:getParam(params?.orgId)});
  const actor = await requireManager(scope.orgId);
  const scopeLinks = actor.internalUser || actor.accessibleOrgs.length > 1;
  const viewValue=getParam(params?.view);
  const view=views.find(x=>x===viewValue)??"all";
  const stage=stages.find(x=>x===getParam(params?.stage));
  const q=getParam(params?.q).slice(0,100);
  const now=new Date();
  const needsAttention = dealerProjectsNeedingAttention(scope.orgId, now);
  const buyerReview = { orgId: scope.orgId, journeyUpdates: { some: unreadBuyerUpdate } } as const;
  const where:Prisma.BuyerProjectWhereInput={
    orgId:scope.orgId,
    ...(view==="buyer_review"?{journeyUpdates: buyerReview.journeyUpdates}:view==="completed"?{journeyCompletedAt:{not:null}}:view==="any"?{}:{journeyCompletedAt:null}),
    ...(view==="attention"?{AND:[needsAttention]}:{}),
    ...(stage?{currentStage:stage}:{}),
    ...(q?{OR:[{buyerName:{contains:q,mode:"insensitive"}},{projectName:{contains:q,mode:"insensitive"}},{buildZip:{startsWith:q}},{selectedHomeTitle:{contains:q,mode:"insensitive"}},{buildCity:{contains:q,mode:"insensitive"}},{email:{contains:q,mode:"insensitive"}}]}:{})
  };
  const [total, attention, awaitingReview, complete]=await Promise.all([
    prisma.buyerProject.count({where}),
    prisma.buyerProject.count({where:needsAttention}),
    prisma.buyerProject.count({where:buyerReview}),
    prisma.buyerProject.count({where:{orgId:scope.orgId,journeyCompletedAt:{not:null}}}),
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
    return withOrgQuery(`${path}?${search.toString()}`,scope.orgId,scopeLinks);
  }

  return (
    <div className={styles.board}>
      <header className={styles.hero} data-workspace-no-fade>
        <a href={withOrgQuery("/app/builder",scope.orgId,scopeLinks)}>← Back Room</a>
        <h1>Dealer Workboard</h1>
        <p>Track each buyer from home selection to move-in and leave the team a clear next step.</p>
      </header>
      <section className="card" data-workspace-no-fade>
        <div className={styles.tools}>
          <nav className={styles.views} aria-label="Project views">
            <a className={`btn ${view==="all"?"primary":"secondary"}`} aria-current={view==="all"?"page":undefined} href={href("all")}>Active</a>
            <a className={`btn ${view==="attention"?"primary":"secondary"}`} aria-current={view==="attention"?"page":undefined} href={href("attention")}>Needs attention · {attention}</a>
            <a className={`btn ${view==="buyer_review"?"primary":"secondary"}`} aria-current={view==="buyer_review"?"page":undefined} href={href("buyer_review")}>Buyer updates · {awaitingReview}</a>
            <a className={`btn ${view==="completed"?"primary":"secondary"}`} aria-current={view==="completed"?"page":undefined} href={href("completed")}>Completed · {complete}</a>
            <a className={`btn ${view==="any"?"primary":"secondary"}`} aria-current={view==="any"?"page":undefined} href={href("any")}>All projects</a>
          </nav>
          <form action={path} method="get" className={styles.filters}>
            {scopeLinks?<input type="hidden" name="orgId" value={scope.orgId}/>:null}
            <input type="hidden" name="view" value={view}/>
            <label>Find buyer, email, model, city or ZIP<input name="q" type="search" defaultValue={q} maxLength={100}/></label>
            <label>Stage<select name="stage" defaultValue={stage??""}><option value="">All stages</option>{stages.map(value=><option key={value} value={value}>{formatBuyerProjectStageLabel(value)}</option>)}</select></label>
            <button type="submit" className="btn secondary">Apply filters</button>
            {q || stage ? <a className="btn secondary" href={withOrgQuery(`${path}?view=${view}`,scope.orgId,scopeLinks)}>Clear filters</a> : null}
          </form>
        </div>
        <p className="muted">{total} {total===1?"project":"projects"} · Most recently updated first.</p>
        {params?.saved==="internal-step"?<p role="status">Internal next step saved.</p>:null}
        {params?.error==="project-changed"?<p role="alert">This project changed. Review the latest details, then save again.</p>:null}
        {params?.error==="invalid-step"?<p role="alert">That update couldn't be saved. Keep the next step under 600 characters.</p>:null}
      </section>
      {rows.length===0?<section className="card">{q || stage ? "No projects match these filters." : view === "buyer_review" ? "No buyer updates waiting for review." : view === "attention" ? "No projects need attention." : "No projects in this view yet."}</section>:null}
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
              <header><h2>{endeavorDemoProjectName(scope.orgId, row)}</h2><p className="muted">{row.buyerName} · {formatBuyerProjectStageLabel(row.currentStage)}</p></header>
              <div><strong>Internal next step</strong><p className={styles.step}>{row.internalNextStep||"No next step recorded."}</p></div>
              <div className={styles.filters}>
                <a className="btn secondary" href={withOrgQuery(`/app/builder/projects/${encodeURIComponent(row.id)}${view === "buyer_review" ? "?updates=review#buyer-updates" : ""}`,scope.orgId,scopeLinks)}>{view === "buyer_review" ? "Review buyer update" : "Open project"}</a>
                {lead?<a className="btn secondary" href={withOrgQuery(`/app/jobs/${encodeURIComponent(lead.id)}`,scope.orgId,scopeLinks)}>Open lead</a>:null}
              </div>
              <details className={styles.projectDetails}>
                <summary>Project details</summary>
                <dl className={styles.facts}>
                    <div><dt>Home</dt><dd>{row.selectedHomeTitle||"Not selected"}</dd></div>
                    <div><dt>Location</dt><dd>{[row.buildCity,row.buildZip].filter(Boolean).join(" ")||"Not recorded"}</dd></div>
                    <div><dt>Lead owner</dt><dd>{validOwner ? assignee.name || "Assigned team member" : lead ? "Unassigned" : "No linked lead"}</dd></div>
                    <div><dt>Follow-up</dt><dd>{contactable&&lead.nextFollowUpAt?`${overdue?"Overdue · ":""}${displayDate(lead.nextFollowUpAt)}`:lead&& !contactable?"Lead closed":"Not scheduled"}</dd></div>
                    <div><dt>Land status</dt><dd>{row.landStatus||"Not recorded"}</dd></div>
                    <div><dt>Financing status</dt><dd>{row.financingStatus||"Not recorded"}</dd></div>
                    <div><dt>Contract</dt><dd>{contract?formatContractProjectStatusLabel(contract.contractStatus):"No contract yet"}</dd></div>
                    {contract?<div><dt>Payment status</dt><dd>{formatPaymentMilestoneStatusLabel(contract.paymentStatus)}</dd></div>:null}
                    <div><dt>Updated</dt><dd>{displayDate(row.updatedAt)}</dd></div>
                </dl>
              </details>
              {!row.journeyCompletedAt? <details className={styles.edit}>
                <summary>Edit internal next step</summary>
                <form action={saveInternalStep} className={styles.edit}>
                  <input type="hidden" name="orgId" value={scope.orgId}/>
                  <input type="hidden" name="id" value={row.id}/>
                  <input type="hidden" name="updatedAt" value={row.updatedAt.toISOString()}/>
                  <input type="hidden" name="view" value={view}/><input type="hidden" name="stage" value={stage??""}/><input type="hidden" name="q" value={q}/><input type="hidden" name="page" value={page}/>
                  <label>Next step for the team<textarea name="internalNextStep" defaultValue={row.internalNextStep??""} rows={3} maxLength={600}/></label>
                  <p className="muted">Team only. Saving doesn't notify the buyer or change the buyer's journey.</p>
                  <button className="btn primary" type="submit">Save next step</button>
                </form>
              </details>:null}
            </article>
          );
        })}
      </div>
      {maxPage>1?<nav className={styles.filters} aria-label="Project pages">
        {page>1?<a className="btn secondary" href={href(view,page-1)}>Previous</a>:null}<span>Page {page} of {maxPage}</span>{page<maxPage?<a className="btn secondary" href={href(view,page+1)}>Next</a>:null}
      </nav>:null}
    </div>
  );
}
