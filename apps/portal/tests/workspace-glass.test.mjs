import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(`../app/${path}`, import.meta.url), "utf8");

test("Today presents its next action before metrics in reading and keyboard order", () => {
  const markup = read("app/owner-today-view.tsx");
  assert.ok(markup.indexOf("workspace-glass-feature") < markup.indexOf('className="today-overview"'));
  for (const section of ["attention", "schedule", "payments"]) {
    assert.ok(markup.includes(`href="#today-${section}"`));
    assert.ok(markup.includes(`id="today-${section}"`));
  }
  assert.match(markup, /focus\.actionHref\.startsWith\("tel:"\)/);
  assert.match(markup, /<DirectionsLink address=\{focus\.directionAddress\}/);
});

test("lead lanes keep native navigation and customer search keeps workspace context", () => {
  const leads = read("app/jobs/page.tsx");
  assert.match(leads, /aria-current=\{lane === "spam" \? "page" : undefined\}/);
  assert.match(leads, /method="get"\s+action="\/app\/jobs"/);
  assert.match(leads, /className="lead-workspace-tools lead-queue-filters"/);
  const customers = read("app/customers/page.tsx");
  assert.match(customers, /<input type="search" aria-label="Search customers" name="q"/);
  assert.match(customers, /<input type="hidden" name="orgId" value=\{scope\.orgId\}/);
  assert.match(customers, /customerDirectoryWhere\(\{ orgId: scope\.orgId, workerId:/);
  assert.match(customers, /href=\{customerPath\(.*encodeURIComponent\(customer\.id\)/);
});

test("glass is scoped to the signed-in workspace and never changes scrolling or button legibility", () => {
  const css = read("workspace-glass.css");
  assert.match(read("layout.tsx"), /import "\.\/workspace-accent-coherence\.css";\s*import "\.\/workspace-glass\.css";/);
  assert.doesNotMatch(css, /(?:position:\s*(?:fixed|sticky)|overflow-y:|backdrop-filter:|data-workspace-accent=)/);
  assert.match(css, /\.workspace-glass-tabs > \.btn:is\(\[aria-current="page"\], \[aria-pressed="true"\]\)/);
  assert.match(css, /\.lead-queue-actions \.btn\.primary:not\(:disabled, \[aria-disabled="true"\]\)[^{]+\{[^}]+color: var\(--foreground\)/);
  assert.match(css, /@media \(forced-colors: active\)/);
});

test("phone preview mode never hides the only navigation or add-lead dock", () => {
  const css = read("globals.css");
  assert.doesNotMatch(css, /html\[data-mobile-mode="1"\] \.mobile-action-bar\s*\{/);
  assert.doesNotMatch(css, /html\[data-mobile-mode="1"\] \.portal-sidebar\s*\{/);
  const jobs = read("app/jobs/page.tsx");
  assert.match(jobs, /mobileMode \? <input type="hidden" name="mobile" value="1"/);
  assert.match(jobs, /mobile: getParam\(searchParams\?\.mobile\) === "1"/);
});


test("lead actions and the saved-lead link retain their validated workspace", () => {
  const jobs = read("app/jobs/page.tsx");
  const detail = read("app/jobs/[jobId]/page.tsx");
  const quickAdd = read("app/quick-add-lead-button.tsx");
  assert.match(jobs, /const overviewHref = scopedHref\(`\/app\/jobs\/\$\{job\.id\}`\)/);
  assert.match(jobs, /messagesHref: scopedHref\(`\/app\/jobs\/\$\{job\.id\}\?tab=messages`\)/);
  assert.match(detail, /const backHref = scopedHref\("\/app\/jobs"\)/);
  assert.match(detail, /const photosHref = scopedHref\(/);
  assert.match(quickAdd, /href: buildWorkspaceHref\(nextPath,\s*\{\s*orgId: resolvedOrgId/);
  assert.match(read("app/owner-command-center.tsx"), /buildWorkspaceHref\(path, \{ orgId: scope\.orgId, mobile \}\)/);
});

test("finance and inbox lists are never loaded using a different default workspace", () => {
  const estimates = read("app/estimates/estimate-manager.tsx");
  const inbox = read("app/inbox/unified-inbox.tsx");
  assert.match(estimates, /params.set\("orgId", orgId\);[\s\S]*fetch\(`\/api\/estimates\?/);
  assert.match(estimates, /body: JSON.stringify\(\s*\{\s*orgId,\s*leadId: initialLeadId/);
  for (const resource of ["conversations", "outbound"]) {
    assert.match(inbox, new RegExp(`params\\.set\\("orgId", orgId\\);[\\s\\S]*fetch\\(\x60/api/inbox/${resource}`));
  }
  assert.match(inbox, /const query = `\?orgId=\$\{encodeURIComponent\(orgId\)\}`;/);
});
