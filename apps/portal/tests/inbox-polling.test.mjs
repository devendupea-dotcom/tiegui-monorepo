import assert from "node:assert/strict";
import test from "node:test";
import { startInboxPolling } from "../lib/inbox-polling.ts";

const flush = () => new Promise(resolve => setImmediate(resolve));
function harness(load) {
  let active = true, wake, timer, delay, signal, calls = 0, unsubscribed = false;
  const stop = startInboxPolling(s => { calls++; signal = s; return load(s); }, 1000, {
    isActive: () => active,
    schedule: (callback, ms) => { timer = callback; delay = ms; return 1; },
    clear: () => { timer = null; },
    subscribe: callback => { wake = callback; return () => { unsubscribed = true; }; },
  });
  return { stop, wake: () => wake(), tick: () => timer?.(), setActive: value => { active = value; },
    get calls() { return calls; }, get signal() { return signal; }, get delay() { return delay; }, get unsubscribed() { return unsubscribed; } };
}

test("slow requests cannot overlap; cleanup aborts the request and prevents later polling", async () => {
  let finish;
  const h = harness(() => new Promise(resolve => { finish = resolve; }));
  h.wake(); h.wake();
  assert.equal(h.calls, 1);
  h.stop(); assert.equal(h.signal.aborted, true); assert.equal(h.unsubscribed, true);
  finish(); await flush(); h.tick(); h.wake(); assert.equal(h.calls, 1);
});

test("hidden/offline activity pauses polling and visibility/online resumes it", async () => {
  const h = harness(async () => {});
  await flush(); h.setActive(false); h.tick(); assert.equal(h.calls, 1);
  h.setActive(true); h.wake(); await flush(); assert.equal(h.calls, 2); h.stop();
});

test("errors back off and a successful read restores the normal interval", async () => {
  let fail = true;
  const h = harness(async () => { if (fail) throw Error("Offline"); });
  await flush(); assert.equal(h.delay, 2000);
  h.tick(); await flush(); assert.equal(h.delay, 4000);
  fail = false; h.tick(); await flush(); assert.equal(h.delay, 1000); h.stop();
});
