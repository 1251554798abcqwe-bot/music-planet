import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FluidSpin } from '../app/fluid-drag.js';

const run = (f, secs, each) => { const dt = 1 / 60; let total = 0; for (let t = 0; t < secs; t += dt) { each?.(dt); total += f.step(dt).turnX; } return total; };

test('the orb lags the pointer at first, then turns with it', () => {
  const f = new FluidSpin(); f.grab();
  const early = run(f, 0.05, dt => f.move(4 * dt, 0, dt));   // pointer at 4 rad/s
  assert.ok(early < 4 * 0.05 * 0.6, `lagging: ${early}`);
  run(f, 0.5, dt => f.move(4 * dt, 0, dt));
  assert.ok(Math.abs(f.wx - 4) < 0.2, `caught up: ${f.wx}`);
});

test('after release it glides on and comes to rest (no sudden stop, no endless spin)', () => {
  const f = new FluidSpin(); f.grab(); run(f, 0.4, dt => f.move(5 * dt, 0, dt)); f.release();
  const glide = run(f, 1.0);
  assert.ok(glide > 1.5, `keeps turning: ${glide}`);
  run(f, 12);
  assert.equal(f.wx, 0);
  assert.equal(f.active, false);
});

test('holding the pointer still stops the spin', () => {
  const f = new FluidSpin(); f.grab(); run(f, 0.4, dt => f.move(5 * dt, 0, dt));
  run(f, 0.6);                                               // still held, no movement
  assert.ok(Math.abs(f.wx) < 0.3, `stopped: ${f.wx}`);
});

test('the body leans against a push, then wobbles back past centre (liquid, not rigid)', () => {
  const f = new FluidSpin(); f.grab();
  let minS = 0, maxS = 0;
  run(f, 0.25, dt => { f.move(5 * dt, 0, dt); });
  minS = f.sx; assert.ok(minS < -0.03, `leans back while speeding up: ${minS}`);
  f.release();
  run(f, 1.2, () => { maxS = Math.max(maxS, f.sx); });
  assert.ok(maxS > 0.01, `overshoots the other way: ${maxS}`);
  assert.ok(Math.abs(f.sx) <= 1 && f.ripple >= 0 && f.ripple <= 1);
  run(f, 10); assert.equal(f.sx, 0);
});
