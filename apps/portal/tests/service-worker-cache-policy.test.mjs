import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isPublicBuildAsset, purgeLegacyPortalCaches } from "../lib/service-worker-cache-policy.ts";

const origin = "https://example.test";
test("reconnecting leaves drafts and pending outbox requests in the current page", () => {
  const config = readFileSync(new URL("../next.config.js", import.meta.url), "utf8");
  assert.match(config, /withSerwistInit\(\{[^}]*\breloadOnOnline:\s*false\b/);
  const sync = readFileSync(new URL("../app/offline-sync-bootstrap.tsx", import.meta.url), "utf8");
  assert.match(sync, /addEventListener\("online", runReplay\)/);
});

test("worker precaches same-origin public build assets only", () => {
  for (const url of ["/_next/static/chunks/demo.js", "/_next/static/css/demo.css", "/_next/static/media/demo.woff2"]) {
    assert.equal(isPublicBuildAsset(url, origin), true);
  }
  for (const url of ["/app/customers", "/app/jobs", "/api/calendar/events", "/api/availability", "/estimate/sample", "/_next/data/demo.json", "https://other.test/_next/static/demo.js", "/_next/static/../../app", "http://["]) {
    assert.equal(isPublicBuildAsset(url, origin), false, url);
  }
});

test("activation deletes only the displaced portal caches", async () => {
  const calls = [];
  await purgeLegacyPortalCaches({ delete: async (name) => { calls.push(name); return true; } });
  assert.deepEqual(calls.sort(), ["app-shell-v1", "calendar-data-v1"]);
});

test("worker has no dynamic runtime cache and waits for cleanup during activation", () => {
  const source = readFileSync(new URL("../app/sw.ts", import.meta.url), "utf8");
  assert.doesNotMatch(source, /runtimeCaching|NetworkFirst|StaleWhileRevalidate/);
  assert.match(source, /event\.waitUntil\(purgeLegacyPortalCaches\(self\.caches\)\)/);
  assert.match(source, /precacheEntries: self\.__SW_MANIFEST\.filter/);
});
