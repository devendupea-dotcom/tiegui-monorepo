import { redirect } from "next/navigation";
import { requireInternalUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import {
  practicePhone,
  practiceSource,
  practiceWorkspace,
} from "@/lib/contractor-practice";
import { customerPath } from "@/lib/customer-directory";

export const dynamic = "force-dynamic";

export default async function ContractorDemo() {
  await requireInternalUser("/contractor-demo");
  const sample = await prisma.lead.findFirst({
    where: {
      org: practiceWorkspace,
      sourceDetail: practiceSource,
      phoneE164: practicePhone,
      deletedAt: null,
      customer: { phoneE164: practicePhone },
    },
    select: { orgId: true, customer: { select: { id: true, orgId: true } } },
  });
  if (!sample?.customer || sample.customer.orgId !== sample.orgId)
    redirect("/hq");
  redirect(
    customerPath("/app/customers/" + sample.customer.id, {
      orgId: sample.orgId,
      mobile: false,
    }),
  );
}
