import Link from "next/link";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { DEFAULT_CALENDAR_TIMEZONE } from "@/lib/calendar/dates";
import { prisma } from "@/lib/prisma";
import { canSetUpLegacyProfile, LEGACY_PROFILE_PATH, readLegacyProfile } from "@/lib/legacy-workspace-profile";
import { getParam, requireAppOrgActor, resolveAppScope, withOrgQuery } from "../../_lib/portal-scope";
import OrgLogoUploader from "../../settings/branding/org-logo-uploader";
import ProfileForm, { type ProfileFormState } from "./profile-form";

export const dynamic = "force-dynamic";

async function profileActor(requestedOrgId?: string) {
  const scope = await resolveAppScope({ nextPath: LEGACY_PROFILE_PATH, requestedOrgId });
  const actor = await requireAppOrgActor(LEGACY_PROFILE_PATH, scope.orgId);
  if (!canSetUpLegacyProfile(actor)) redirect("/app");
  return { actor, scope };
}

async function deferTechnicalSetup(orgId: string) {
  // Unlock manual tools, without declaring SMS or the rollout checklist ready.
  await prisma.organization.updateMany({
    where: { id: orgId, onboardingCompletedAt: null, onboardingSkippedAt: null },
    data: { onboardingSkippedAt: new Date() },
  });
}

async function saveProfile(orgId: string, _previous: ProfileFormState, form: FormData): Promise<ProfileFormState> {
  "use server";
  const { actor } = await profileActor(orgId);
  const profile = readLegacyProfile(form);
  if ("error" in profile) return { error: profile.error };
  const { name, businessName, email, phone, website, timezone } = profile.data;
  try {
    await prisma.$transaction([
      prisma.user.update({ where: { id: actor.id }, data: { name } }),
      prisma.organization.update({
        where: { id: actor.orgId },
        data: { name: businessName, email, phone, website },
      }),
      prisma.orgDashboardConfig.upsert({
        where: { orgId: actor.orgId },
        update: { calendarTimezone: timezone },
        create: { orgId: actor.orgId, calendarTimezone: timezone },
      }),
      prisma.organization.updateMany({
        where: { id: actor.orgId, onboardingCompletedAt: null, onboardingSkippedAt: null },
        data: { onboardingSkippedAt: new Date() },
      }),
    ]);
  } catch (error) {
    console.error("Workspace profile save failed.", error);
    return { error: "Your profile wasn’t saved. Please try again." };
  }
  revalidatePath("/app", "layout");
  redirect(withOrgQuery(`${LEGACY_PROFILE_PATH}?saved=1`, actor.orgId));
}

async function finishLater(orgId: string) {
  "use server";
  const { actor } = await profileActor(orgId);
  await deferTechnicalSetup(actor.orgId);
  revalidatePath("/app", "layout");
  redirect(withOrgQuery("/app", actor.orgId));
}

export default async function LegacyProfilePage(props: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await props.searchParams;
  const { actor, scope } = await profileActor(getParam(params?.orgId));
  const orgPath = (path: string) => withOrgQuery(path, actor.orgId);

  const [user, org] = await Promise.all([
    prisma.user.findUnique({ where: { id: actor.id }, select: { name: true } }),
    prisma.organization.findUnique({
      where: { id: actor.orgId },
      select: {
        name: true, phone: true, email: true, website: true,
        dashboardConfig: { select: { calendarTimezone: true } },
      },
    }),
  ]);
  if (!user || !org) redirect("/app");

  const saved = getParam(params?.saved) === "1" && scope.onboardingComplete;
  const firstName = user.name?.trim().split(/\s+/)[0];
  return (
    <>
      <section className="card workspace-glass-heading">
        <p className="muted">{org.name} · Workspace profile</p>
        <h1>{firstName ? `Hi ${firstName}` : "Welcome"}</h1>
        <p>Set up how your business looks in TieGui. You can update it any time in Settings.</p>
        {saved && <p role="status">Profile saved. Your workspace is ready to explore.</p>}
      </section>
      <section className="card">
        <h2>1. Your profile and business</h2>
        <p className="muted">The business contact details are separate from your private sign-in email.</p>
        <ProfileForm
          save={saveProfile.bind(null, actor.orgId)}
          values={{
            name: user.name || "", businessName: org.name,
            phone: org.phone || "", businessEmail: org.email || "", website: org.website || "",
            calendarTimezone: org.dashboardConfig?.calendarTimezone || DEFAULT_CALENDAR_TIMEZONE,
          }}
        />
      </section>
      <section className="card">
        <h2>2. Add your logo <small>(optional)</small></h2>
        <p className="muted">Use your own logo on invoices and PDFs, or leave it as-is.</p>
        <OrgLogoUploader orgId={actor.orgId} />
      </section>
      <section className="card">
        <h2>3. Make it yours</h2>
        <p className="muted">Explore your workspace. This setup doesn’t send texts or turn on automation.</p>
        {scope.onboardingComplete ? (
          <div className="quick-actions">
            <Link className="btn primary" href={orgPath("/app")}>Open workspace</Link>
            <Link className="btn secondary" href={orgPath("/app/settings#settings-team-management")}>Manage your team</Link>
            <Link className="btn secondary" href={orgPath("/app/settings/branding")}>Invoice branding</Link>
            <Link className="btn secondary" href={orgPath("/app/settings/integrations")}>Calendar &amp; integrations</Link>
          </div>
        ) : (
          <form action={finishLater.bind(null, actor.orgId)}>
            <button type="submit" className="btn secondary">Finish later</button>
          </form>
        )}
      </section>
    </>
  );
}
