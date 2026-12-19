import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { dynamicParams, generateStaticParams } from "../app/app-icons/[file]/route.ts";

test("TieGui opens the workspace in standalone mode with prebuilt home-screen icons", () => {
  const manifest = JSON.parse(readFileSync(new URL("../public/manifest.webmanifest", import.meta.url), "utf8"));
  assert.equal(manifest.name, "TieGui");
  assert.equal(manifest.short_name, "TieGui");
  assert.equal(manifest.id, "/app");
  assert.equal(manifest.start_url, "/app");
  assert.equal(manifest.scope, "/");
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.theme_color, "#001b14");
  assert.equal(manifest.background_color, manifest.theme_color);
  assert.equal(dynamicParams, false);
  const routes = generateStaticParams().map(({ file }) => "/app-icons/" + file);
  assert.ok(routes.includes("/app-icons/180.png"), "Apple touch icon");
  for (const size of [192, 512]) {
    const icon = manifest.icons.find(({ sizes }) => sizes === `${size}x${size}`);
    assert.equal(icon?.type, "image/png");
    assert.equal(icon.src, `/app-icons/${size}.png`);
    assert.ok(routes.includes(icon.src));
  }
});
