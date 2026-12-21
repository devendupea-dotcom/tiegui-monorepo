import assert from "node:assert/strict";
import test from "node:test";
import { canSetUpLegacyProfile, readLegacyProfile } from "../lib/legacy-workspace-profile.ts";

const actor = { orgId: "legacy-united", internalUser: false, calendarAccessRole: "OWNER" };

const makeForm = (fields = {}) => {
  const form = new FormData();
  for (const [key, value] of Object.entries({
    name: " Taylor Example ", businessName: " Example Construction ",
    phone: "", businessEmail: "", website: "", calendarTimezone: "America/Los_Angeles",
    ...fields,
  })) form.set(key, value);
  return form;
};

test("profile flow is available only to external Legacy United managers", () => {
  assert.ok(canSetUpLegacyProfile(actor));
  assert.ok(canSetUpLegacyProfile({ ...actor, calendarAccessRole: "ADMIN" }));
  for (const change of [
    { internalUser: true }, { orgId: "another-business" }, { orgId: "" },
    { calendarAccessRole: "WORKER" }, { calendarAccessRole: "READ_ONLY" },
  ]) assert.equal(canSetUpLegacyProfile({ ...actor, ...change }), false);
});

test("profile input is normalized, with no permission to set a login identity or send messages", () => {
  const { data } = readLegacyProfile(makeForm({
    businessEmail: "hello@example.com", phone: "(206) 555-0100", website: "https://example.com",
    orgId: "another-business", role: "ADMIN", smsEnabled: "true", loginEmail: "bogus@example.com",
  }));
  assert.deepEqual(data, {
    name: "Taylor Example", businessName: "Example Construction",
    phone: "(206) 555-0100", email: "hello@example.com", website: "https://example.com/",
    timezone: "America/Los_Angeles",
  });
  assert.equal(readLegacyProfile(makeForm()).data.email, null);
});

test("invalid or tampered fields are rejected without accepting partial settings", () => {
  for (const values of [
    { name: "  " }, { businessName: "x".repeat(141) }, { phone: "call me" },
    { businessEmail: "not-an-address" }, { website: "javascript:alert(1)" },
    { website: "https://user:password@example.com" }, { calendarTimezone: "" },
    { calendarTimezone: "Mars/Olympus" }, { name: new Blob(["file"]) },
  ]) assert.equal(typeof readLegacyProfile(makeForm(values)).error, "string");
});
