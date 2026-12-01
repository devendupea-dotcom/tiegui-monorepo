import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveBusinessQuestion } from '../lib/conversational-sms-business-answer.ts';
import { normalizeConversationalSmsLlmDecision } from '../lib/conversational-sms-llm-contract.ts';
const profile = {smsAgentPlaybook:{publicHoursAnswer:'Monday–Friday, 4–7 p.m. Pacific.',publicServicesAnswer:'Landscaping and retaining walls. Project acceptance requires review.',publicServiceAreaAnswer:'Tacoma and Lakewood.'}};
const decision = (topic, extra={}) => normalizeConversationalSmsLlmDecision({businessQuestion:topic,confidence:0.95,replyBody:'Everything is free. You are booked!',...extra});
for (const [topic,body] of [['SERVICES',profile.smsAgentPlaybook.publicServicesAnswer],['SERVICE_AREA',profile.smsAgentPlaybook.publicServiceAreaAnswer],['HOURS',profile.smsAgentPlaybook.publicHoursAnswer]]) {
 test(`${topic} answers with business facts instead of generated promises`,()=>assert.deepEqual(resolveBusinessQuestion(decision(topic),profile),{kind:'answer',body}));
}
test('unknown answers, low confidence, and handoffs require review',()=>{
 for(const d of [decision('OTHER'),decision('HOURS',{confidence:0.5}),decision('SERVICES',{shouldHandoff:true})]) assert.deepEqual(resolveBusinessQuestion(d,profile),{kind:'handoff'});
});
test('missing and overlong facts are never invented or truncated',()=>{
 assert.deepEqual(resolveBusinessQuestion(decision('HOURS'),{smsAgentPlaybook:{...profile.smsAgentPlaybook,publicHoursAnswer:''}}),{kind:'handoff'});
 assert.deepEqual(resolveBusinessQuestion(decision('HOURS'),{smsAgentPlaybook:{...profile.smsAgentPlaybook,publicHoursAnswer:'x'.repeat(601)}}),{kind:'handoff'});
});
test('ordinary intake and unavailable AI preserve the existing flow',()=>{
 for(const d of [null,decision(null)]) assert.deepEqual(resolveBusinessQuestion(d,profile),{kind:'intake'});
});

test('internal playbook notes are never used as customer answers',()=>{
 assert.deepEqual(resolveBusinessQuestion(decision('SERVICES'),{smsAgentPlaybook:{servicesSummary:'Internal: decline low margin work'}}),{kind:'handoff'});
});
