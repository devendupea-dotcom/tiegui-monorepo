import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { runInNewContext } from "node:vm";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const read = name => readFileSync(new URL("../" + name, import.meta.url), "utf8");

function load(fileName, modules = {}) {
  const { outputText } = ts.transpileModule(read(fileName), {
    fileName, compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  const exports = {};
  runInNewContext(outputText, { exports, URL, URLSearchParams, require: name => modules[name] ?? {} });
  return exports;
}

const viewer = load("app/app/_lib/portal-viewer.ts", {
  "@/lib/app-api-permissions": load("lib/app-api-permissions.ts"),
});

test("Quick Add follows the selected role and the selected organization's worker policy", () => {
  for (const allowWorkerLeadCreate of [false, true]) {
    const allowed = (calendarAccessRole, internalUser = false) =>
      viewer.canShowQuickAdd({ calendarAccessRole, internalUser }, { allowWorkerLeadCreate });
    assert.equal(allowed("OWNER"), true);
    assert.equal(allowed("ADMIN"), true);
    assert.equal(allowed("READ_ONLY", true), true);
    assert.equal(allowed("WORKER"), allowWorkerLeadCreate);
    assert.equal(allowed("READ_ONLY"), false);
  }
});

test("Inbox passes the worker lead setting independently of permission to manage existing threads", async () => {
  let allowWorkerLeadCreate = false;
  const { default: page } = load("app/app/inbox/page.tsx", {
    "react/jsx-runtime": { jsx: (_, props) => props },
    "../_lib/portal-scope": {
      getParam: value => value ?? "",
      resolveAppScope: async () => ({ orgId: "selected", onboardingComplete: true, allowWorkerLeadCreate }),
    },
    "../_lib/portal-viewer": { ...viewer, requireAppPageViewer: async () => ({ internalUser: false, calendarAccessRole: "WORKER" }) },
    "@/lib/prisma": { prisma: { organization: { findUnique: async () => ({ messagingLaunchMode: "NO_SMS" }) } } },
    "@/lib/twilio-readiness": { resolveTwilioMessagingReadiness: () => ({ code: "OFF" }) },
    "@/lib/endeavor-callback-policy": { allowsEndeavorCallback: () => false },
    "@/lib/endeavor-demo": { hasEndeavorInboxDemo: () => false },
  });
  for (allowWorkerLeadCreate of [false, true]) {
    const props = await page({ searchParams: { orgId: "selected", mobile: "1" } });
    assert.equal(props.channels.viewer.calendarAccessRole, "WORKER");
    assert.equal(props.channels.mobile, true);
    assert.equal(props.endeavorCallbackReplies, false);
    assert.equal(props.canComposeMessages, false);
    assert.equal(props.canManage, true);
    assert.equal(props.canAddLead, allowWorkerLeadCreate);
  }
});

test("lead shortcuts are guarded without removing normal calendar scheduling", () => {
  const calendar = read("app/app/calendar/premium-job-calendar.tsx");
  assert.equal(calendar.match(/\{canAddLead && \(\s*<button\b/g)?.length, 3);
  assert.match(calendar, /if \(!canAddLead\) \{\s*openNewEvent\(\{ dateKey: input.dateKey, minute: input.startMinute, durationMinutes: input.durationMinutes \}\);\s*return;/);
  assert.match(calendar, /params.set\("quickAdd", "1"\)/);
  assert.match(read("app/app/today/page.tsx"), /canShowQuickAdd\(viewer, scope\) && \(\s*<Link [^>]*href=\{addLeadHref\}/);
  assert.match(read("app/app/customers/page.tsx"), /canShowQuickAdd\(viewer, scope\) && \(\s*<Link [^>]*quickAdd: "1"/);
  assert.match(read("app/app/inbox/unified-inbox.tsx"), /canAddLead && \(\s*<Link [^>]*quickAdd=1/);
  assert.equal(read("app/app/jobs/page.tsx").match(/canAddLead && \(\s*<Link [^>]*quickAdd/g)?.length, 3);
});

test("calendar access during setup still requires workspace membership and leaves other setup redirects intact", async () => {
  const actor = { internalUser: false };
  const { resolveAppScope } = load("app/app/_lib/portal-scope.ts", {
    "next/navigation": { redirect: path => { throw new Error("redirect " + path); } },
    "@/lib/workspace-tools": { withOrgQuery: path => path },
    "@/lib/app-api-permissions": {
      AppApiError: class extends Error {},
      requireAppApiActor: async () => actor,
      resolveActorOrgId: async ({ requestedOrgId }) => {
        if (requestedOrgId !== "allowed") throw new Error("membership required");
        return requestedOrgId;
      },
    },
    "@/lib/prisma": { prisma: { organization: { findUnique: async () => ({
      id: "allowed", onboardingCompletedAt: null, onboardingSkippedAt: null,
    }) } } },
  });
  const calendar = { nextPath: "/app/calendar", requestedOrgId: "allowed" };
  const scope = await resolveAppScope(calendar);
  assert.equal(scope.orgId, "allowed");
  assert.equal(scope.onboardingComplete, false);
  await assert.rejects(resolveAppScope({ ...calendar, requestedOrgId: "other" }), /membership required/);
  for (const nextPath of ["/app", "/app/jobs", "/app/calendar-other"]) {
    await assert.rejects(resolveAppScope({ ...calendar, nextPath }), /redirect \/app\/onboarding\?step=1/);
  }
});

test("a workspace without leads renders the calendar even before setup, including for a read-only viewer", async () => {
  const Calendar = () => {};
  const { default: page } = load("app/app/calendar/page.tsx", {
    "react/jsx-runtime": { jsx: (type, props) => ({ type, props }) },
    "../_lib/portal-scope": {
      getParam: value => value ?? "",
      resolveAppScope: async () => ({ orgId: "empty", onboardingComplete: false }),
    },
    "../_lib/portal-viewer": { ...viewer, requireAppPageViewer: async () => ({ id: "reader", internalUser: false, calendarAccessRole: "READ_ONLY" }) },
    "@/lib/calendar/availability": { getOrgCalendarSettings: async () => ({ calendarTimezone: "America/Los_Angeles" }) },
    "@/lib/workspace-users": { listWorkspaceUsers: async () => [], sortWorkspaceUsersByUserRoleThenLabel: users => users },
    "./premium-job-calendar": { default: Calendar },
  });
  const result = await page({});
  assert.equal(result.type, Calendar);
  assert.equal(result.props.currentUserCalendarRole, "READ_ONLY");
  assert.equal(result.props.canAddLead, false);
  assert.equal(result.props.quickScheduleLead, null);
});
