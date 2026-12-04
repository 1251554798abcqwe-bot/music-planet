import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mulberry32, easePresence, galaxyLayout } from '../app/visual-modes.js';

test('layout is deterministic (same galaxy every launch)', () => {
  const a = galaxyLayout(500), b = galaxyLayout(500);
  assert.deepEqual([...a.radius.slice(0, 20)], [...b.radius.slice(0, 20)]);
  assert.notEqual(mulberry32(1)(), mulberry32(2)());
});

test('stars stay inside the disc and crowd toward the core', () => {
  const { radius, rnd } = galaxyLayout(4000, { maxR: 1.9 });
  let inner = 0;
  for (const r of radius) { assert.ok(r >= 0.05 && r <= 1.9 + 1e-6); if (r < 0.95) inner++; }
  // the inner half of the radius is a quarter of the area but holds over half the stars
  assert.ok(inner / radius.length > 0.5, `inner share ${inner / radius.length}`);
  for (let i = 1; i < rnd.length; i += 3) assert.ok(rnd[i] > 0.5 && rnd[i] < 2.8);   // sizes
});

test('presence eases 0→1 smoothly and clamps', () => {
  assert.equal(easePresence(-1), 0);
  assert.equal(easePresence(0), 0);
  assert.equal(easePresence(0.5), 0.5);
  assert.equal(easePresence(1), 1);
  assert.equal(easePresence(3), 1);
  assert.ok(easePresence(0.1) < 0.1 && easePresence(0.9) > 0.9);
});
