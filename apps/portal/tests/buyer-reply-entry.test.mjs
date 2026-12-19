import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const page = readFileSync(new URL("../app/buyer-project/[token]/page.tsx", import.meta.url), "utf8");

test("buyer reply links reuse a single focusable project update composer", () => {
  assert.match(page, /id="buyer-project-reply"[^>]*tabIndex=\{-1\}/);
  assert.equal((page.match(/<BuyerJourneyForm\b/g) ?? []).length, 1);
  assert.match(page, /endpoint=\{journeyEndpoint\}[\s\S]*currentStage=\{project.currentStage\}/);
  assert.match(page, /project\.buyerNextStep[\s\S]*href="#buyer-project-reply">\s*\{t\("endeavor.buyer.replyToStep"\)\}/);
  assert.equal((page.match(/href="#buyer-project-reply"/g) ?? []).length, 4);
});

test("both buyer locales explain that the reply goes to staff review", () => {
  for (const locale of ["en", "es"]) {
    const { endeavor: { buyer } } = JSON.parse(readFileSync(new URL(`../messages/${locale}.json`, import.meta.url), "utf8"));
    for (const key of ["replyToStep", "replyForReview", "askAboutHome", "askAboutTimeline", "askAboutUpdate"]) {
      assert.ok(buyer[key], `${locale}: ${key}`);
    }
  }
});
