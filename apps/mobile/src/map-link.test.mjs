import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { URL } from "node:url";
import { openMapLink, resolveMapLink } from "./map-link.ts";

const directions = "https://www.google.com/maps/dir/?api=1&destination=34+Example+Ave+%26+5th&travelmode=driving";
const address = "34%20Example%20Ave%20%26%205th";
const google = "comgooglemaps://?q=" + address;
const apple = "maps://?q=" + address;
const geo = "geo:0,0?q=" + address;

async function handoff(platform, original, { probe = () => true, launch = () => {} } = {}) {
  const link = resolveMapLink(original, platform);
  assert.ok(link);
  const probes = [];
  const attempts = [];
  const opened = await openMapLink(link, {
    async canOpenURL(url) {
      probes.push(url);
      return probe(url);
    },
    async openURL(url) {
      attempts.push(url);
      launch(url);
    },
  });
  return { opened, probes, attempts };
}

function unavailable() {
  throw new Error("Unavailable in this environment");
}

test("iOS declares each map scheme it queries and opens Google Maps first", async () => {
  const { expo } = JSON.parse(readFileSync(new URL("../app.json", import.meta.url), "utf8"));
  for (const scheme of ["maps", "comgooglemaps"]) {
    assert.ok(expo.ios.infoPlist.LSApplicationQueriesSchemes.includes(scheme));
  }
  assert.deepEqual(await handoff("ios", directions), { opened: true, probes: [google], attempts: [google] });
});

test("iOS tries Apple Maps if Google Maps is missing, the query rejects or the launch fails", async () => {
  for (const probe of [url => url === apple, url => url === google ? unavailable() : true]) {
    assert.deepEqual(await handoff("ios", directions, { probe }), {
      opened: true, probes: [google, apple], attempts: [apple],
    });
  }
  const result = await handoff("ios", directions, { launch: url => { if (url === google) unavailable(); } });
  assert.deepEqual(result, { opened: true, probes: [google, apple], attempts: [google, apple] });
});

test("Android passes the encoded address once to the geo handler", async () => {
  assert.deepEqual(await handoff("android", directions), { opened: true, probes: [geo], attempts: [geo] });
});

for (const [platform, native] of [["ios", [google, apple]], ["android", [geo]]]) {
  test(platform + " keeps the full Directions URL when native checks reject, fail or find no app", async () => {
    for (const probe of [() => false, unavailable]) {
      assert.deepEqual(await handoff(platform, directions, { probe }), {
        opened: true, probes: native, attempts: [directions],
      });
    }
    const launch = url => { if (url !== directions) unavailable(); };
    assert.deepEqual(await handoff(platform, directions, { launch }), {
      opened: true, probes: native, attempts: [...native, directions],
    });
    assert.deepEqual(await handoff(platform, directions, { launch: unavailable }), {
      opened: false, probes: native, attempts: [...native, directions],
    });
  });

  test(platform + " preserves shortened, opaque, and native URLs without inventing a destination", async () => {
    for (const original of [
      "https://maps.app.goo.gl/example?share=1#here",
      "https://maps.app.goo.gl/example?q=preview",
      "https://www.google.com/maps/@47.5,-122.1,16z",
      "https://maps.apple.com/?ll=not-a-coordinate",
      "https://www.google.com/maps/place/%ZZ",
      "geo:47.5,-122.1",
      "maps://?q=Example",
    ]) {
      assert.deepEqual(await handoff(platform, original), { opened: true, probes: [], attempts: [original] });
    }
  });

  test(platform + " handles coordinates and common map search formats", async () => {
    const point = await handoff(platform, "https://maps.apple.com/?ll=47.5%2C-122.1");
    assert.deepEqual(point.attempts, [platform === "ios" ? "maps://?ll=47.5%2C-122.1" : "geo:47.5,-122.1"]);
    for (const href of [
      "https://maps.google.com/?q=34+Example+Ave+%26+5th",
      "https://maps.apple.com/?daddr=34%20Example%20Ave%20%26%205th",
      "https://www.google.com/maps/place/34+Example+Ave+%26+5th/",
    ]) {
      assert.deepEqual((await handoff(platform, href)).attempts, [native[0]]);
    }
  });
}

test("ordinary pages and other URL schemes are not map handoffs", () => {
  for (const href of [
    "https://portal.example.test/app/jobs?mobile=1",
    "https://maps.google.com.example.test/maps?q=Example",
    "https://www.google.com/mapsomething",
    "https://example@maps.apple.com/?q=Example",
    "javascript:alert(1)",
    "file://maps.google.com/",
    "tiegui://jobs/example",
    "not a url",
  ]) {
    assert.equal(resolveMapLink(href, "ios"), null);
  }
});
