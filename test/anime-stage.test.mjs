import { test } from 'node:test';
import assert from 'node:assert/strict';
import { animeMotion, isSupportedMedia } from '../app/anime-stage.js';

test('picture rests at full size and floats gently when silent', () => {
  const m = animeMotion({ time: 2 });
  assert.equal(m.scale, 1);
  assert.ok(Math.abs(m.bob) <= 8);
  assert.equal(m.bright, 1);
});

test('one kick swells the picture visibly but never past +8%', () => {
  const kick = animeMotion({ ring: 0.2 });
  assert.ok(kick.scale > 1.05, `scale ${kick.scale}`);
  const huge = animeMotion({ ring: 5, bassPulse: 5, breathe: 5 });
  assert.ok(huge.scale <= 1.08 + 1e-9);
});

test('snares, hats and the beat grid change light, not size', () => {
  const base = animeMotion({});
  const lit = animeMotion({ snare: 1, hat: 1, grid: 1 });
  assert.equal(lit.scale, base.scale);
  assert.ok(lit.glow > base.glow);
});

test('accepts images, GIFs and mp4/webm only', () => {
  assert.ok(isSupportedMedia({ type: 'image/png' }));
  assert.ok(isSupportedMedia({ type: 'image/gif' }));
  assert.ok(isSupportedMedia({ type: 'video/mp4' }));
  assert.ok(!isSupportedMedia({ type: 'video/quicktime' }));
  assert.ok(!isSupportedMedia({ type: 'application/pdf' }));
  assert.ok(!isSupportedMedia(null));
});
