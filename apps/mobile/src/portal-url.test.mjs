import assert from "node:assert/strict";
import test from "node:test";
import { isPortalUrl, portalBaseUrl, portalPageUrl } from "./portal-url.ts";

test("the WebView and photo bridge only trust the configured portal origin", () => {
  const origin = portalBaseUrl("https://portal.example.test/", false);
  assert.equal(portalPageUrl("/app/jobs?mobile=1", origin), origin + "/app/jobs?mobile=1");
  for (const other of ["http://portal.example.test/", "https://sibling.example.test", "https://user@portal.example.test", "file:///tmp", "data:text/plain,test", "//other.example.test", "https://portal.example.test:1234/"]) {
    assert.equal(isPortalUrl(other, origin), false);
    assert.equal(portalPageUrl(other, origin), origin + "/app");
  }
  assert.equal(portalBaseUrl("http://localhost:3001", false), "https://app.tieguisolutions.com");
  assert.equal(portalBaseUrl("http://localhost:3001", true), "http://localhost:3001");
});
