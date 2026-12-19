import assert from 'node:assert/strict';
import test from 'node:test';
import { deriveInboxFollowUp } from '../lib/inbox-follow-up.ts';
const earlier=new Date('2026-09-22T10:00:00Z'),now=new Date('2026-09-22T11:00:00Z'),later=new Date('2026-09-22T12:00:00Z');
function state(kind,extra={}){return deriveInboxFollowUp({inbound:{kind,at:now},lastManualReplyAt:null,handledThroughAt:null,...extra});}
test('missed call and voicemail need callback; customer text needs reply',()=>{assert.equal(state('missed_call').status,'needs_callback');assert.equal(state('text').status,'waiting_reply');});
test('reading a conversation does not resolve its follow-up',()=>{assert.equal(state('text',{readAt:later}).status,'waiting_reply');});
test('successful personal reply marks replied, not handled',()=>{assert.equal(state('text',{lastManualReplyAt:later}).status,'replied');assert.equal(state('text',{lastManualReplyAt:earlier}).status,'waiting_reply');});
test('handled watermark covers only reviewed activity',()=>{assert.equal(state('text',{handledThroughAt:now}).status,'handled');assert.equal(state('text',{handledThroughAt:earlier}).status,'waiting_reply');assert.equal(state('missed_call',{handledThroughAt:earlier}).status,'needs_callback');});
test('undo clears handled status',()=>{assert.equal(state('text',{handledThroughAt:null}).status,'waiting_reply');});
test('answered calls and empty history are not marked missed',()=>{assert.equal(state('answered_call').status,'no_action');assert.equal(deriveInboxFollowUp({inbound:null,lastManualReplyAt:null,handledThroughAt:null}).status,'no_action');});
