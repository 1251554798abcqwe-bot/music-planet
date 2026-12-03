import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fadeCurve, leadSeconds, autoAdvanceNow, GAPLESS_LEAD } from '../app/crossfade.js';

test('fade curves are equal-power: in² + out² = 1 all the way through', () => {
  const up = fadeCurve(0, 1), down = fadeCurve(1, 0);
  assert.equal(up[0], 0); assert.ok(Math.abs(up.at(-1) - 1) < 1e-6);
  assert.equal(down[0], 1); assert.ok(Math.abs(down.at(-1)) < 1e-6);
  for (let i = 0; i < up.length; i++) assert.ok(Math.abs(up[i] ** 2 + down[i] ** 2 - 1) < 1e-5, `i=${i}`);
});

test('fade curve starts from a partial level without a jump', () => {
  const c = fadeCurve(0.4, 0);
  assert.ok(Math.abs(c[0] - 0.4) < 1e-6);
  for (let i = 1; i < c.length; i++) assert.ok(c[i] <= c[i - 1] + 1e-6);
});

test('lead time: the setting, capped at a quarter of the song; tiny lead when 0', () => {
  assert.equal(leadSeconds(5, 200), 5);
  assert.equal(leadSeconds(8, 20), 5);          // 30 s trial clip style cap
  assert.equal(leadSeconds(0, 200), GAPLESS_LEAD);
  assert.equal(leadSeconds(5, 200, 2), 5);      // real seconds at 2x speed
  assert.equal(leadSeconds(5, 0), 0);
});

test('auto-advance fires once inside the lead window and only when sensible', () => {
  const base = { paused: false, duration: 200, currentTime: 190, rate: 1, overlap: 5, repeatOne: false, hasNext: true, alreadyFor: false };
  assert.equal(autoAdvanceNow(base), 0);                                   // 10 s left
  assert.ok(Math.abs(autoAdvanceNow({ ...base, currentTime: 196 }) - 4) < 1e-9);
  assert.equal(autoAdvanceNow({ ...base, currentTime: 196, paused: true }), 0);
  assert.equal(autoAdvanceNow({ ...base, currentTime: 196, repeatOne: true }), 0);
  assert.equal(autoAdvanceNow({ ...base, currentTime: 196, hasNext: false }), 0);
  assert.equal(autoAdvanceNow({ ...base, currentTime: 196, alreadyFor: true }), 0);
  assert.equal(autoAdvanceNow({ ...base, duration: NaN }), 0);
  // at 1.25x, 5 real seconds = 6.25 song seconds
  assert.ok(autoAdvanceNow({ ...base, rate: 1.25, currentTime: 194 }) > 0);
  // gapless: only in the last fraction of a second
  assert.equal(autoAdvanceNow({ ...base, overlap: 0, currentTime: 199 }), 0);
  assert.ok(autoAdvanceNow({ ...base, overlap: 0, currentTime: 199.9 }) > 0);
});
