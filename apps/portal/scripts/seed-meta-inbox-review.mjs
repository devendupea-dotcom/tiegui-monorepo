// Local sales fixtures only. Synthetic IDs, role accounts and text. No Graph API access.
import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import { hash } from "bcryptjs";
const url = new URL(process.env.DATABASE_URL);
assert.equal(url.protocol, "postgresql:");
assert.equal(url.host, "127.0.0.1:55349");
assert.equal(url.username, "review");
assert.equal(url.pathname, "/review");
assert.ok([...url.searchParams.keys()].every((k) => ["pool_timeout", "connection_limit"].includes(k)));
assert.equal(process.env.NEXTAUTH_URL, "http://127.0.0.1:3411");
assert.ok(process.env.REVIEW_PASSWORD?.length >= 12);
const secret = randomBytes(32).toString("hex");
Object.assign(process.env, {
  TIEGUI_META_INBOX_ENABLED: "true",
  TIEGUI_META_INBOX_APP_SECRET: secret,
  TIEGUI_META_INBOX_VERIFY_TOKEN: randomBytes(24).toString("hex"),
});
globalThis.fetch = async () => {
  throw Error("Network disabled for local fixtures");
};
const { prisma: db } = await import("../lib/prisma.ts");
const { receiveMetaInboxEvent } = await import("../lib/meta-inbox-webhook.ts");
const { ingestMetaMessages, readMetaInbox } = await import("../lib/meta-inbox-store.ts");
const { messagingPausedForReview } = await import("../lib/messaging-pause.ts");
const examples = [
  {
    key: "endeavor",
    name: "Endeavor Homes NW",
    builder: true,
    ids: ["9910000000000101", "9910000000000102"],
    requiredDetails:
      "Review the home type, lot status and utility access. Route financing questions to the builder.",
    publicServicesAnswer: "Sample home planning consultation.",
    messages: [
      [
        "We’re comparing a manufactured home and an ADU.",
        "We already own the lot. Should we bring our utility plan to the consultation?",
      ],
      ["Can we review the site photos before choosing a floor plan?"],
    ],
  },
  {
    key: "velocity",
    name: "Velocity Landscapes",
    builder: false,
    ids: ["9920000000000201", "9920000000000202"],
    requiredDetails:
      "Review the work requested, city and site access. Confirm scope before quoting a visit.",
    publicServicesAnswer: "Sample services include lawn and irrigation consultations.",
    messages: [
      [
        "The lawn floods after heavy rain. There is a side gate for access.",
        "Could you take a look at our drainage and lawn?",
      ],
      ["We are thinking about new irrigation.", "What services do you offer?"],
    ],
  },
];
try {
  const passwordHash = await hash(process.env.REVIEW_PASSWORD, 10);
  const actors = [];
  for (const sample of examples) {
    const orgId = "local-review-" + sample.key;
    const email = sample.key + "@tiegui.test";
    const initial = await db.organization.findUnique({ where: { id: orgId } });
    if (!initial) {
      await db.organization.create({
        data: {
          id: orgId,
          name: sample.name + " · Practice",
          legalName: sample.name,
          package: "MESSAGING_ENABLED",
          portalVertical: sample.builder ? "HOMEBUILDER" : "CONTRACTOR",
          onboardingCompletedAt: new Date(),
          messagingLaunchMode: "NO_SMS",
          invoiceCollectionsEnabled: false,
          invoiceCollectionsAutoSendEnabled: false,
          metaCapiEnabled: false,
          intakeAutomationEnabled: false,
          autoReplyEnabled: false,
          followUpsEnabled: false,
          autoBookingEnabled: false,
          missedCallAutoReplyOn: false,
          ghostBustingEnabled: false,
          messagingSettings: {
            create: {
              ownerEmailAlertsEnabled: false,
              ownerSmsAlertsEnabled: false,
              dispatchSmsEnabled: false,
              autoReplyEnabled: false,
              followUpsEnabled: false,
              autoBookingEnabled: false,
              aiIntakeProfile: {
                requiredDetails: sample.requiredDetails,
                publicServicesAnswer: sample.publicServicesAnswer,
                useInboundPhoneAsCallback: false,
              },
            },
          },
          users: {
            create: {
              name: sample.builder ? "Jordan" : "Sam",
              email,
              passwordHash,
              calendarAccessRole: "OWNER",
              organizationMemberships: { create: { organizationId: orgId, role: "OWNER" } },
            },
          },
          metaInboxAccounts: {
            create: sample.ids.map((accountId, i) => ({
              accountId,
              label: sample.name + " · Practice",
              channel: i ? "INSTAGRAM" : "FACEBOOK",
              linkedAt: new Date(Date.now() - 7200000),
            })),
          },
        },
      });
    }
    const org = await db.organization.findUniqueOrThrow({ where: { id: orgId } });
    assert.equal(org.name, sample.name + " · Practice");
    assert.equal(org.messagingLaunchMode, "NO_SMS");
    assert.equal(org.autoReplyEnabled, false);
    assert.equal(messagingPausedForReview(org), sample.builder);
    const actor = await db.user.findUniqueOrThrow({
      where: { email },
      select: { id: true, orgId: true },
    });
    assert.equal(actor.orgId, orgId);
    actors.push(actor);
    for (const [i, id] of sample.ids.entries()) {
      const account = await db.metaInboxAccount.findFirstOrThrow({
        where: { orgId, accountId: id, active: true },
      });
      const body = JSON.stringify({
        object: i ? "instagram" : "page",
        entry: [
          {
            id: account.accountId,
            messaging: sample.messages[i].map((text, j) => ({
              sender: { id: "88990022" },
              recipient: { id },
              timestamp: Date.now() - 1800000 + (i === Number(!sample.builder) ? 600000 : 0) + 60000 * j,
              message: { mid: "same-synthetic-id-" + j, text },
            })),
          },
        ],
      });
      const signature = createHmac("sha256", secret).update(body).digest("hex");
      const req = new Request("https://example.test/api/webhooks/meta/inbox", {
        method: "POST",
        body,
        headers: { "X-Hub-Signature-256": "sha256=" + signature },
      });
      assert.equal((await receiveMetaInboxEvent(req, ingestMetaMessages)).status, 200);
    }
  }
  for (const [i, actor] of actors.entries()) {
    const list = await readMetaInbox(actor);
    assert.equal(list.threads.length, 2);
    for (const thread of list.threads) {
      const pick = { threadId: thread.id };
      assert.equal((await readMetaInbox(actors[1 - i], pick)).selected, null);
      const own = await readMetaInbox(actor, pick);
      assert.equal(own.guide.paused, examples[i].builder);
      assert.equal(own.guide.checklist, examples[i].requiredDetails);
      assert.equal(
        own.guide.approvedAnswer,
        i === 1 && thread.channel === "INSTAGRAM" ? examples[i].publicServicesAnswer : "",
      );
      assert.deepEqual(
        own.messages.filter((m) => !m.echo).map((m) => m.body),
        examples[i].messages[thread.channel === "INSTAGRAM" ? 1 : 0],
      );
    }
    for (const model of ["message", "smsConsent", "smsDispatchQueue", "lead", "customer"])
      assert.equal(await db[model].count({ where: { orgId: actor.orgId } }), 0);
  }
  console.log(
    "PASS: Endeavor and Velocity review accounts, 4 separate Page/Instagram conversations, matching sender and event IDs, distinct profiles, no cross-reads, no customer records or outbound jobs, Endeavor on review hold.",
  );
} finally {
  await db.$disconnect();
}
