import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(`../app/${path}`, import.meta.url), "utf8");

test("Today keeps a single actionable queue, the next stop and safe directions", () => {
  const markup = read("app/owner-today-view.tsx");
  const attention = markup.indexOf('id="today-attention"');
  const schedule = markup.indexOf('id="today-schedule"');
  assert.ok(attention >= 0 && schedule > attention);
  assert.match(markup, /id="today-payments"/);
  assert.match(markup, /task\.actionHref\.startsWith\("tel:"\)/);
  assert.match(markup, /buildDirectionsHref\(visit\.address\)/);
  assert.match(markup, /href=\{directions\}[^>]*referrerPolicy="no-referrer"/);
  assert.doesNotMatch(markup, /<(?:iframe|img)\b/);
  assert.match(markup, /splitTodayVisits\(jobs\)/);
  assert.match(markup, /<VisitCard visit=\{next\}/);
  assert.match(markup, /rest\.map\(visit/);
});

test("lead lanes keep native navigation and customer search keeps workspace context", () => {
  const leads = read("app/jobs/page.tsx");
  assert.match(leads, /aria-current=\{lane === "spam" \? "page" : undefined\}/);
  assert.match(leads, /method="get"\s+action="\/app\/jobs"/);
  assert.match(leads, /className="lead-workspace-tools lead-queue-filters"/);
  const customers = read("app/customers/page.tsx");
  assert.match(customers, /<input type="search" aria-label=\{es \? "Buscar clientes" : "Search customers"\} name="q"/);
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
  assert.match(jobs, /const overviewHref = leadDetailHref\(job\.id, handoffs \? "contact" : "overview"\)/);
  assert.match(jobs, /messagesHref: leadDetailHref\(job\.id, "messages"\)/);
  assert.match(jobs, /const leadDetailHref = [^\n]+\n\s+scopedHref\(/);
  assert.match(detail, /const navigationContext = \{ orgId: scope\.orgId/);
  assert.match(detail, /const backHref = leadQueueReturnHref\(searchParams\?\.fromLeads, navigationContext\)/);
  assert.match(detail, /const photosHref = detailHref\("photos"\)/);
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

test("Today shortcuts precede both lists, with accessible tools and phone-sized targets", () => {
  const today = read("app/owner-today-view.tsx");
  const actions = read("app/today-actions.tsx");
  assert.ok(today.includes("<TodayActions") && today.indexOf("<TodayActions") < today.indexOf('className="day-columns"'));
  assert.match(actions, /aria-expanded=\{expanded\} aria-controls=\{id\}/);
  assert.match(actions, /QUICK_ADD_LEAD_EVENT,[^\n]*trigger: event.currentTarget/);
  assert.match(actions, /href=\{href\} prefetch=\{false\}/);
  assert.match(actions, /href=\{tool.href\} prefetch=\{false\}/);
  const css = read("app/today-actions.module.css");
  assert.match(css, /\.grid \.tile, \.tools a \{[^}]*min-height: 70px/);
  assert.match(css, /\.tools a \{[^}]*min-height: 46px/);
  assert.match(css, /:focus-visible \{\s*outline: 2px solid/);
  assert.match(css, /--accent: var\(--daily-accent/);
});

test("Today lighting respects the personal accent, forced colors and reduced motion", () => {
  const css = read("app/today-actions.module.css");
  const glass = read("daily-glass.css");
  assert.match(read("layout.tsx"), /import "\.\/daily-glass\.css"/);
  assert.match(glass, /--glass-light: var\(--personal-accent/);
  assert.match(glass, /forced-colors: none[\s\S]*\[data-quick-action\], \[data-quick-tool\]/);
  assert.match(glass, /background-image:\s*radial-gradient[\s\S]*linear-gradient/);
  assert.match(glass, /box-shadow:[^;]+var\(--halo, 20%\)/);
  assert.match(css, /--wash: 17%;\s*--halo: 28%;\s*--rim: 50%/);
  assert.match(css, /prefers-reduced-motion: reduce[\s\S]*transition: none/);
  assert.match(css, /forced-colors: active[\s\S]*box-shadow: none/);
});

test("closing a lead dialog launched from HQ clears its query without a second navigation", () => {
  const button = read("app/quick-add-lead-button.tsx");
  const close = button.slice(button.indexOf("function clearQuickAddParams()"), button.indexOf("function primeFromQuery()"));
  assert.match(close, /new URL\(window.location.href\)/);
  assert.match(close, /"quickAdd", "quickStart", "quickDuration", "quickWorkerId"/);
  assert.match(close, /window.history.replaceState/);
  assert.doesNotMatch(close, /router\.(replace|push)/);
});

test("desktop lead pipeline pairs five sized columns with five scoped headers", () => {
  const jobs = read("app/jobs/page.tsx");
  const start = jobs.indexOf('<table className="data-table lead-table">');
  const end = jobs.indexOf("</table>", start);
  assert.ok(start >= 0 && end > start);
  const table = jobs.slice(start, end);
  assert.equal([...table.matchAll(/<col className=/g)].length, 5);
  assert.equal([...table.matchAll(/<th scope="col">/g)].length, 5);
  assert.equal([...table.matchAll(/<td(?:\s|>)/g)].length, 5);
  assert.match(table, /className="lead-table-service muted"[\s\S]*job\.workTypeLabel[\s\S]*job\.locationLabel/);
  assert.equal([...table.matchAll(/className="btn secondary lead-table-action"\s+href=\{job\.workflowAction\.href\}/g)].length, 2);

  const css = read("workspace-design.css");
  const columns = [...css.matchAll(/\.lead-table-[a-z]+-col \{ width: (\d+)%; \}/g)];
  assert.equal(columns.reduce((sum, col) => sum + Number(col[1]), 0), 100);
  assert.match(css, /\.portal-shell \.lead-table \{\s*table-layout: fixed/);
  assert.match(css, /@container lead-results \(max-width: 48rem\) \{\s*\.lead-workspace-results \.lead-table-wrap \{ display: none; \}\s*\.lead-workspace-results \.mobile-list-cards\.lead-queue-list \{ display: grid/);
});

test("desktop lead actions are compact glass without shrinking touch or losing keyboard focus", () => {
  const css = read("workspace-design.css");
  const skin = css.match(/\.portal-shell \.lead-table \.lead-table-action \{([^}]+)\}/)?.[1];
  assert.ok(skin);
  assert.match(skin, /min-height: 32px/);
  assert.match(skin, /border-radius: 999px/);
  assert.match(skin, /radial-gradient.+--lead-glass-glint/);
  assert.match(skin, /linear-gradient[\s\S]+--lead-glass-tint/);
  assert.match(skin, /color: var\(--lead-glass-ink\)/);
  assert.match(css, /:root\[data-theme="dark"\][^{}]+lead-table-action\s*\{\s*--lead-glass-ink: #f7fbff/);
  assert.match(css, /@media \(any-pointer: coarse\) \{\s*\.portal-shell \.lead-table \.lead-table-action \{ min-height: 44px/);
  assert.match(css, /\.lead-table-action:focus-visible \{\s*outline: 2px solid/);
  assert.match(css, /@media \(forced-colors: active\) \{\s*\.portal-shell \.lead-table \.lead-table-action \{[\s\S]*color: ButtonText/);
});

test("Ocean's lead action uses a blue fade with contrast throughout the glossy fill", () => {
  const css = read("workspace-design.css");
  const ocean = css.match(/:root \.portal-shell\[data-workspace-accent="ocean"\] \.lead-table \.lead-table-action \{([^}]+)\}/)?.[1];
  assert.ok(ocean);
  const hex = (part) => ocean.match(new RegExp(`--lead-glass-${part}: #([a-f\\d]+);`))[1].match(/../g).map((byte) => parseInt(byte, 16));
  const luma = (rgb) => rgb.slice(0, 3).map((channel) => {
    const x = channel / 255;
    return x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4;
  }).reduce((sum, channel, index) => sum + channel * [.2126, .7152, .0722][index], 0);
  const glint = hex("glint");
  const alpha = glint[3] / 255;
  const stops = ["top", "mid", "tint"].map(hex);
  assert.ok(luma(stops[0]) < luma(stops[1]) && luma(stops[1]) < luma(stops[2]));
  for (const stop of stops) {
    const worstCase = stop.map((channel, index) => channel * (1 - alpha) + glint[index] * alpha);
    assert.ok((luma(hex("ink")) + .05) / (luma(worstCase) + .05) >= 4.5);
  }
});

test("Today exposes a single Create button before either list and respects read-only roles", () => {
  const view = read("app/owner-today-view.tsx");
  assert.equal(view.match(/<DailyCreateButton\b/g)?.length, 1);
  assert.ok(view.indexOf("<DailyCreateButton") < view.indexOf('id="today-attention"'));
  assert.match(view, /createOrgId && <DailyCreateButton orgId=\{createOrgId\}/);
  const worker = read("app/worker-ops-dashboard.tsx");
  assert.match(worker, /viewer\.calendarAccessRole === "WORKER" && !isEndeavorPortal\(scope.orgId\)/);
  assert.match(worker, /createOrgId=\{canCreate \? scope\.orgId : undefined\}/);
  assert.match(worker, /buildWorkspaceHref\(path, \{ orgId: scope\.orgId, mobile \}\)/);
});

test("Today shortcuts keep workspace scope and open the existing estimate and scanner entry points", async () => {
  const owner = read("app/owner-command-center.tsx");
  assert.match(owner, /buildWorkspaceHref\(path, \{ orgId: scope\.orgId, mobile \}\)/);
  const { createPaths } = await import("../lib/today-actions.ts");
  assert.equal(createPaths.estimate, "/app/estimates?create=1");
  assert.equal(createPaths.fieldNotes, "/app/field-notes");
  const { buildWorkspaceHref } = await import("../lib/workspace-tools.ts");
  const context = { orgId: "fixture org", mobile: true };
  assert.equal(buildWorkspaceHref("/app/estimates?create=1", context), "/app/estimates?create=1&orgId=fixture+org&mobile=1");
  assert.equal(buildWorkspaceHref("/app/field-notes", context), "/app/field-notes?orgId=fixture+org&mobile=1");
  assert.match(read("app/estimates/page.tsx"), /const initialCreate = getParam\(searchParams\?\.create\) === "1"/);
  assert.match(read("app/field-notes/field-notes-scanner.tsx"), /capture=\{camera \? "environment" : undefined\}/);
});

test("Mobile Today exposes remaining actionable rows through one accessible disclosure", () => {
  const css = read("app/today.css");
  assert.match(css, /@media \(max-width: 760px\) \{[\s\S]*\.day-columns \{ grid-template-columns: minmax\(0,1fr\)/);
  assert.match(css, /button\[aria-expanded="false"\] \+ div \{ display: none/);
  assert.match(css, /\.day-disclosure > button \{[^}]*min-height: 44px/);
  const disclosure = read("app/daily-today-disclosure.tsx");
  assert.match(disclosure, /aria-expanded=\{open\} aria-controls=\{id\}/);
  assert.match(disclosure, /<div id=\{id\}>\{children\}<\/div>/);
});

test("Endeavor owners can reach all four quick actions in their current workspace and phone layout", () => {
  const desk = read("app/builder/endeavor-desk.tsx");
  assert.match(read("app/page.tsx"), /redirect\(buildWorkspaceHref\(destination, \{ orgId: scope.orgId, mobile:/);
  assert.match(desk, /buildWorkspaceHref\(path, \{ orgId, mobile \}\)/);
  assert.match(desk, /href=\{scoped\(item\.href\)\}/);
  assert.match(desk, /<TodayActions key=\{orgId\} mobile=\{mobile\} workspace=/);
  assert.match(desk, /endeavor: true, role: viewerRole/);
  assert.match(read("app/builder/page.tsx"), /<EndeavorDesk viewerRole=\{viewer.calendarAccessRole\}/);
});

test("HQ Today uses the selected command center on desktop and the legacy mobile route", () => {
  const home = read("app/page.tsx");
  const legacy = read("app/today/page.tsx");
  assert.doesNotMatch(home + legacy, /redirect\([^;]*\/app\/calendar/);
  assert.match(home, /if \(viewer.internalUser \|\| viewer.calendarAccessRole === "OWNER"[^]*return <OwnerCommandCenter scope=\{scope\}/);
  assert.match(home, /!viewer.internalUser && isEndeavorPortal\(scope.orgId\)/);
  assert.match(legacy, /if \(!mobileMode \|\| scope.internalUser\) \{\s*redirect\(buildWorkspaceHref\("\/app", \{ orgId: scope.orgId, mobile: mobileMode \}\)\)/);
});

test("field note scan, save and record link stay in the selected client workspace", () => {
  const scanner = read("app/field-notes/field-notes-scanner.tsx");
  assert.match(scanner, /formData.set\("orgId", orgId\)/);
  assert.match(scanner, /JSON.stringify\(\{\s*orgId,\s*mode,/);
  assert.doesNotMatch(scanner, /if \(internalUser\) \{\s*formData.set/);
  assert.match(scanner, /buildWorkspaceHref\(payload.redirectTo, \{ orgId, mobile \}\)/);
});

test("installed Today shares the Daily list while its detailed work queue stays reachable", () => {
  const nativeToday = read("app/today/page.tsx");
  assert.match(nativeToday, /mobileMode && getParam\(searchParams\?\.view\) !== "queue"[^]*<AppHomePage searchParams=\{props\.searchParams\}/);
  assert.match(nativeToday, /daily-work-queue/);
  assert.match(nativeToday, /Quotes to follow up/);
  for (const page of ["app/owner-command-center.tsx", "app/worker-ops-dashboard.tsx"]) {
    assert.match(read(page), /href\("\/app\/today\?view=queue"\)/);
  }
});
