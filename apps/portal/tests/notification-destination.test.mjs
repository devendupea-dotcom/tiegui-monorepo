import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { runInNewContext } from "node:vm";
import * as dates from "../lib/calendar/dates.ts";

const require = createRequire(import.meta.url);
const ts = require("typescript");

function load(path, modules) {
  const { outputText } = ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  runInNewContext(outputText, { exports, URL, URLSearchParams, require: name => modules[name] ?? modules.default ?? {} });
  return exports;
}

// The fixture never imports a database client. Require the real query to constrain
// both the source record and any joined record before returning synthetic data.
function fixture({ missing = false, ambiguous = false, zone = "America/Los_Angeles" } = {}) {
  const orgId = "cedar";
  const appointment = {
    id: "visit-1", startAt: new Date("2027-01-11T07:30:00Z"),
    org: { dashboardConfig: zone ? { calendarTimezone: zone } : null },
  };
  const lookups = [];
  function query(name, read) {
    return async ({ where, take }) => {
      lookups.push(name);
      assert.equal(where.orgId, orgId);
      return read(where, take);
    };
  }
  const prisma = {
    lead: { findFirst: query("lead", where => {
      assert.equal(where.deletedAt, null);
      return where.id === "lead-1" && !missing ? { id: where.id } : null;
    }) },
    message: { findFirst: query("message", where => {
      assert.equal(where.direction, "INBOUND");
      assert.equal(where.lead.is.orgId, orgId);
      assert.equal(where.lead.is.deletedAt, null);
      return where.id === "message-1" && !missing ? { leadId: "lead-1" } : null;
    }) },
    calendarHold: { findFirst: query("hold", where => {
      assert.equal(where.status, "CONFIRMED");
      return where.id === "hold-1" && !missing ? { id: where.id } : null;
    }) },
    event: { findMany: query("booking", (where, take) => {
      assert.equal(where.provider, "LOCAL");
      assert.deepEqual(Array.from(where.type.in), ["JOB", "ESTIMATE"]);
      assert.ok(where.status.notIn.includes("CANCELLED"));
      assert.equal(where.OR[0].leadId, null);
      assert.equal(where.OR[1].lead.is.orgId, orgId);
      assert.equal(where.OR[1].lead.is.deletedAt, null);
      assert.equal(take, 2);
      if (where.job) {
        assert.equal(where.job.is.orgId, orgId);
        const source = where.job.is.jobEvents.some;
        assert.equal(source.orgId, orgId);
        if (source.id !== "change-1") return [];
      } else {
        assert.ok(where.id);
      }
      if (missing || (where.id && where.id !== appointment.id)) return [];
      if (!where.id && ambiguous) return [appointment, { ...appointment, id: "visit-2" }];
      return [appointment];
    }) },
  };
  const { notificationDestination } = load("../lib/notification-destination.ts", {
    "./prisma": { prisma }, "./calendar/dates": dates,
  });
  return {
    lookups,
    destination: (kind, eventId, workspace = orgId) => notificationDestination({ kind, eventId, orgId: workspace }),
  };
}

const inbox = "/app/inbox?orgId=cedar";
const calendar = "/app/calendar?orgId=cedar";
const visit = calendar + "&view=day&date=2027-01-10&eventId=visit-1";

test("lead and message alerts open only a current lead in the notification workspace", async () => {
  const { destination } = fixture();
  assert.equal(await destination("lead", "lead-1"), inbox + "&leadId=lead-1");
  assert.equal(await destination("message", "message-1"), inbox + "&leadId=lead-1");
  assert.equal(await destination("message", "lead-1"), inbox);
  const deleted = fixture({ missing: true });
  assert.equal(await deleted.destination("lead", "lead-1"), inbox);
  assert.equal(await deleted.destination("message", "message-1"), inbox);
});

test("all booking publishers resolve the current workspace date instead of stale event timestamps", async () => {
  const { destination } = fixture();
  for (const key of [
    "event:visit-1", "event:visit-1:scheduled:11:22", "event:visit-1:scheduled:11:",
    "event:visit-1:moved:22:33", "event:visit-1:moved:33::55", "event:visit-1:moved:66:77:88",
    "hold:hold-1:event:visit-1", "dispatch:change-1:event:visit-1", "dispatch:change-1",
  ]) assert.equal(await destination("booking", key), visit, key);
  assert.equal(await fixture({ zone: null }).destination("booking", "event:visit-1"), visit);
  assert.equal(await fixture({ zone: "America/New_York" }).destination("booking", "event:visit-1"),
    visit.replace("01-10", "01-11"));
});

test("deleted, unrelated and ambiguous bookings never open a different appointment", async () => {
  const { destination } = fixture({ ambiguous: true });
  assert.equal(await destination("booking", "dispatch:change-1"), calendar);
  assert.equal(await destination("booking", "dispatch:change-1:event:visit-1"), visit);
  assert.equal(await destination("booking", "dispatch:other:event:visit-1"), calendar);
  assert.equal(await destination("booking", "dispatch:change-1:event:deleted"), calendar);
  assert.equal(await destination("booking", "hold:other:event:visit-1"), calendar);
  const deleted = fixture({ missing: true });
  for (const key of ["event:visit-1", "hold:hold-1:event:visit-1", "dispatch:change-1:event:visit-1"]) {
    assert.equal(await deleted.destination("booking", key), calendar);
  }
});

test("malformed alert identifiers cannot create navigation parameters or access records", async () => {
  const { destination, lookups } = fixture();
  for (const key of ["", "hold:missing", "event:visit-1:invalid", "event:visit-1:moved:1:2:3:4",
    "../escape", "https://example.invalid", "dispatch:one&quickAdd=1", "hold:a:event:visit-1#extra"]) {
    assert.equal(await destination("booking", key), calendar);
  }
  for (const invalid of [undefined, null, 42, ["lead-1"], { id: "lead-1" }]) {
    assert.equal(await destination("lead", invalid), inbox);
    assert.equal(await destination("message", invalid), inbox);
  }
  assert.equal(await destination("booking", ["event:visit-1"]), calendar);
  assert.equal(await destination("message", "message-1", null), "/app");
  assert.equal(await destination("lead", "lead-1&context=edit"), inbox);
  assert.equal(await destination("message", "message-1", "other?orgId=cedar"), "/app");
  assert.deepEqual(lookups, []);
});

test("the inbox thread request rechecks the selected org before reading its history", async () => {
  let reads = 0;
  class AppApiError extends Error {
    constructor(message, status) { super(message); this.status = status; }
  }
  const source = "../app/api/inbox/conversations/[leadId]/events/route.ts";
  const common = {
    AppApiError,
    requireAppApiActor: async () => ({ internalUser: true }),
    NextResponse: { json: (_body, init) => init },
    prisma: { lead: { findUnique: async ({ where }) => {
      reads++;
      assert.equal(where.id, "lead-1");
      assert.equal(where.orgId, "selected");
      return null;
    } } },
  };
  const route = load(source, { default: common });
  const response = await route.GET({ url: "https://portal.invalid/events?orgId=selected" },
    { params: Promise.resolve({ leadId: "lead-1" }) });
  assert.equal(reads, 1);
  assert.equal(response.status, 404);
});
