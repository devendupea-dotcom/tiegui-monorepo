import test from "node:test";
import assert from "node:assert/strict";
import {
  buildWorkspaceHref,
  withOrgQuery,
  isWorkspaceNavActive,
  workspaceNavigationContext,
  matchesWorkspaceTool,
} from "../lib/workspace-tools.ts";
import { validateImageUpload } from "../lib/image-upload-validation.ts";

test("tool navigation retains tenant, mobile mode, existing query, and anchor", () => {
  const href = buildWorkspaceHref("/app/calendar?quickAction=schedule#week", {
    orgId: "org with spaces",
    mobile: true,
  });
  const result = new URL(href, "https://example.test");
  assert.equal(result.searchParams.get("orgId"), "org with spaces");
  assert.equal(result.searchParams.get("mobile"), "1");
  assert.equal(result.searchParams.get("quickAction"), "schedule");
  assert.equal(result.hash, "#week");
  assert.equal(
    buildWorkspaceHref("/app/estimates", { orgId: null, mobile: false }),
    "/app/estimates",
  );
});

test("people can discover tools with workflow terms in either language", () => {
  const customers = { id: "jobs", label: "Customers", section: "Daily Ops" };
  const notes = {
    id: "fieldNotes",
    label: "Notas de campo",
    section: "Operaciones",
  };
  assert.equal(matchesWorkspaceTool(customers, "CRM"), true);
  assert.equal(matchesWorkspaceTool(customers, "AI photos"), false);
  assert.equal(matchesWorkspaceTool(notes, "AI photos"), true);
  assert.equal(matchesWorkspaceTool(notes, "  FÓTOS  IA "), true);
  assert.equal(matchesWorkspaceTool(notes, "photos notes"), true);
  assert.equal(matchesWorkspaceTool(notes, "invoice"), false);
  assert.equal(matchesWorkspaceTool(notes, ""), true);
});

test("field note scans reject unsupported and oversized images before inference", () => {
  assert.equal(
    validateImageUpload(
      { type: "image/jpeg", size: 8 * 1024 * 1024 },
      "field-notes",
    ),
    null,
  );
  assert.equal(
    validateImageUpload(
      { type: "image/jpeg", size: 8 * 1024 * 1024 + 1 },
      "field-notes",
    ),
    "size",
  );
  assert.equal(
    validateImageUpload({ type: "image/heic", size: 100 }, "field-notes"),
    "type",
  );
  assert.equal(
    validateImageUpload({ type: "image/png", size: 0 }, "field-notes"),
    "empty",
  );
});

test("job photos accept iPhone formats with the server's separate size limit", () => {
  assert.equal(
    validateImageUpload(
      { type: "image/heic", size: 12 * 1024 * 1024 },
      "job-photo",
    ),
    null,
  );
  assert.equal(
    validateImageUpload({ type: "image/heif", size: 100 }, "job-photo"),
    null,
  );
  assert.equal(
    validateImageUpload(
      { type: "image/png", size: 12 * 1024 * 1024 + 1 },
      "job-photo",
    ),
    "size",
  );
  assert.equal(
    validateImageUpload({ type: "image/svg+xml", size: 100 }, "job-photo"),
    "type",
  );
});

test("workspace links retain only the selected workspace and mobile mode", () => {
  const params = new URLSearchParams("orgId=selected&mobile=1&quickAdd=1&q=discard");
  const context = workspaceNavigationContext(params, "default");
  assert.deepEqual(context, {orgId: "selected", mobile: true});
  assert.equal(buildWorkspaceHref("/app/settings", context), "/app/settings?orgId=selected&mobile=1");
  assert.equal(buildWorkspaceHref("/app/calendar?quickAction=block", context), "/app/calendar?quickAction=block&orgId=selected&mobile=1");
  assert.deepEqual(workspaceNavigationContext(new URLSearchParams("orgId=+&mobile=0"), "default"), {orgId: "default", mobile: false});
  assert.deepEqual(workspaceNavigationContext(new URLSearchParams()), {orgId: null, mobile: false});
});

test("Today and Leads aliases point to the right active navigation without stealing job records", () => {
  assert.equal(isWorkspaceNavActive("/app", "/app/today"), true);
  assert.equal(isWorkspaceNavActive("/app", "/app/customers"), false);
  assert.equal(isWorkspaceNavActive("/app/jobs", "/app/leads/demo-lead"), true);
  assert.equal(isWorkspaceNavActive("/app/jobs", "/app/jobs/deleted"), true);
  assert.equal(isWorkspaceNavActive("/app/jobs", "/app/jobs/records/demo-job"), false);
  assert.equal(isWorkspaceNavActive("/app/jobs/records", "/app/jobs/records/demo-job"), true);
  assert.equal(isWorkspaceNavActive("/app/jobs/records", "/app/jobs"), false);
});

test("client and internal links preserve the selected organization through filters and redirects", () => {
  for (const internal of [false, true]) {
    const target = withOrgQuery("/app/settings?orgId=stale&teamPage=2#settings-team-management", "Maple & Co", internal);
    const url = new URL(target, "https://example.test");
    assert.deepEqual(url.searchParams.getAll("orgId"), ["Maple & Co"]);
    assert.equal(url.searchParams.get("teamPage"), "2");
    assert.equal(url.hash, "#settings-team-management");
    assert.equal(withOrgQuery("/app/analytics/ads", "maple", internal), "/app/analytics/ads?orgId=maple");
  }
});
