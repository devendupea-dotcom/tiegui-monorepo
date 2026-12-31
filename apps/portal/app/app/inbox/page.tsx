import { allowsEndeavorCallback, ENDEAVOR_CALLBACK_SENDER } from "@/lib/endeavor-callback-policy";
import { practiceWorkspace } from "@/lib/contractor-practice";
import { hasEndeavorInboxDemo } from "@/lib/endeavor-demo";
import { getPackageEntitlements } from "@/lib/package-entitlements";
import { prisma } from "@/lib/prisma";
import {
  canComposeManualSms,
  resolveTwilioMessagingReadiness,
} from "@/lib/twilio-readiness";
import { getParam, resolveAppScope } from "../_lib/portal-scope";
import { canShowQuickAdd, requireAppPageViewer } from "../_lib/portal-viewer";
import UnifiedInbox from "./unified-inbox";
import MetaInboxEntry from "./meta/channels";

export const dynamic = "force-dynamic";

export default async function ClientInboxPage(props: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const searchParams = await props.searchParams;
  const requestedOrgId = getParam(searchParams?.orgId);
  const requestedLeadId = getParam(searchParams?.leadId);
  const requestedContext = getParam(searchParams?.context);
  const scope = await resolveAppScope({
    nextPath: "/app/inbox",
    requestedOrgId,
  });
  const viewer = await requireAppPageViewer({
    nextPath: "/app/inbox",
    orgId: scope.orgId,
  });
  const canManage =
    viewer.internalUser || viewer.calendarAccessRole !== "READ_ONLY";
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

  const smsDisabledForWorkspace =
    organization?.messagingLaunchMode === "NO_SMS" ||
    !getPackageEntitlements(organization?.package).canUseLiveSms;

  const practice =
    viewer.internalUser &&
    Boolean(
      await prisma.organization.findFirst({
        where: { id: scope.orgId, ...practiceWorkspace },
        select: { id: true },
      }),
    );

  return (
    <UnifiedInbox
      key={scope.orgId}
      channels={<MetaInboxEntry viewer={viewer} mobile={getParam(searchParams?.mobile) === "1"} />}
      orgId={scope.orgId}
      internalUser={viewer.internalUser}
      mobileMode={getParam(searchParams?.mobile) === "1"}
      onboardingComplete={scope.onboardingComplete}
      canManage={canManage}
      canAddLead={canShowQuickAdd(viewer, scope)}
      messagingReadinessCode={messagingReadiness.code}
      practice={practice}
      canComposeMessages={
        practice ||
        (!smsDisabledForWorkspace &&
          canComposeManualSms(messagingReadiness.code))
      }
      smsDisabledForWorkspace={smsDisabledForWorkspace}
      endeavorCallbackReplies={allowsEndeavorCallback(scope.orgId, ENDEAVOR_CALLBACK_SENDER)}
      showDemo={hasEndeavorInboxDemo(scope.orgId)}
      initialAttention={getParam(searchParams?.lane) === "attention"}
      initialLeadId={requestedLeadId}
      initialOpenContextEditor={requestedContext === "edit"}
    />
  );
}
