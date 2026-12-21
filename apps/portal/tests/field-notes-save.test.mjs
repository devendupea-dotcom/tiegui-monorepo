import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import * as notes from "../lib/field-notes.ts";
import { hasLeadSeedSignal } from "../lib/lead-seed-review.ts";

const source = ts.transpileModule(
  readFileSync(
    new URL("../app/api/ai/field-notes/save/route.ts", import.meta.url),
    "utf8",
  ),
  {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  },
).outputText;

function harness({
  denied = false,
  internal = false,
  failEstimate = false,
  analyticsFailure = false,
  customerMatches = [],
} = {}) {
  const writes = [],
    pushes = [],
    customerLookup = [],
    receipts = new Map();
  let transaction = false;
  class AppApiError extends Error {
    constructor(message, status) {
      super(message);
      this.status = status;
    }
  }
  const write = (type, data) => {
    assert.equal(transaction, true);
    writes.push({ type, data });
  };
  const db = {
    $executeRaw: async (query, ...values) => {
      assert.equal(transaction, true);
      assert.match(query.join(""), /pg_advisory_xact_lock/);
      assert.deepEqual(values, ["org-1", "+12535550123"]);
      customerLookup.push("lock");
    },
    customer: {
      findMany: async (input) => {
        assert.equal(transaction, true);
        assert.equal(customerLookup.at(-1), "lock");
        assert.equal(input.where.orgId, "org-1");
        assert.equal(input.where.phoneE164, "+12535550123");
        assert.equal(input.take, 2);
        customerLookup.push("match");
        return customerMatches;
      },
      create: async (input) => {
        write("customer", input.data);
        return { id: "customer-" + writes.filter(row => row.type === "customer").length };
      },
    },
    lead: {
      findFirst: async ({ where }) => {
        assert.equal(transaction, true);
        assert.equal(where.orgId, "org-1");
        assert.equal(where.deletedAt, null);
        assert.equal(where.customer.orgId, where.orgId);
        assert.equal(where.customer.phoneE164, where.phoneE164);
        assert.equal(where.customer.name, "Sample Customer");
        return where.id === "linked"
          ? { id: "linked", orgId: where.orgId, customerId: "customer-1" }
          : null;
      },
      create: async (input) => {
        write("lead", input.data);
        return {
          id: "lead-" + writes.filter(row => row.type === "lead").length,
          orgId: "org-1",
          customerId: input.data.customerId,
        };
      },
      update: async (input) => {
        write("leadStats", input.data);
      },
    },
    leadNote: {
      create: async (input) => {
        write("note", input.data);
      },
    },
    leadMeasurement: {
      createMany: async (input) => {
        write("measurements", input.data);
      },
    },
    estimate: {
      create: async (input) => {
        if (failEstimate) throw new Error("estimate unavailable");
        write("estimate", input.data);
        return { id: "estimate-1" };
      },
    },
    $transaction: async (run) => {
      transaction = true;
      try {
        return await run(db);
      } finally {
        transaction = false;
      }
    },
  };
  const common = {
    ...notes,
    hasLeadSeedSignal,
    scheduleWorkspacePush: (input, tx) => {
      assert.equal(transaction, true);
      assert.equal(tx, db);
      pushes.push({ ...input });
    },
    prisma: db,
    AppApiError,
    NextResponse: { json: (body, init) => Response.json(body, init) },
    requireAppApiActor: async () => ({ id: "actor-1", internalUser: internal }),
    resolveActorOrgId: async () => "org-1",
    assertCanMutateLeadJob: async () => {
      if (denied) throw new AppApiError("Forbidden", 403);
    },
    assertCanCreateOrganicLead: async () => {},
    assertOrgWriteAccess: () => {
      if (denied) throw new AppApiError("Forbidden", 403);
    },
    reserveNextEstimateNumber: async () => {
      assert.equal(transaction, true);
      return "EST-2026-0042";
    },
    capturePortalError: async () => {},
    trackPortalEvent: async () => {
      if (analyticsFailure) throw new Error("analytics unavailable");
    },
    normalizeClientMutationIdempotencyKey: (key) =>
      key && /^[a-z\d-]+$/i.test(key) ? key : null,
    claimClientMutationReceipt: async (_tx, input) => {
      if (receipts.has(input.idempotencyKey))
        return {
          status: "completed",
          responseJson: receipts.get(input.idempotencyKey),
        };
      return { status: "acquired", receiptId: input.idempotencyKey };
    },
    storeClientMutationReceiptResponse: async (_tx, input) => {
      receipts.set(input.receiptId, input.responseJson);
    },
  };
  const exports = {};
  vm.runInNewContext(source, {
    exports,
    require: () => common,
    URL,
    console: { error() {} },
  });
  return {
    writes,
    pushes,
    receipts,
    customerLookup,
    async save({
      mode = "estimate",
      quote = "4850",
      phone = "2535550123",
      omitPhone = false,
      customerName = "Sample Customer",
      key = "scan-1",
      linkedLeadId,
    } = {}) {
      return exports.POST(
        new Request("https://example.test/api/ai/field-notes/save", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": key,
          },
          body: JSON.stringify({
            mode,
            linkedLeadId,
            ...(omitPhone ? {} : { phone }),
            data: {
              customer_name: customerName,
              project_type: "Stone patio",
              quote_amount: quote,
              scope_of_work: "Prepare base and install stone.",
              measurements: [{ label: "Patio", value: "400", unit: "sq ft" }],
            },
          }),
        }),
      );
    },
  };
}

test("reviewed notes create a linked editable estimate and preserve the full quoted amount", async () => {
  const h = harness(),
    response = await h.save();
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.estimateId, "estimate-1");
  assert.equal(body.redirectTo, "/app/estimates/estimate-1");
  const estimate = h.writes.find((row) => row.type === "estimate").data;
  assert.equal(estimate.status, "DRAFT");
  assert.equal(estimate.total, 4850);
  assert.equal(estimate.lineItems.create.unitPrice, 4850);
  assert.equal(estimate.leadId, "lead-1");
  assert.equal(
    h.writes.find((row) => row.type === "leadStats").data.latestEstimateId,
    "estimate-1",
  );
  assert.ok(h.writes.some((row) => row.type === "measurements"));
});
test("unpriced or ambiguous notes must be saved as leads, not empty estimates", async () => {
  for (const quote of ["", "$4,000–$5,000", "about 5k", "-400", "$0.00"]) {
    const h = harness();
    const response = await h.save({ quote });
    assert.equal(response.status, 422);
    assert.match((await response.json()).error, /save these notes as a lead/i);
    assert.equal(h.writes.length, 0);
  }
});
test("lead-only saves do not create estimates or require estimate-write permission", async () => {
  const h = harness({ denied: true });
  const response = await h.save({ mode: "lead" });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).redirectTo, "/app/jobs/lead-1");
  assert.equal(
    h.writes.some((row) => row.type === "estimate"),
    false,
  );
});
test("estimate access and invalid contact details are rejected before persistence", async () => {
  const denied = harness({ denied: true });
  assert.equal((await denied.save()).status, 403);
  assert.equal(denied.writes.length, 0);
  const invalid = harness();
  assert.equal((await invalid.save({ phone: "invalid" })).status, 400);
  assert.equal(invalid.writes.length, 0);
});
test("retrying the same save returns the original result without another customer or estimate", async () => {
  const h = harness();
  const first = await (await h.save()).json(),
    count = h.writes.length;
  const second = await (await h.save()).json();
  assert.deepEqual(second, first);
  assert.equal(h.writes.length, count);
  assert.ok(h.receipts.has("field-notes:actor-1:scan-1"));
  assert.deepEqual(h.pushes, [
    { orgId: "org-1", kind: "lead", eventId: "lead-1", actorUserId: "actor-1" },
  ]);
  assert.deepEqual(h.customerLookup, ["lock", "match"]);
});
test("shared workspace phone is rejected without touching either customer or creating anything", async () => {
  const h = harness({ customerMatches: [{ id: "one" }, { id: "two" }] });
  const response = await h.save();
  assert.equal(response.status, 422);
  assert.match((await response.json()).error, /More than one customer/);
  assert.equal(h.writes.length, 0);
  assert.equal(h.receipts.size, 0);
});
test("one matching customer is reused instead of being duplicated", async () => {
  const h = harness({ customerMatches: [{ id: "known-customer" }] });
  const response = await h.save({ mode: "lead" });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).customerId, "known-customer");
  assert.equal(
    h.writes.some((row) => row.type === "customer"),
    false,
  );
});
test("internal estimate redirects preserve organization context", async () => {
  assert.equal(
    (await (await harness({ internal: true }).save()).json()).redirectTo,
    "/app/estimates/estimate-1?orgId=org-1",
  );
});
test("estimate errors do not report success, while analytics failures do not invalidate a committed save", async () => {
  const failed = harness({ failEstimate: true });
  assert.equal((await failed.save()).status, 500);
  assert.deepEqual(failed.pushes, []);
  assert.equal((await harness({ analyticsFailure: true }).save()).status, 200);
});
test("quote parsing retains all digits and cents and rejects ambiguous amounts", () => {
  for (const [input, cents] of [
    ["4850", 485000],
    ["$4,850.25", 485025],
    ["USD 12500.5", 1250050],
    ["$99", 9900],
  ])
    assert.equal(notes.parseQuoteAmountToCents(input), cents);
  for (const input of [
    "-4850",
    "$4,000-$5,000",
    "4k",
    "3,50",
    "1e4",
    "0",
    "99999999999999999999",
  ])
    assert.equal(notes.parseQuoteAmountToCents(input), null);
});

test("a scan from a profile attaches notes and an estimate without creating a second lead", async () => {
  const h = harness();
  const first = await h.save({ linkedLeadId: "linked" });
  assert.equal(first.status, 200);
  assert.equal((await first.json()).leadId, "linked");
  const count = h.writes.length;
  assert.equal((await h.save({ linkedLeadId: "linked" })).status, 200);
  assert.equal(h.writes.length, count);
  assert.ok(!h.writes.some((x) => ["lead", "customer"].includes(x.type)));
  assert.deepEqual(h.pushes, []);
  assert.equal(h.writes.find((x) => x.type === "note").data.leadId, "linked");
  assert.equal(
    h.writes.find((x) => x.type === "estimate").data.leadId,
    "linked",
  );
  assert.equal(
    h.writes.find((x) => x.type === "leadStats").data.estimateCount.increment,
    1,
  );
});
test("a forbidden, stale or cross-workspace lead cannot become a new lead through scanning", async () => {
  for (const [linkedLeadId, denied, expected] of [
    ["other", false, 422],
    ["linked", true, 403],
    ["", false, 400],
  ]) {
    const h = harness({ denied });
    assert.equal(
      (await h.save({ linkedLeadId, mode: "lead" })).status,
      expected,
    );
    assert.equal(h.writes.length, 0);
  }
  assert.equal((await harness().save({ quote: "999999999" })).status, 422);
});

test("phone-free scans save separate leads and drafts without matching a blank number, including on retries", async () => {
  const h = harness({ customerMatches: [{ id: "unrelated" }, { id: "also-unrelated" }] });
  for (const [index, input] of [
    { mode: "lead", phone: "" },
    { mode: "estimate", phone: "   " },
    { mode: "lead", phone: null },
    { mode: "estimate", omitPhone: true },
  ].entries()) {
    const request = { ...input, key: "scan-" + index };
    const response = await h.save(request);
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.customerId, "customer-" + (index + 1));
    assert.equal(result.leadId, "lead-" + (index + 1));
    assert.equal(Boolean(result.estimateId), input.mode === "estimate");
    const count = h.writes.length;
    assert.deepEqual(await (await h.save(request)).json(), result);
    assert.equal(h.writes.length, count);
  }
  assert.deepEqual(h.customerLookup, []);
  assert.equal(h.pushes.length, 4);
  const contactWrites = h.writes.filter(row => ["lead", "customer"].includes(row.type));
  assert.equal(contactWrites.length, 8);
  for (const { data } of contactWrites) assert.equal(data.phoneE164, null);
  const drafts = h.writes.filter(row => row.type === "lead" && row.data.invoiceDraftText);
  assert.equal(drafts.length, 2);
  for (const { data } of drafts) {
    assert.match(data.invoiceDraftText, /Sample Customer/);
    assert.doesNotMatch(data.invoiceDraftText, /Phone:|null|undefined/);
  }
});

test("an explicitly linked profile with no phone can receive reviewed notes without an automatic match", async () => {
  const h = harness();
  const result = await h.save({ linkedLeadId: "linked", phone: null });
  assert.equal(result.status, 200);
  assert.equal((await result.json()).leadId, "linked");
  assert.deepEqual(h.customerLookup, []);
  assert.deepEqual(h.pushes, []);
  assert.equal(h.writes.some(row => ["customer", "lead"].includes(row.type)), false);
  assert.equal((await harness().save({ linkedLeadId: "other", phone: null })).status, 422);
});

test("a nonblank malformed phone or missing customer name never saves a scan", async () => {
  const h = harness();
  for (const phone of [false, 0, 2535550123, {}, [], "12", "abc2535550123", "++12535550123"]) {
    assert.equal((await h.save({ phone })).status, 400);
  }
  assert.equal((await h.save({ phone: "", customerName: " " })).status, 400);
  assert.equal((await h.save({ phone: "", quote: "" })).status, 422);
  assert.equal(h.writes.length, 0);
  assert.equal(h.receipts.size, 0);
  assert.equal(h.pushes.length, 0);
  assert.deepEqual(h.customerLookup, []);
  assert.equal(notes.parseFieldNotesPhone("(253) 555-0123"), "+12535550123");
});
