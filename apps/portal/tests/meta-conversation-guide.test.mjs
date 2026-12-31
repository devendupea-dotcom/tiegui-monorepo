import assert from "node:assert/strict";
import test from "node:test";
import { metaConversationGuide } from "../lib/meta-conversation-guide.ts";
const org = {
  id: "builder",
  name: "Endeavor Homes NW",
  legalName: null,
  package: "MANAGED",
  messagingSettings: {
    aiIntakeProfile: {
      publicServicesAnswer: "Home planning.",
      requiredDetails: "Check the lot.",
      businessContext: "Internal notes.",
    },
  },
};
const latest = { kind: "TEXT", body: "What services do you offer?", echo: false };
test("the Endeavor hold prevents public suggestions and preserves only the private checklist", () => {
  assert.deepEqual(metaConversationGuide(org, latest), {
    paused: true,
    approvedAnswer: "",
    checklist: "Check the lot.",
  });
});
test("a verified Endeavor manual reply removes the composer warning but keeps suggestions paused", () => {
  assert.deepEqual(metaConversationGuide(org, latest, "live"), {
    paused: false,
    approvedAnswer: "",
    checklist: "Check the lot.",
  });
  for (const state of ["practice", "disabled", "paused"])
    assert.equal(metaConversationGuide(org, latest, state).paused, true);
  for (const state of ["expired", "unavailable", "uncertain"])
    assert.equal(metaConversationGuide(org, latest, state).approvedAnswer, "");
});
test("social previews use only a matched public answer for the active company", () => {
  const velocity = {
    ...org,
    id: "landscape",
    name: "Velocity Landscapes",
    messagingSettings: {
      aiIntakeProfile: {
        publicServicesAnswer: "Irrigation.",
        requiredDetails: "Check site access.",
        businessContext: "Private details.",
      },
    },
  };
  assert.deepEqual(metaConversationGuide(velocity, latest), {
    paused: false,
    approvedAnswer: "Irrigation.",
    checklist: "Check site access.",
  });
  for (const change of [{ echo: true }, { kind: "DELETED" }, { body: "Can you promise a price?" }]) {
    assert.equal(metaConversationGuide(velocity, { ...latest, ...change }).approvedAnswer, "");
  }
  assert.equal(metaConversationGuide({ ...velocity, package: "PORTAL_ONLY" }, latest).approvedAnswer, "");
});
test("a matched question uses the exact public field, never private notes or an overlong answer", () => {
  const landscape = {
    ...org,
    id: "landscape",
    name: "Velocity Landscapes",
    messagingSettings: {
      aiIntakeProfile: {
        publicServiceAreaAnswer: "Tacoma and Puyallup.",
        publicServicesAnswer: "x".repeat(601),
        schedulingNotes: "Private scheduling instructions.",
        businessContext: "Private details.",
      },
    },
  };
  const answer = (body) => metaConversationGuide(landscape, { ...latest, body }).approvedAnswer;
  assert.equal(answer("¿Qué áreas cubren?"), "Tacoma and Puyallup.");
  assert.equal(answer("What are your hours?"), "");
  assert.equal(answer("What services do you offer?"), "");
  assert.equal(answer("Where do you work? Can you book me today?"), "");
});
