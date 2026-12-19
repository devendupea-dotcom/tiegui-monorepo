import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const palettes = readFileSync(new URL("../app/workspace-accent-coherence.css", import.meta.url), "utf8");
const workspace = readFileSync(new URL("../app/workspace-design.css", import.meta.url), "utf8");

function luminance(hex) {
  const channels = hex.slice(1).match(/../g).map((pair) => {
    const value = Number.parseInt(pair, 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}

test("filled workspace buttons have readable ink on every accent, including pressed fills", () => {
  const ink = palettes.match(/--workspace-on-accent:\s*(#[0-9a-f]{6});/i)?.[1];
  assert.ok(ink);
  const accentFills = [...palettes.matchAll(/--selected-accent(?:-dark)?:\s*(#[0-9a-f]{6});/gi)].map((match) => match[1]);
  const ocean = workspace.match(/\[data-workspace-accent="ocean"\]\s*\{([^{}]+)\}/)?.[1];
  assert.ok(ocean);
  accentFills.push(...[...ocean.matchAll(/--personal-accent(?:-hover)?:\s*(#[0-9a-f]{6});/gi)].map((match) => match[1]));
  assert.equal(accentFills.length, 12);
  for (const fill of accentFills) {
    assert.ok((luminance(fill) + 0.05) / (luminance(ink) + 0.05) >= 4.5, fill);
  }
  assert.match(workspace, /\.btn\.primary\s*\{\s*background:\s*var\(--personal-accent\);[^{}]*\bcolor:\s*var\(--workspace-on-accent/);
  for (const suffix of [".btn.primary", ".btn.primary:active"]) {
    const selector = ".lead-queue-actions " + suffix + " {";
    const rules = palettes.split(selector)[1]?.split("}")[0];
    assert.match(rules || "", /background:\s*var\(--brand-gold(?:-hover)?\);/);
    assert.match(rules || "", /color:\s*var\(--workspace-on-accent\);/);
  }
});
