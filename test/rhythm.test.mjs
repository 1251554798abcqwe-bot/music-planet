import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AudioFeatures, BeatDetector, TempoTracker } from '../app/audio-analysis.js';

const SR = 48000, FFT = 2048, BINS = FFT / 2, BIN_HZ = SR / FFT;
const binOf = hz => Math.round(hz / BIN_HZ);

// Deterministic pseudo-random for jitter.
let seed = 7;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

function feed(tracker, times) { for (const t of times) tracker.onset(t); }

test('tempo locks to 120 BPM despite jitter, missed beats and stray hits', () => {
  const tt = new TempoTracker();
  const onsets = [];
  for (let k = 0; k < 24; k++) {
    if (k % 5 === 3) continue;                       // ~20% missed kicks
    onsets.push(k * 0.5 + (rand() - 0.5) * 0.03);    // ±15 ms jitter
    if (k % 4 === 1) onsets.push(k * 0.5 + 0.27);    // stray off-beat hit
  }
  onsets.sort((a, b) => a - b);
  feed(tt, onsets);
  assert.ok(Math.abs(tt.bpm - 120) < 2.5, `bpm ${tt.bpm}`);
  // The grid lines up with the true beats.
  const t = 12.0;
  const ph = tt.phase(t);
  assert.ok(Math.min(ph, 1 - ph) < 0.08, `phase at a true beat: ${ph}`);
  assert.ok(tt.confidence(11.6) > 0.5, `confidence ${tt.confidence(11.6)}`);
});

test('tempo follows a change from 120 to 100 BPM', () => {
  const tt = new TempoTracker();
  const onsets = [];
  for (let k = 0; k < 16; k++) onsets.push(k * 0.5);
  for (let k = 1; k <= 16; k++) onsets.push(7.5 + k * 0.6);
  feed(tt, onsets);
  assert.ok(Math.abs(tt.bpm - 100) < 3, `bpm ${tt.bpm}`);
});

test('fast songs are not halved and slow songs are not doubled', () => {
  const fast = new TempoTracker(); feed(fast, Array.from({ length: 20 }, (_, k) => k * 0.375)); // 160 BPM
  assert.ok(Math.abs(fast.bpm - 160) < 3, `fast ${fast.bpm}`);
  const slow = new TempoTracker(); feed(slow, Array.from({ length: 12 }, (_, k) => k * 0.85)); // ~70.6 BPM
  assert.ok(Math.abs(slow.bpm - 70.6) < 3, `slow ${slow.bpm}`);
});

test('beat index advances once per beat and confidence fades in silence', () => {
  const tt = new TempoTracker();
  feed(tt, Array.from({ length: 10 }, (_, k) => k * 0.5));
  const i0 = tt.beatIndex(5.01);
  assert.equal(tt.beatIndex(5.51), i0 + 1);
  assert.ok(tt.confidence(5) > 0.8);
  assert.ok(tt.confidence(15) < 0.1, `confidence after 10 s silence: ${tt.confidence(15)}`);
});

// ── Drum-part detection on synthetic spectra: kick on 1/3, snare on 2/4, hats on eighths ──
function drumTrack(fps = 60, seconds = 8) {
  const frames = [];
  for (let n = 0; n < seconds * fps; n++) {
    const t = n / fps, s = new Uint8Array(BINS).fill(55);
    const beatPos = t % 1.0;                                   // one bar = 2 beats here (120 BPM)
    const kick = beatPos < 0.08 ? 1 - beatPos / 0.08 : 0;
    const sp = (t - 0.5 + 1) % 1.0;
    const snare = sp < 0.1 ? 1 - sp / 0.1 : 0;
    const hp = t % 0.25;
    const hat = hp < 0.04 ? 1 - hp / 0.04 : 0;
    for (let i = binOf(50); i <= binOf(120); i++) s[i] = 55 + kick * 190;
    for (let i = binOf(180); i <= binOf(5000); i++) s[i] = Math.max(s[i], 55 + snare * 170);
    for (let i = binOf(8000); i <= binOf(15000); i++) s[i] = Math.max(s[i], 55 + hat * 150);
    frames.push({ t, s });
  }
  return frames;
}

test('kick, snare and hats are told apart', () => {
  const f = new AudioFeatures(SR, FFT);
  const kickD = new BeatDetector(), snareD = new BeatDetector({ ratio: 1.4, floor: 0.04 }), hatD = new BeatDetector({ ratio: 1.3, floor: 0.03, minGap: 0.07 });
  const hits = { kick: [], snare: [], hat: [] };
  for (const { t, s } of drumTrack()) {
    f.update(s, s, 1 / 60);
    const k = kickD.update(f.kickFlux, t, 1 / 60).onBeat;
    if (k) hits.kick.push(t);
    if (!k && snareD.update(f.snareFlux, t, 1 / 60).onBeat) hits.snare.push(t);
    if (hatD.update(f.hatFlux, t, 1 / 60).onBeat) hits.hat.push(t);
  }
  const after = a => a.filter(t => t > 1.5);
  const near = (t, every, offset = 0) => { const p = (t - offset + every * 10) % every; return Math.min(p, every - p) < 0.05; };
  assert.ok(after(hits.kick).length >= 5 && after(hits.kick).every(t => near(t, 1.0)), `kicks ${hits.kick}`);
  assert.ok(after(hits.snare).length >= 5 && after(hits.snare).every(t => near(t, 1.0, 0.5)), `snares ${hits.snare}`);
  assert.ok(after(hits.hat).length >= 15, `hats ${after(hits.hat).length}`);
});
