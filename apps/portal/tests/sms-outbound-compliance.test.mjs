import assert from "node:assert/strict";
import test from "node:test";
import { canSendSms } from "../lib/sms-outbound-compliance.ts";

function clone(value) {
  return value ? { ...value } : value;
}

function makeComplianceClient({ consents = [], leads = [], messages = [] } = {}) {
  const consentRecords = new Map();

  function consentKey(orgId, phoneE164) {
    return `${orgId}:${phoneE164}`;
  }

  for (const consent of consents) {
    consentRecords.set(consentKey(consent.orgId, consent.phoneE164), {
      id: consent.id || `${consent.orgId}_${consent.phoneE164}`,
      orgId: consent.orgId,
      phoneE164: consent.phoneE164,
      customerId: consent.customerId || null,
      leadId: consent.leadId || null,
      status: consent.status || "UNKNOWN",
      source: consent.source || "SYSTEM",
      lastKeyword: consent.lastKeyword || null,
      lastMessageBodyPreview: consent.lastMessageBodyPreview || null,
      optedOutAt: consent.optedOutAt || null,
      optedInAt: consent.optedInAt || null,
      lastUpdatedAt: consent.lastUpdatedAt || new Date("2026-05-04T12:00:00.000Z"),
      createdAt: consent.createdAt || new Date("2026-05-04T12:00:00.000Z"),
      updatedAt: consent.updatedAt || new Date("2026-05-04T12:00:00.000Z"),
      metadataJson: consent.metadataJson || null,
    });
  }

  return {
    message: {
      async findFirst({ where }) {
        return [...messages].sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0)).find(message =>
          message.orgId === where.orgId &&
          message.fromNumberE164 === where.fromNumberE164 &&
          message.direction === where.direction &&
          message.provider === where.provider &&
          message.providerMessageSid != null &&
          (!where.leadId || message.leadId === where.leadId) &&
          (!where.toNumberE164 || message.toNumberE164 === where.toNumberE164)
        ) || null;
      },
    },
    smsConsentCommand: { async findFirst() { return null; } },
    smsConsent: {
      async findUnique(args) {
        const lookup = args.where.orgId_phoneE164;
        return clone(consentRecords.get(consentKey(lookup.orgId, lookup.phoneE164)) || null);
      },
    },
    lead: {
      async findFirst(args) {
        return (
          leads.find((lead) => {
            const where = args.where || {};
            if (where.id && lead.id !== where.id) return false;
            if (where.orgId && lead.orgId !== where.orgId) return false;
            if (where.phoneE164 && lead.phoneE164 !== where.phoneE164) return false;
            if (where.status && lead.status !== where.status) return false;
            return true;
          }) || null
        );
      },
    },
  };
}

test("customer SMS is blocked until explicit opt-in exists", async () => {
  const decision = await canSendSms({
    client: makeComplianceClient(),
    orgId: "org_1",
    toNumberE164: "+12533300042",
  });

  assert.equal(decision.allowed, false);
  assert.equal(decision.code, "MISSING_EXPLICIT_OPT_IN");
});

const customerText = {
  orgId: "org_1", leadId: "lead_1", fromNumberE164: "+12533300042",
  direction: "INBOUND", provider: "TWILIO", providerMessageSid: "SM_inbound",
  body: "Do you offer sod installation?",
};

test("recorded customer inquiry permits a conversational reply without changing consent", async () => {
  const decision = await canSendSms({
    client: makeComplianceClient({ messages: [customerText] }),
    orgId: "org_1", leadId: "lead_1", toNumberE164: customerText.fromNumberE164,
    useCase: "CONVERSATIONAL",
    allowCustomerInitiatedReply: true,
  });
  assert.equal(decision.allowed, true);
  assert.equal(decision.code, "CUSTOMER_INITIATED_CONVERSATION");
  assert.equal(decision.consent.status, "UNKNOWN");
});

test("incoming text does not permit unrelated recipients, workspaces, leads, or non-conversational sends", async () => {
  for (const override of [
    { orgId: "org_2" }, { leadId: "lead_2" }, { toNumberE164: "+12533300043" },
    { useCase: "TRANSACTIONAL" }, { useCase: "MARKETING" },
    { allowCustomerInitiatedReply: false },
  ]) {
    const decision = await canSendSms({
      client: makeComplianceClient({ messages: [customerText] }),
      orgId: "org_1", leadId: "lead_1", toNumberE164: customerText.fromNumberE164,
      useCase: "CONVERSATIONAL", allowCustomerInitiatedReply: true, ...override,
    });
    assert.equal(decision.allowed, false);
  }
});

test("outbound/imported texts and control keywords do not establish a customer inquiry", async () => {
  for (const override of [
    { direction: "OUTBOUND" }, { providerMessageSid: null }, { body: "STOP" },
    { body: "HELP" }, { body: "   " },
  ]) {
    const decision = await canSendSms({
      client: makeComplianceClient({ messages: [{ ...customerText, ...override }] }),
      orgId: "org_1", leadId: "lead_1", toNumberE164: customerText.fromNumberE164,
      allowCustomerInitiatedReply: true,
    });
    assert.equal(decision.allowed, false);
  }
});

test("customer inquiry cannot override STOP or legacy DNC", async () => {
  for (const records of [
    { consents: [{ orgId: "org_1", phoneE164: customerText.fromNumberE164, status: "OPTED_OUT", source: "TWILIO_STOP" }] },
    { leads: [{ id: "lead_1", orgId: "org_1", phoneE164: customerText.fromNumberE164, status: "DNC" }] },
  ]) {
    const decision = await canSendSms({
      client: makeComplianceClient({ ...records, messages: [customerText] }),
      orgId: "org_1", leadId: "lead_1", toNumberE164: customerText.fromNumberE164,
      allowCustomerInitiatedReply: true,
    });
    assert.equal(decision.allowed, false);
  }
});

test("manual conversational replies can send without explicit opt-in", async () => {
  const decision = await canSendSms({
    client: makeComplianceClient(),
    orgId: "org_1",
    toNumberE164: "+12533300042",
    useCase: "CONVERSATIONAL",
    requiresExplicitOptIn: false,
  });

  assert.equal(decision.allowed, true);
  assert.equal(decision.code, "CUSTOMER_EXPLICIT_OPT_IN_NOT_REQUIRED");
});

test("manual conversational replies still block opted-out contacts", async () => {
  const decision = await canSendSms({
    client: makeComplianceClient({
      consents: [
        {
          orgId: "org_1",
          phoneE164: "+12533300042",
          status: "OPTED_OUT",
          source: "TWILIO_STOP",
        },
      ],
    }),
    orgId: "org_1",
    toNumberE164: "+12533300042",
    useCase: "CONVERSATIONAL",
    requiresExplicitOptIn: false,
  });

  assert.equal(decision.allowed, false);
  assert.equal(decision.code, "SMS_CONSENT_OPTED_OUT");
});

test("customer SMS is allowed with accepted explicit opt-in source", async () => {
  const decision = await canSendSms({
    client: makeComplianceClient({
      consents: [
        {
          orgId: "org_1",
          phoneE164: "+12533300042",
          status: "OPTED_IN",
          source: "TWILIO_START",
        },
      ],
    }),
    orgId: "org_1",
    toNumberE164: "+12533300042",
  });

  assert.equal(decision.allowed, true);
  assert.equal(decision.code, "CUSTOMER_EXPLICITLY_OPTED_IN");
});

test("customer SMS blocks unsupported system-created opt-in records", async () => {
  const decision = await canSendSms({
    client: makeComplianceClient({
      consents: [
        {
          orgId: "org_1",
          phoneE164: "+12533300042",
          status: "OPTED_IN",
          source: "SYSTEM",
        },
      ],
    }),
    orgId: "org_1",
    toNumberE164: "+12533300042",
  });

  assert.equal(decision.allowed, false);
  assert.equal(decision.code, "UNSUPPORTED_OPT_IN_SOURCE");
});

test("explicit opt-in restores sends when a legacy lead is DNC", async () => {
  const decision = await canSendSms({
    client: makeComplianceClient({
      consents: [
        {
          orgId: "org_1",
          phoneE164: "+12533300042",
          status: "OPTED_IN",
          source: "MANUAL",
        },
      ],
      leads: [
        {
          id: "lead_1",
          orgId: "org_1",
          phoneE164: "+12533300042",
          status: "DNC",
        },
      ],
    }),
    orgId: "org_1",
    toNumberE164: "+12533300042",
  });

  assert.equal(decision.allowed, true);
  assert.equal(decision.code, "CUSTOMER_EXPLICITLY_OPTED_IN");
});

test("legacy DNC still blocks without explicit opt-in", async () => {
  const decision = await canSendSms({
    client: makeComplianceClient({
      leads: [
        {
          id: "lead_1",
          orgId: "org_1",
          phoneE164: "+12533300042",
          status: "DNC",
        },
      ],
    }),
    orgId: "org_1",
    toNumberE164: "+12533300042",
  });

  assert.equal(decision.allowed, false);
  assert.equal(decision.code, "LEGACY_LEAD_DNC");
});

test("marketing SMS is blocked until written promotional consent is modeled", async () => {
  const decision = await canSendSms({
    client: makeComplianceClient({
      consents: [
        {
          orgId: "org_1",
          phoneE164: "+12533300042",
          status: "OPTED_IN",
          source: "TWILIO_START",
        },
      ],
    }),
    orgId: "org_1",
    toNumberE164: "+12533300042",
    useCase: "MARKETING",
  });

  assert.equal(decision.allowed, false);
  assert.equal(decision.code, "MARKETING_REQUIRES_WRITTEN_CONSENT");
});

test("internal org alerts and test messages do not require customer SMS consent", async () => {
  const internalAlert = await canSendSms({
    client: makeComplianceClient(),
    orgId: "org_1",
    toNumberE164: "+12533300042",
    audience: "INTERNAL_ORG",
    useCase: "INTERNAL_ALERT",
  });
  const testMessage = await canSendSms({
    client: makeComplianceClient(),
    orgId: "org_1",
    toNumberE164: "+12533300042",
    audience: "INTERNAL_TEST",
    useCase: "TEST",
  });

  assert.equal(internalAlert.allowed, true);
  assert.equal(internalAlert.code, "INTERNAL_ORG_MESSAGE");
  assert.equal(testMessage.allowed, true);
  assert.equal(testMessage.code, "INTERNAL_TEST_MESSAGE");
});

const businessNumber = "+12533300098";
const boundText = {
  ...customerText, toNumberE164: businessNumber, createdAt: new Date(Date.now() - 60_000),
};

function decideAutomatedReply({messages = [boundText], leads = [], consents = [], override = {}} = {}) {
  return canSendSms({
    client: makeComplianceClient({ messages, leads, consents }),
    orgId: boundText.orgId, leadId: boundText.leadId,
    toNumberE164: boundText.fromNumberE164, useCase: "CONVERSATIONAL",
    automatedReply: { messageSid: boundText.providerMessageSid, fromNumberE164: businessNumber },
    ...override,
  });
}

test("automated reply authorizes the exact fresh inbound SMS without recording opt-in", async () => {
  const decision = await decideAutomatedReply();
  assert.equal(decision.code, "CUSTOMER_INITIATED_CONVERSATION");
  assert.equal(decision.consent.status, "UNKNOWN");
});

test("an automated send cannot borrow consent from a different thread, number, or provider", async () => {
  for (const variant of [
    { override: { orgId: "other-org" } },
    { override: { leadId: "another-lead" } },
    { override: { leadId: null } },
    { override: { toNumberE164: "+12533300010" } },
    { override: { useCase: "TRANSACTIONAL" } },
    { override: { useCase: "MARKETING" } },
    { override: { automatedReply: undefined } },
    { messages: [{ ...boundText, toNumberE164: "+12533300010" }] },
    { messages: [{ ...boundText, providerMessageSid: null }] },
    { messages: [{ ...boundText, direction: "OUTBOUND" }] },
  ]) assert.equal((await decideAutomatedReply(variant)).allowed, false);
});

test("stale, superseded, and keyword-only messages cannot authorize an automated reply", async () => {
  for (const messages of [
    [{ ...boundText, createdAt: new Date(Date.now() - 25 * 60 * 60 * 1000) }],
    [boundText, { ...boundText, providerMessageSid: "SM_newer", createdAt: new Date() }],
    ...["STOP", "help", " START ", ""].map(body => [{ ...boundText, body }]),
  ]) assert.equal((await decideAutomatedReply({messages})).allowed, false);
});

test("stored STOP and same-workspace legacy DNC override fresh inbound evidence", async () => {
  const scoped = {orgId: boundText.orgId, phoneE164: boundText.fromNumberE164};
  assert.equal((await decideAutomatedReply({
    consents: [{...scoped, status: "OPTED_OUT", source: "TWILIO_STOP"}],
  })).code, "SMS_CONSENT_OPTED_OUT");
  assert.equal((await decideAutomatedReply({
    leads: [{...scoped, id: "previous-lead", status: "DNC"}],
  })).code, "LEGACY_LEAD_DNC");
});

test("a pending STOP prevents customer, internal and test sends, including previously opted-in numbers", async () => {
  const phoneE164 = "+12535550106", orgId = "fixture";
  const client = makeComplianceClient({ consents: [{ orgId, phoneE164, status: "OPTED_IN", source: "TWILIO_START" }] });
  client.smsConsentCommand.findFirst = async ({ where }) => {
    assert.deepEqual(where, { orgId, phoneE164, keyword: "STOP" });
    return { id: "intent" };
  };
  for (const audience of ["CUSTOMER", "INTERNAL_TEST", "INTERNAL_ORG"]) {
    const result = await canSendSms({ orgId, toNumberE164: phoneE164, audience, client });
    assert.equal(result.allowed, false);
    assert.equal(result.code, "SMS_CONSENT_PENDING");
  }
});

test("unavailable hold or consent storage never authorizes a send or leaks diagnostics", async () => {
  for (const [model, method] of [["smsConsentCommand", "findFirst"], ["smsConsent", "findUnique"]]) {
    const client = makeComplianceClient();
    client[model][method] = async () => { throw Error("private fixture failure"); };
    const result = await canSendSms({
      orgId: "fixture", toNumberE164: "+12535550106", client, requiresExplicitOptIn: false,
    });
    assert.equal(result.allowed, false);
    assert.equal(result.code, "SMS_CONSENT_UNAVAILABLE");
    assert.doesNotMatch(result.reason, /private/);
  }
});
