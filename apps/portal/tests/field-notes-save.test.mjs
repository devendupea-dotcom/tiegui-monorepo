import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import * as notes from "../lib/field-notes.ts";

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
        return { id: "customer-1" };
      },
    },
    lead: {
      create: async (input) => {
        write("lead", input.data);
        return { id: "lead-1", orgId: "org-1", customerId: input.data.customerId };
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
    prisma: db,
    AppApiError,
    NextResponse: { json: (body, init) => Response.json(body, init) },
    normalizeE164: (value) => (value === "2535550123" ? "+12535550123" : null),
    requireAppApiActor: async () => ({ id: "actor-1", internalUser: internal }),
    resolveActorOrgId: async () => "org-1",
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
    receipts,
    customerLookup,
    async save({
      mode = "estimate",
      quote = "4850",
      phone = "2535550123",
      key = "scan-1",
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
            phone,
            data: {
              customer_name: "Sample Customer",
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
  assert.equal(h.writes.some((row) => row.type === "customer"), false);
});
test("internal estimate redirects preserve organization context", async () => {
  assert.equal(
    (await (await harness({ internal: true }).save()).json()).redirectTo,
    "/app/estimates/estimate-1?orgId=org-1",
  );
});
test("estimate errors do not report success, while analytics failures do not invalidate a committed save", async () => {
  assert.equal((await harness({ failEstimate: true }).save()).status, 500);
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
