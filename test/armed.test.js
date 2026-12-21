import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createArmed } from '../extension/popup/armed.js';

function fakeTimers() {
  const timers = new Map();
  let next = 1;
  return {
    set: (fn, ms) => { const h = next++; timers.set(h, { fn, ms }); return h; },
    clear: (h) => { timers.delete(h); },
    fire: () => { for (const [h, t] of [...timers]) { timers.delete(h); t.fn(); } },
    count: () => timers.size,
    last: () => [...timers.values()].at(-1),
  };
}

test('the first press arms with a 3 s timer, the second confirms', () => {
  const t = fakeTimers();
  const a = createArmed(3000, t.set, t.clear);
  assert.equal(a.state, 'idle');
  assert.equal(a.press(), 'armed');
  assert.equal(a.state, 'armed');
  assert.equal(t.last().ms, 3000);
  assert.equal(a.press(), 'confirmed');
  assert.equal(a.state, 'idle');
  assert.equal(t.count(), 0);
});

test('after the timer fires the next press arms again', () => {
  const t = fakeTimers();
  let disarmed = 0;
  const a = createArmed(3000, t.set, t.clear, () => { disarmed++; });
  a.press();
  t.fire();
  assert.equal(a.state, 'idle');
  assert.equal(disarmed, 1);
  assert.equal(a.press(), 'armed');
});

test('disarm cancels the timer and does not call onDisarm', () => {
  const t = fakeTimers();
  let disarmed = 0;
  const a = createArmed(3000, t.set, t.clear, () => { disarmed++; });
  a.press();
  a.disarm();
  assert.equal(a.state, 'idle');
  assert.equal(t.count(), 0);
  assert.equal(disarmed, 0);
});
