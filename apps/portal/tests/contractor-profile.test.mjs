import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  parsePrintedNotes,
  lineTotalCents,
} from "../lib/printed-field-notes.ts";
import {
  practiceWorkspace,
  sampleReply,
  isPracticeNumber,
} from "../lib/contractor-practice.ts";
import { isScanPhoto } from "../lib/scan-photo.ts";

test("printed notes extract only legible labels and preserve free-form details", () => {
  const { data, rate, quantity, unit } = parsePrintedNotes(
    "Customer: Sam Rivera\nProject: Patio wall\nMaterial: Charcoal block\nQuantity: 24 linear ft\nUnit price: $85.00\nAsk about drainage",
  );
  assert.equal(data.customer_name, "Sam Rivera");
  assert.equal(data.project_type, "Patio wall");
  assert.equal(data.materials[0].name, "Charcoal block");
  assert.equal(rate, 8500);
  assert.equal(unit, "linear ft");
  assert.equal(lineTotalCents(quantity, (rate / 100).toFixed(2)), 204000);
  assert.match(data.scope_of_work, /Ask about drainage/);
  assert.equal(lineTotalCents("1.25", "11.02"), 1378);
});
test("no guessed math on ranges, dimensions, multiple lines or conflicting totals", () => {
  for (const text of [
    "Quantity: 12 x 16 ft",
    "Quantity: 24 ft\nQuantity: 12 ft",
    "Quantity: 10 ft\nQuote: $20",
    "Quantity: 1-2 yards",
  ]) {
    const r = parsePrintedNotes(text + "\nRate: $85.50");
    assert.ok(!r.rate || !r.quantity);
  }
  assert.equal(
    parsePrintedNotes("Total: $234.56").data.quote_amount,
    "$234.56",
  );
  for (const v of ["-1", "0", "$60-80", "37.222", ""])
    assert.equal(lineTotalCents("3", v), null);
});
test("reject bad photos before the upload or browser worker", () => {
  for (const [type, size, ok] of [
    ["image/png", 0, false],
    ["image/jpeg", 260000000, false],
    ["image/webp", 145, true],
    ["image/heic", 1000, true],
    ["text/html", 23, false],
    ["", 215, true],
  ]) {
    assert.equal(isScanPhoto({ name: "scan.jpg", type, size }), ok);
  }
});
test("practice replies use a distinct account, no SMS channel and no delivery code", () => {
  assert.equal(practiceWorkspace.name, "Cascade Outdoor Living Demo");
  assert.equal(isPracticeNumber("+15005550103"), true);
  assert.equal(isPracticeNumber("+12535550111"), false);
  assert.match(sampleReply("Please open the gate"), /driveway/);
  assert.match(sampleReply("The wall costs $2,040."), /materials/);
  assert.match(sampleReply("Monday works"), /way/);
  const source = readFileSync(
    new URL("../app/app/inbox/unified-inbox.tsx", import.meta.url),
    "utf8",
  );
  const handler = source.slice(source.indexOf("async function handleSend()"));
  assert.match(
    handler,
    /if \(practice\)[\s\S]*?sampleReply\(body\)[\s\S]*?return;[\s\S]*?fetch\("\/api\/inbox\/send"/,
  );
  const guard = readFileSync(new URL("../lib/sms.ts", import.meta.url), "utf8");
  assert.match(guard, /practiceWorkspace.licenseNumber/);
  const cron = readFileSync(
    new URL("../app/api/cron/ghost-buster/route.ts", import.meta.url),
    "utf8",
  );
  assert.match(cron, /messagingLaunchMode: "LIVE_SMS"/);
  assert.match(cron, /twilioConfig: \{ is: \{ status: "ACTIVE" \} \}/);
});
