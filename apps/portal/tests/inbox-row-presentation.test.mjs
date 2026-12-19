import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as jsxRuntime from 'react/jsx-runtime';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';

const file = '../app/app/inbox/inbox-conversation-row.tsx';
const code = ts.transpileModule(readFileSync(new URL(file, import.meta.url), 'utf8'), {
  compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const exports = {};
vm.runInNewContext(code, { exports, require: (name) => { assert.equal(name, 'react/jsx-runtime'); return jsxRuntime; } });
const { default: InboxRow, inboxRowSignal } = exports;
const base = {lane:'all', overdue:false, atRisk:false, potentialSpam:false, failedOutboundCount:0};
const labels = {callback:'Needs callback',waiting:'Customer waiting',overdue:'Overdue',atRisk:'At risk',potentialSpam:'Potential spam',failedSms:'Failed SMS'};

test('only the relevant next action is shown; spam review keeps its warning', () => {
  assert.equal(inboxRowSignal({...base, followUp:'needs_callback', overdue:true, atRisk:true}, labels)?.label, 'Needs callback');
  assert.equal(inboxRowSignal({...base, followUp:'handled', atRisk:true}, labels), null);
  assert.equal(inboxRowSignal({...base, followUp:'waiting_reply'}, labels)?.label, 'Customer waiting');
  assert.equal(inboxRowSignal({...base, lane:'spam', followUp:'needs_callback', potentialSpam:true}, labels)?.label, 'Potential spam');
  assert.equal(inboxRowSignal({...base, failedOutboundCount:2}, labels)?.label, 'Failed SMS: 2');
  assert.equal(inboxRowSignal({...base}, labels), null);
});

test('one real row button retains preview, date and accessible unread notice', () => {
  const html = renderToStaticMarkup(createElement(InboxRow, {
    name:'+12025550176', snippet:'Missed call', dateLabel:'Yesterday', dateTime:'2026-12-11T21:09:00Z',
    active:true, unreadLabel:'2 unread', signal:{label:'Needs callback',tone:'attention'}, onOpen:()=>{},
  }));
  assert.equal((html.match(/<button/g)||[]).length,1);
  assert.match(html,/aria-current="true"/);
  assert.match(html,/aria-label="2 unread"/);
  assert.match(html,/<time dateTime="2026-12-11T21:09:00Z">Yesterday/);
  assert.match(html,/Missed call/);
  assert.match(html,/Needs callback/);
  assert.doesNotMatch(html,/At risk|priority-|status-new|status-organic/);
});

test('mobile Call and Reply act separately from the main row; no nested button', () => {
  const row = {
    name:'Avery Cole', snippet:'Drainage question', dateLabel:'Today', dateTime:'2026-12-12T16:09:00Z',
    signal:{label:'Customer waiting',tone:'attention'}, onOpen:()=>{},
  };
  const call = renderToStaticMarkup(createElement(InboxRow, {...row, action:{label:'Call',href:'tel:+12025550176'}}));
  const reply = renderToStaticMarkup(createElement(InboxRow, {...row, action:{label:'Reply',onClick:()=>{}}}));
  assert.match(call, /<\/button><a class="inbox-row-action" href="tel:\+12025550176" aria-label="Call: Avery Cole">Call<\/a>/);
  assert.match(reply, /<\/button><button class="inbox-row-action" type="button" aria-label="Reply: Avery Cole">Reply<\/button>/);
});
