import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { isEndeavorTeamConversationEnabled, parseTeamMessage, unseenTeamMessages } from "../lib/buyer-team-conversation.ts";

const form = (body = "   Talked to the buyer.  ", replyToId = null) => {
  const result = new FormData();
  result.set("message", body);
  result.set("requestId", "c98a0364-ea06-475f-9b09-5013a0f38b00");
  if (replyToId !== null) result.set("replyToId", replyToId);
  return result;
};

test("team messages require nonblank bounded text and a valid request key", () => {
  assert.equal(parseTeamMessage(form())?.body, "Talked to the buyer.");
  assert.equal(parseTeamMessage(form("a".repeat(2000)))?.body.length, 2000);
  assert.equal(parseTeamMessage(form(" \n ")), null);
  assert.equal(parseTeamMessage(form("a".repeat(2001))), null);
  const invalid = form();
  invalid.set("requestId", "invalid");
  assert.equal(parseTeamMessage(invalid), null);
});

test("reply links are accepted as bounded IDs and enforced in the same project by the database", () => {
  assert.equal(parseTeamMessage(form("Thanks", "message-1"))?.replyToId, "message-1");
  assert.equal(parseTeamMessage(form("Thanks", "")), null);
  const sql = readFileSync(new URL("../prisma/migrations/20261214000100_endeavor_team_conversation/migration.sql", import.meta.url), "utf8");
  assert.match(sql, /FOREIGN KEY \("buyerProjectId", "replyToId"\) REFERENCES "BuyerTeamMessage"\("buyerProjectId", "id"\)/);
  assert.match(sql, /PRIMARY KEY \("messageId","staffId"\)/);
});

test("staff never see their own posts as unseen and acknowledgment is personal", () => {
  const records = [
    { authorId: "Bruce", receipts: [] },
    { authorId: "Geoff", receipts: [{ staffId: "Bruce" }] },
    { authorId: "Geoff", receipts: [{ staffId: "Someone else" }] },
  ];
  const matching = staffId => {
    const { authorId, receipts } = unseenTeamMessages(staffId);
    return records.filter(x => x.authorId !== authorId.not && !x.receipts.some(r => r.staffId === receipts.none.staffId));
  };
  assert.deepEqual(matching("Bruce"), [records[2]]);
  assert.deepEqual(matching("Geoff"), [records[0]]);
});

test("the conversation is disabled by default and scoped to the configured Endeavor workspace", () => {
  const restore = new Map(["ENDEAVOR_ORG_ID", "ENDEAVOR_TEAM_CONVERSATION_ENABLED"].map(key => [key, process.env[key]]));
  try {
    process.env.ENDEAVOR_ORG_ID = "endeavor-qa";
    delete process.env.ENDEAVOR_TEAM_CONVERSATION_ENABLED;
    assert.equal(isEndeavorTeamConversationEnabled("endeavor-qa"), false);
    process.env.ENDEAVOR_TEAM_CONVERSATION_ENABLED = "1";
    assert.equal(isEndeavorTeamConversationEnabled("endeavor-qa"), true);
    assert.equal(isEndeavorTeamConversationEnabled("other-org"), false);
  } finally {
    for (const [key,value] of restore) if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
});

test("mutations authenticate the project before writes and only append staff records", () => {
  const source = readFileSync(new URL("../app/app/builder/projects/[projectId]/team-conversation.tsx", import.meta.url), "utf8");
  assert.match(source, /requireAppOrgActor\(path, orgId\)/);
  assert.match(source, /where: \{ id: projectId, orgId, org:/);
  assert.match(source, /where: \{ id: messageId, buyerProjectId: projectId, authorId: \{ not: actor.id \} \}/);
  assert.equal((source.match(/skipDuplicates: true/g) || []).length, 2);
  assert.doesNotMatch(source, /twilio|sendEmail|buyerJourneyUpdate|prisma[[:alnum:]_.]*\.update\(|prisma[[:alnum:]_.]*\.delete\(/i);
});

test("team chat shows named messages in reading order with a composer after the thread", () => {
  const source = readFileSync(new URL("../app/app/builder/projects/[projectId]/team-conversation.tsx", import.meta.url), "utf8");
  const threadStart = source.indexOf("<ol className={styles.thread}");
  const threadEnd = source.indexOf("</ol>", threadStart);
  assert.ok(threadStart >= 0 && threadEnd > threadStart);
  const thread = source.slice(threadStart, threadEnd);
  assert.match(thread, /\[\.\.\.messages\]\.reverse\(\)\.map/);
  assert.match(thread, /data-side=\{mine \? "outgoing" : "incoming"\}/);
  assert.match(thread, /<strong>\{message.authorName\}<\/strong>/);
  assert.match(thread, /<time dateTime=\{message.createdAt.toISOString\(\)\}>/);
  assert.match(thread, /message.replyTo.authorName/);
  assert.match(thread, /!mine && !seen && <form action=\{acknowledgeTeamMessage/);
  assert.ok(source.indexOf('compose(tr("Write a team update"', threadEnd) > threadEnd);
});
