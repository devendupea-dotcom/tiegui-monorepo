import { hasEndeavorInboxDemo } from "@/lib/endeavor-demo";
import { getPackageEntitlements } from "@/lib/package-entitlements";
import { prisma } from "@/lib/prisma";
import {
  canComposeManualSms,
  resolveTwilioMessagingReadiness,
} from "@/lib/twilio-readiness";
import { getParam, resolveAppScope } from "../_lib/portal-scope";
import { requireAppPageViewer } from "../_lib/portal-viewer";
import UnifiedInbox from "./unified-inbox";

export const dynamic = "force-dynamic";

export default async function ClientInboxPage(
  props: {
    searchParams?: Promise<Record<string, string | string[] | undefined>>;
  }
) {
  const searchParams = await props.searchParams;
  const requestedOrgId = getParam(searchParams?.orgId);
  const requestedLeadId = getParam(searchParams?.leadId);
  const requestedContext = getParam(searchParams?.context);
  const scope = await resolveAppScope({ nextPath: "/app/inbox", requestedOrgId });
  const viewer = await requireAppPageViewer({
    nextPath: "/app/inbox",
    orgId: scope.orgId,
  });
  const canManage = viewer.internalUser || viewer.calendarAccessRole !== "READ_ONLY";
  const organization = await prisma.organization.findUnique({
    where: { id: scope.orgId },
    select: {
      package: true,
      messagingLaunchMode: true,
      twilioConfig: {
        select: {
          phoneNumber: true,
          status: true,
        },
      },
    },
  });
  const messagingReadiness = resolveTwilioMessagingReadiness({
    twilioConfig: organization?.twilioConfig || null,
  });

  const smsDisabledForWorkspace = organization?.messagingLaunchMode === "NO_SMS" ||
    !getPackageEntitlements(organization?.package).canUseLiveSms;

  return (
    <UnifiedInbox
      key={scope.orgId}
      orgId={scope.orgId}
      internalUser={viewer.internalUser}
      mobileMode={getParam(searchParams?.mobile) === "1"}
      onboardingComplete={scope.onboardingComplete}
      canManage={canManage}
      messagingReadinessCode={messagingReadiness.code}
      canComposeMessages={!smsDisabledForWorkspace && canComposeManualSms(messagingReadiness.code)}
      smsDisabledForWorkspace={smsDisabledForWorkspace}
      showDemo={hasEndeavorInboxDemo(scope.orgId)}
      initialLeadId={requestedLeadId}
      initialOpenContextEditor={requestedContext === "edit"}
    />
  );
}
