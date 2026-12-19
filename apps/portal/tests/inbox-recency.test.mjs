import assert from 'node:assert/strict';
import test from 'node:test';
import { sortInboxByRecentActivity } from '../lib/inbox-recency.ts';
test('recent calls and texts sort by activity, not their previous position',()=>{
 const rows=[{leadId:'old',lastEventAt:'2026-09-01T10:00:00.000Z'},{leadId:'call',lastEventAt:'2026-09-22T10:00:00.000Z'},{leadId:'text',lastEventAt:'2026-09-22T11:00:00.000Z'}];
 assert.deepEqual(sortInboxByRecentActivity(rows).map(x=>x.leadId),['text','call','old']);
 assert.equal(rows[0].leadId,'old');
});
test('a reply moves the conversation to the top immediately',()=>{
 const rows=[{leadId:'first',lastEventAt:'2026-09-22T10:00:00.000Z'},{leadId:'replied',lastEventAt:'2026-09-22T12:00:00.000Z'}];
 assert.equal(sortInboxByRecentActivity(rows)[0].leadId,'replied');
});
test('equal timestamps have deterministic ordering',()=>{
 assert.deepEqual(sortInboxByRecentActivity([{leadId:'b',lastEventAt:'2026-09-22'},{leadId:'a',lastEventAt:'2026-09-22'}]).map(x=>x.leadId),['a','b']);
});
