import { normalizeEnvValue } from "@/lib/env";

const readOnly = "https://www.googleapis.com/auth/analytics.readonly";
const cloud = "https://www.googleapis.com/auth/cloud-platform";
const urn = "urn:ietf:params:oauth";
const metrics = ["activeUsers", "sessions", "screenPageViews"] as const;

export type Ga4State =
  | { status: "not-connected" | "unavailable" | "mismatch" }
  | { status: "ready"; users: number; sessions: number; views: number; through: "yesterday"; days: number; partial: boolean };

type Ga4Config = { property: string; stream: string; measurement: string; serviceAccount: string; hosts: string[]; audience: string };
type Options = { env?: NodeJS.ProcessEnv; request?: typeof fetch };

function object(value: unknown): Record<string,unknown> {
  return value && typeof value === "object" ? value as Record<string,unknown> : {};
}
function exact(value: unknown, pattern: RegExp): string | null {
  return typeof value === "string" && pattern.test(value) ? value : null;
}
function tenantHost(value: string | null): string | null {
  if (!value) return null;
  try {
    const u = new URL(value.includes("://") ? value : "https://" + value);
    return u.protocol === "https:" && !u.username && !u.password && !u.port ? u.hostname.toLowerCase().replace(/^www\./,"") : null;
  } catch { return null; }
}
function configFor(org: {id: string; website: string | null}, env: NodeJS.ProcessEnv): Ga4Config | null {
  const raw = normalizeEnvValue(env.HQ_GA4_COMPANY_REPORTING);
  const audience = exact(normalizeEnvValue(env.HQ_GA4_WIF_AUDIENCE), /^\/\/iam\.googleapis\.com\/projects\/\d{1,20}\/locations\/global\/workloadIdentityPools\/[a-z0-9-]{4,32}\/providers\/[a-z0-9-]{4,32}$/);
  const site = tenantHost(org.website);
  if (env.VERCEL_ENV !== "production" || !raw || !audience || !site) return null;
  try {
    const registry = object(JSON.parse(raw));
    if (!Object.hasOwn(registry, org.id)) return null;
    const row = object(registry[org.id]);
    const property = exact(row.property, /^\d{3,20}$/), stream = exact(row.stream, /^\d{3,20}$/);
    const measurement = exact(row.measurement, /^G-[A-Z0-9]{8,15}$/);
    const serviceAccount = exact(row.serviceAccount, /^[a-z0-9][a-z0-9-]{1,40}@[a-z0-9-]{3,65}\.iam\.gserviceaccount\.com$/);
    if (!property || !stream || !measurement || !serviceAccount || tenantHost(typeof row.website === "string" ? row.website : null) !== site) return null;
    // No subdomain wildcards and no reuse of a property or identity across companies.
    for (const [id, entry] of Object.entries(registry)) {
      if (id !== org.id && (object(entry).property === property || object(entry).serviceAccount === serviceAccount)) return null;
    }
    return { property, stream, measurement, serviceAccount, hosts: [site, "www." + site], audience };
  } catch { return null; }
}

export async function getGa4Report(
  org: {id: string; website: string | null},
  days: 7 | 28 | 90,
  workloadToken: string | null,
  options: Options = {},
): Promise<Ga4State> {
  const config = configFor(org, options.env ?? process.env);
  if (!config) return { status: "not-connected" };
  if (!workloadToken || workloadToken.length > 12_000) return { status: "unavailable" };
  const request = options.request ?? fetch;
  const signal = AbortSignal.timeout(7_500);
  async function read(url: string, init: RequestInit = {}) {
    const response = await request(url, { ...init, signal, cache: "no-store", redirect: "error" });
    if (!response.ok) throw Error("analytics-provider-unavailable");
    return object(await response.json());
  }
  try {
    const federated = await read("https://sts.googleapis.com/v1/token", {
      method:"POST",
      headers:{"content-type":"application/x-www-form-urlencoded"},
      body:new URLSearchParams({
        grant_type: urn+":grant-type:token-exchange", audience:config.audience,
        scope:cloud, requested_token_type:urn+":token-type:access_token",
        subject_token:workloadToken, subject_token_type:urn+":token-type:jwt",
      }),
    });
    const sts = exact(federated.access_token, /^[A-Za-z0-9._~+\/=\-]{8,8192}$/);
    if (!sts) return {status:"unavailable"};
    const impersonated = await read(`https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${encodeURIComponent(config.serviceAccount)}:generateAccessToken`, {
      method:"POST",headers:{"content-type":"application/json",authorization:`Bearer ${sts}`},
      body:JSON.stringify({scope:[readOnly],lifetime:"600s"}),
    });
    const token = exact(impersonated.accessToken, /^[A-Za-z0-9._~+\/=\-]{8,8192}$/);
    if (!token) return {status:"unavailable"};
    const headers = {authorization:`Bearer ${token}`};
    const name=`properties/${config.property}/dataStreams/${config.stream}`;
    const stream = await read(`https://analyticsadmin.googleapis.com/v1beta/${name}`, {headers});
    const web = object(stream.webStreamData);
    if (stream.name !== name || stream.type !== "WEB_DATA_STREAM" || web.measurementId !== config.measurement ||
      !config.hosts.includes(tenantHost(typeof web.defaultUri === "string" ? web.defaultUri : null) ?? "")) return {status:"mismatch"};
    const result = await read(`https://analyticsdata.googleapis.com/v1beta/properties/${config.property}:runReport`, {
      method:"POST",headers:{...headers,"content-type":"application/json"},
      body:JSON.stringify({
        dateRanges:[{startDate:`${days}daysAgo`,endDate:"yesterday"}],
        metrics:metrics.map(name=>({name})),
        dimensionFilter:{andGroup:{expressions:[
          {filter:{fieldName:"streamId",stringFilter:{matchType:"EXACT",value:config.stream}}},
          {filter:{fieldName:"hostName",inListFilter:{values:config.hosts,caseSensitive:false}}},
        ]}},
        limit:1,
      }),
    });
    const metadata=object(result.metadata);
    const partial=metadata.subjectToThresholding===true || metadata.dataLossFromOtherRow===true || object(metadata.samplingMetadatas)[0]!=null;
    const names=Array.isArray(result.metricHeaders) ? result.metricHeaders.map(x=>object(x).name) : [];
    if (names.length!==metrics.length || !metrics.every((name,index)=>name===names[index])) return {status:"unavailable"};
    const rows=Array.isArray(result.rows) ? result.rows : [];
    if (!rows.length) return {status:"unavailable"};
    const values=object(rows[0]).metricValues;
    if (!Array.isArray(values) || values.length!==metrics.length) return {status:"unavailable"};
    const parsed=values.map(x=>Number(exact(object(x).value,/^\d{1,16}$/) ?? NaN));
    if (!parsed.every(Number.isSafeInteger)) return {status:"unavailable"};
    const [users,sessions,views]=parsed as [number,number,number];
    return {status:"ready",users,sessions,views,through:"yesterday",days,partial};
  } catch { return {status:"unavailable"}; }
}
