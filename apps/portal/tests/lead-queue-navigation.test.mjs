import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { leadQueueReturnHref } from "../lib/lead-queue-navigation.ts";

const scope = { orgId: "endeavor-fixture", mobile: true };

test("Back to Leads keeps queue filters and page while pinning the active workspace", () => {
  const value = "/app/jobs?lane=spam&openOnly=0&q=demo+buyer&page=3&due=1&mine=1&orgId=other&mobile=0&saved=spam-blocked";
  const href = new URL(leadQueueReturnHref(value, scope), "https://example.test");
  assert.equal(href.pathname, "/app/jobs");
  assert.deepEqual(Object.fromEntries(href.searchParams), {
    openOnly: "0", lane: "spam", q: "demo buyer", page: "3", due: "1", mine: "1", orgId: "endeavor-fixture", mobile: "1",
  });
});

test("a direct lead link and unsupported return targets fall back to the scoped lead queue", () => {
  for (const value of [undefined, ["/app/jobs"], "//wrong.test/app/jobs?page=4", "https://wrong.test/app/jobs?page=4", "/app/jobs/../inbox", "/app/jobs/42", "/app/jobs#?page=4"]) {
    assert.equal(leadQueueReturnHref(value, scope), "/app/jobs?orgId=endeavor-fixture&mobile=1");
  }
});

test("lead header has a real back link and keeps secondary actions out of the default view", () => {
  const page = readFileSync(new URL("../app/app/jobs/[jobId]/page.tsx", import.meta.url), "utf8");
  const queue = readFileSync(new URL("../app/app/jobs/page.tsx", import.meta.url), "utf8");
  assert.match(queue, /buildJobsHref\(\{ page: String\(pageResults.page\) \}\)/);
  assert.match(page, /<a href=\{backHref\} className="table-link compact-lead-back">/);
  assert.match(page, /fromLeads=\$\{encodeURIComponent\(backHref\)\}/);
  const more = page.slice(page.indexOf('<details className="compact-lead-more"'), page.indexOf("</details>", page.indexOf('<details className="compact-lead-more"')));
  for (const match of [/JobFieldActions/, /JobStatusControls/, /blockSpamLeadAction/, /DeleteLeadDialog/]) assert.match(more, match);
  assert.doesNotMatch(page, /job-detail-mobile-sticky-actions|Open Messages/);
  assert.ok(page.indexOf("<h2>Lead details</h2>") < page.indexOf("<h2>Next Step</h2>"));
});

test("paging a message thread keeps the same sanitized Back to Leads destination", () => {
  const page = readFileSync(new URL("../app/app/jobs/[jobId]/page.tsx", import.meta.url), "utf8");
  assert.match(page, /page > 1 \? appendQuery\(detailHref\("messages"\), "messagePage", String\(page\)\) : detailHref\("messages"\)/);
});
