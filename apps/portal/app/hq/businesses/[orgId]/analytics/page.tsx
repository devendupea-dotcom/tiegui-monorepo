import { notFound } from "next/navigation";
import { headers } from "next/headers";
import { getGa4Report } from "../../../ga4-report";
import type { LeadSourceChannel } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireInternalUser } from "@/lib/session";
import { getAnalyticsDestinations } from "../../../analytics-destinations";
import styles from "../../../hq.module.css";

export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{orgId: string}>;
  searchParams?: Promise<Record<string,string|string[]|undefined>>;
};

const labels: Record<LeadSourceChannel,string> = {
  GOOGLE_ADS: "Google Ads", META_ADS: "Meta Ads", ORGANIC: "Organic", REFERRAL: "Referral", OTHER: "Other / not classified",
};

const providers = [
  { key:"ga4", title:"Google Analytics", body:"Website traffic, popular pages, and conversions.", fallback:"https://analytics.google.com/", link:"Open Google Analytics" },
  { key:"meta", title:"Meta Business Suite", body:"Manage Facebook and Instagram content, messages, and insights.", fallback:"https://business.facebook.com/", link:"Open Meta Business Suite" },
  { key:"facebook", title:"Facebook Page", body:"Open the company’s public Facebook Page.", fallback:null, link:"Open Facebook Page" },
  { key:"instagram", title:"Instagram", body:"Open the company’s public Instagram profile.", fallback:null, link:"Open Instagram" },
  { key:"tiktok", title:"TikTok", body:"Open the company’s TikTok account if available.", fallback:null, link:"Open TikTok" },
  { key:"googleBusiness", title:"Google Business Profile", body:"Manage Google Search and Maps visibility and reviews.", fallback:"https://business.google.com/", link:"Open Google Business Profile" },
] as const;

export default async function HqCompanyAnalytics({params,searchParams}: Props) {
  const {orgId} = await params;
  const path = `/hq/businesses/${encodeURIComponent(orgId)}/analytics`;
  await requireInternalUser(path);
  const org = await prisma.organization.findUnique({where:{id:orgId},select:{id:true,name:true,website:true}});
  if (!org) notFound();
  const query = await searchParams;
  const days = query?.days === "7" ? 7 : query?.days === "90" ? 90 : 28;
  const now = new Date();
  const since = new Date(now.getTime()-days*86_400_000);
  const [current, previous, ga4] = await Promise.all([
    prisma.lead.groupBy({ by:["sourceChannel"], where:{orgId:org.id,createdAt:{gte:since,lte:now}}, _count:{_all:true} }),
    prisma.lead.count({ where:{orgId:org.id,createdAt:{gte:new Date(since.getTime()-days*86_400_000),lt:since}} }),
    getGa4Report(org, days, (await headers()).get("x-vercel-oidc-token")),
  ]);
  const total = current.reduce((n,row)=>n+row._count._all,0);
  const destinations = getAnalyticsDestinations(org.id);
  const sourceRows = [...current].sort((a,b)=>b._count._all-a._count._all||a.sourceChannel.localeCompare(b.sourceChannel));

  return (
    <>
      <section className={styles.hero} data-workspace-no-fade>
        <div><p className={styles.eyebrow}>{org.name}</p><h1>Analytics &amp; Social</h1><p>See the leads TieGui recorded and jump to the accounts you manage.</p></div>
        <div className={styles.actions}>
          <a className={`${styles.action} ${styles.primary}`} href={`/hq/inbox?orgId=${encodeURIComponent(org.id)}`}>Open company leads</a>
          <a className={styles.action} href="/hq/businesses">All companies</a>
        </div>
      </section>
      <section className={styles.panel} data-workspace-no-fade>
        <div className={styles.sectionHead}>
          <div><h2>Leads in TieGui</h2><p className={styles.meta}>Recorded leads, not clicks or views. Source reflects how each lead was labeled.</p></div>
          <nav className={styles.actions} aria-label="Lead date range">
            {[7,28,90].map(item=><a className={`${styles.action}${item===days?` ${styles.primary}`:""}`} aria-current={item===days?"true":undefined} href={`${path}?days=${item}`} key={item}>{item} days</a>)}
          </nav>
        </div>
        <p><strong>{total} {total===1?"lead":"leads"}</strong> in the last {days} days <span className={styles.meta}>· {previous} in the previous {days} days</span></p>
        {sourceRows.length ? <div className={styles.summaryList}>
          {sourceRows.map(row=><div className={styles.row} key={row.sourceChannel}><strong>{labels[row.sourceChannel]}</strong><span>{row._count._all}</span></div>)}
        </div> : <p className={styles.meta}>No leads were recorded in this date range.</p>}
      </section>
      <section className={styles.panel} data-workspace-no-fade>
        <h2>Website traffic</h2>
        {ga4.status === "ready" ? (
          <>
            <p className={styles.meta}>Google Analytics · {ga4.days} complete days through yesterday</p>
            {ga4.partial ? <p className={styles.meta}>Google marked this report as partial or privacy-limited.</p> : null}
            <div className={styles.summaryList}>
              <div className={styles.row}><strong>Active users</strong><span>{ga4.users.toLocaleString("en-US")}</span></div>
              <div className={styles.row}><strong>Sessions</strong><span>{ga4.sessions.toLocaleString("en-US")}</span></div>
              <div className={styles.row}><strong>Page views</strong><span>{ga4.views.toLocaleString("en-US")}</span></div>
            </div>
          </>
        ) : (
          <p className={styles.meta}>{ga4.status === "not-connected" ? "Google Analytics is not connected for this company." : ga4.status === "mismatch" ? "The website stream didn’t match this company. No traffic data was shown." : "Google Analytics data is unavailable right now. No numbers were assumed."}</p>
        )}
      </section>
      <section className={styles.panel} data-workspace-no-fade>
        <h2>Accounts and social profiles</h2>
        <p className={styles.meta}>External links open in a new tab. Social metrics are not synced to HQ yet. Use the platforms to publish and reply.</p>
        <div className={styles.summaryList}>
          {providers.map(provider=>{
            const saved = destinations[provider.key];
            const href = saved || provider.fallback;
            return (
              <div className={styles.row} key={provider.key}>
                <span><strong>{provider.title}</strong><small>{provider.body}</small><small>{saved ? "Company shortcut" : href ? "Choose the company in the platform" : "No verified profile link"}</small></span>
                {href ? <a className={styles.action} href={href} target="_blank" rel="noopener noreferrer">{saved && provider.key === "meta" ? "Open Meta portfolio" : provider.link}</a> : null}
              </div>
            );
          })}
        </div>
      </section>
    </>
  );
}
