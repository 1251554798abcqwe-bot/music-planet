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

import { loopBeats, frameAt, syncedFrame } from '../app/anime-stage.js';

test('a GIF loop is stretched to a whole number of beats', () => {
  assert.equal(loopBeats(0.8, 0.5), 2);     // 1.6 beats → 2
  assert.equal(loopBeats(0.5, 0.5), 1);
  assert.equal(loopBeats(2.2, 0.5), 4);     // 4.4 beats → 4
  assert.equal(loopBeats(0.2, 0.5), 0.5);
  assert.equal(loopBeats(0, 0.5), 1);
});

test('frames follow the beat: the loop restarts exactly on the beat', () => {
  const d = [0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1];           // 0.8 s, 8 frames → 2 beats at 120 BPM
  const beat = p => ({ position: p, seconds: 0.5, locked: true });
  assert.equal(syncedFrame(d, beat(0), 0), 0);
  assert.equal(syncedFrame(d, beat(1), 0), 4);                   // half-way through the loop on beat 2
  assert.equal(syncedFrame(d, beat(2), 0), 0);                   // restarts on beat 3
  assert.equal(syncedFrame(d, beat(1.999), 0), 7);
  // faster song → same frames per beat, so the dance speeds up with the music
  assert.equal(syncedFrame(d, { position: 1, seconds: 0.4, locked: true }, 0), 4);
});

test('with no tempo locked the GIF plays at its own speed', () => {
  const d = [0.1, 0.3, 0.1];
  assert.equal(syncedFrame(d, { locked: false }, 0.05), 0);
  assert.equal(syncedFrame(d, { locked: false }, 0.25), 1);
  assert.equal(syncedFrame(d, null, 0.55), 0);                   // wrapped
  assert.equal(frameAt(d, 99), 2);
});
