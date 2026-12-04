import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AudioFeatures, BeatDetector, DelayLine, KickSwell,
  bandBins, logBandEdges, frameCoef, frameDecay, playbackDelay,
} from '../app/audio-analysis.js';

const SR = 48000, FFT = 2048, BINS = FFT / 2, BIN_HZ = SR / FFT;
const binOf = hz => Math.round(hz / BIN_HZ);

test('bands are placed by frequency, not by bin percentage', () => {
  const [s, e] = bandBins(SR, FFT, 20, 250);
  assert.equal(s, 0);
  assert.ok(e * BIN_HZ >= 250 && (e - 1) * BIN_HZ < 250 + BIN_HZ);
  // The old "first 6% of bins" bass band reached ~1.4 kHz at 48 kHz.
  assert.ok(Math.floor(BINS * 0.06) * BIN_HZ > 1400);
  const [ks, ke] = bandBins(SR, FFT, 40, 150);
  assert.ok(ks * BIN_HZ <= 40 && ke * BIN_HZ >= 150 && ke - ks <= 8);
});

test('bandBins always returns at least one bin and stays in range', () => {
  assert.deepEqual(bandBins(SR, FFT, 30000, 40000), [BINS - 1, BINS]);
  const [s, e] = bandBins(8000, 32, 10, 12);
  assert.ok(e > s && e <= 16);
});

test('frame-rate independent smoothing matches the 60 fps tuning', () => {
  assert.ok(Math.abs(frameCoef(0.08, 1 / 60) - 0.08) < 1e-12);
  // Two 120 Hz frames move exactly as far as one 60 Hz frame.
  const twoSteps = 1 - (1 - frameCoef(0.08, 1 / 120)) ** 2;
  assert.ok(Math.abs(twoSteps - 0.08) < 1e-12);
  assert.ok(Math.abs(frameDecay(0.88, 1 / 120) ** 2 - 0.88) < 1e-12);
});

// ── Synthetic music: 120 BPM kick + off-beat vocal syllables + steady pad ──
function render({ seconds = 8, fps = 60, kickEvery = 0.5, vocalOffset = 0.25, sustained808 = false }) {
  const frames = [];
  const dt = 1 / fps;
  for (let n = 0; n < seconds * fps; n++) {
    const t = n * dt;
    const s = new Uint8Array(BINS);
    for (let i = 0; i < BINS; i++) s[i] = 60; // pad / noise floor
    // Sustained 808 bass note: loud and constant under the kicks.
    if (sustained808) for (let i = binOf(40); i <= binOf(80); i++) s[i] = 200;
    // Kick: sharp attack, ~80 ms decay, energy at 50-120 Hz.
    const kp = t % kickEvery;
    const kick = kp < 0.08 ? 1 - kp / 0.08 : 0;
    for (let i = binOf(50); i <= binOf(120); i++) s[i] = Math.max(s[i], 60 + kick * 190);
    // Vocal syllable on the off-beat: 300 Hz-1.2 kHz, inside the OLD bass band.
    const vp = (t - vocalOffset + kickEvery) % kickEvery;
    const vocal = vp < 0.12 ? 1 - vp / 0.12 : 0;
    for (let i = binOf(300); i <= binOf(1200); i++) s[i] = 60 + vocal * 180;
    frames.push({ t, s });
  }
  return { frames, dt };
}

function detect(opts) {
  const { frames, dt } = render(opts);
  const f = new AudioFeatures(SR, FFT);
  const bd = new BeatDetector();
  const beats = [];
  for (const { t, s } of frames) {
    f.update(s, s, dt);
    if (bd.update(f.kickFlux, t, dt).onBeat) beats.push(t);
  }
  return { beats, bd };
}

const nearestKickError = (t, every) => Math.min(t % every, every - (t % every));

test('beats fire on kicks only, not on off-beat vocals', () => {
  const { beats, bd } = detect({});
  const settled = beats.filter(t => t > 1);
  assert.ok(settled.length >= 12 && settled.length <= 15, `beats: ${settled.length}`);
  for (const t of settled) assert.ok(nearestKickError(t, 0.5) < 0.05, `beat at ${t.toFixed(3)} is off the kick`);
  assert.ok(Math.abs(bd.interval - 0.5) < 0.05, `interval ${bd.interval}`);
});

test('beats still fire under a sustained 808 bass note', () => {
  const { beats } = detect({ sustained808: true });
  assert.ok(beats.filter(t => t > 1).length >= 12);
});

test('detection is the same at 60 Hz and 120 Hz displays', () => {
  const a = detect({ fps: 60 }).beats.filter(t => t > 1).length;
  const b = detect({ fps: 120 }).beats.filter(t => t > 1).length;
  assert.ok(Math.abs(a - b) <= 1, `60 Hz: ${a}, 120 Hz: ${b}`);
});

test('band levels separate bass from vocals', () => {
  const f = new AudioFeatures(SR, FFT);
  const s = new Uint8Array(BINS);
  for (let i = binOf(300); i <= binOf(1200); i++) s[i] = 230; // vocal only
  for (let n = 0; n < 60; n++) f.update(s, s, 1 / 60);
  assert.ok(f.mid > 0.5, `mid ${f.mid}`);
  assert.ok(f.bass < 0.15, `bass ${f.bass}`);
});

test('kick swell rises fast, peaks once and settles before the next beat', () => {
  const k = new KickSwell();
  k.strike(0.1, 0.5);
  const dt = 1 / 60;
  const values = [];
  for (let n = 0; n < 30; n++) values.push(k.update(dt));
  const peak = Math.max(...values);
  const peakAt = values.indexOf(peak) * dt;
  assert.ok(peakAt <= 0.1, `peak at ${peakAt}`);
  assert.ok(values.every(v => v >= 0), 'never pulls inward (no oscillation)');
  // Monotonic fall after the peak — a single swell, no wobble.
  for (let i = values.indexOf(peak) + 1; i < values.length; i++) assert.ok(values[i] <= values[i - 1] + 1e-12);
  assert.ok(values[values.length - 1] < peak * 0.15, 'mostly settled by the next beat');
});

test('delay line returns the value from the requested time', () => {
  const d = new DelayLine(1);
  for (let i = 0; i <= 100; i++) d.push(i / 100, i);
  assert.equal(d.read(0.505), 50);
  assert.equal(d.read(1.0), 100);
  assert.equal(d.read(-5), 0); // before the first sample → oldest kept
});

test('playback delay uses output + base latency plus the user offset', () => {
  assert.equal(playbackDelay({ outputLatency: 0.15, baseLatency: 0.01 }, 0), 0.16);
  assert.ok(Math.abs(playbackDelay({ outputLatency: 0.15, baseLatency: 0.01 }, -60) - 0.1) < 1e-12);
  assert.equal(playbackDelay({}, 0), 0);
  assert.equal(playbackDelay(null, 900), 0.6);
  // look-ahead: wired output (10 ms) still leaves room to start the reaction early
  assert.ok(Math.abs(playbackDelay({ outputLatency: 0.01, baseLatency: 0 }, 0, 0.10, 0.045) - 0.065) < 1e-12);
  assert.equal(playbackDelay({}, 0, 0, 0.045), 0);
  assert.equal(playbackDelay({ outputLatency: 0 }, -200), 0);
});

test('log bands cover the range in order, each with at least one bin', () => {
  const edges = logBandEdges(SR, FFT, 48, 40, 14000);
  assert.equal(edges.length, 48);
  for (let i = 0; i < edges.length; i++) {
    assert.ok(edges[i][1] > edges[i][0], `band ${i} empty`);
    if (i) assert.equal(edges[i][0], edges[i - 1][1], 'bands are contiguous');
  }
  assert.ok(edges[0][0] * BIN_HZ <= 40 + BIN_HZ);
  assert.ok(Math.abs(edges[47][1] * BIN_HZ - 14000) < 2 * BIN_HZ);
});

test('spectrum bands light up where the energy is', () => {
  const f = new AudioFeatures(SR, FFT);
  const s = new Uint8Array(BINS);
  for (let i = binOf(60); i <= binOf(90); i++) s[i] = 240; // bass tone only
  for (let n = 0; n < 30; n++) f.update(s, s, 1 / 60);
  const snap = f.snapshot();
  assert.equal(snap.spectrum.length, 48);
  assert.ok(snap.spectrum[2] > 0.5, `low band ${snap.spectrum[2]}`);
  assert.ok(snap.spectrum[40] < 0.01, `high band ${snap.spectrum[40]}`);
  snap.spectrum[0] = 99; // snapshot is a copy
  assert.notEqual(f.spectrum[0], 99);
});

import { TempoEstimator, TempoTracker } from '../app/audio-analysis.js';

// Synthetic rhythm at ~60 fps: returns the estimator after `secs` seconds.
function runRhythm(bpm, secs, hits /* beat fractions within a bar of 4 → strength */, fps = 60) {
  const est = new TempoEstimator(); const beat = 60 / bpm; const dt = 1 / fps;
  for (let t = 0; t < secs; t += dt) {
    let v = 0.02;
    for (const [pos, strength] of hits) { const phase = ((t / beat - pos) % 4 + 4) % 4; if (phase < dt / beat) v = strength; }
    est.push(dt, v);
  }
  return est;
}

test('TempoEstimator finds the tempo of a plain four-on-the-floor', () => {
  const est = runRhythm(120, 12, [[0, 1], [1, 1], [2, 1], [3, 1]]);
  assert.ok(Math.abs(est.estimate().bpm - 120) < 2, `got ${est.estimate().bpm}`);
});

test('TempoEstimator is not fooled by syncopation (the 4/3 trap)', () => {
  // kick on 1 and 3, snare on 2 and 4, plus off-beat bass pushes at 1.75 and 3.5
  const est = runRhythm(103, 14, [[0, 1], [1, 0.8], [2, 1], [3, 0.8], [1.75, 0.7], [3.5, 0.6]]);
  const bpm = est.estimate().bpm;
  assert.ok([103, 51.5, 206].some(b => Math.abs(bpm - b) / b < 0.03), `got ${bpm}`);
});

test('TempoEstimator: nothing from silence, steady value from update(), reset clears', () => {
  const quiet = new TempoEstimator(); for (let i = 0; i < 900; i++) quiet.push(1 / 60, 0);
  assert.equal(quiet.estimate(), null);
  assert.equal(runRhythm(120, 5, [[0, 1], [1, 1], [2, 1], [3, 1]]).estimate(), null, 'needs about 7 s of music first');
  const est = runRhythm(96, 12, [[0, 1], [1, 0.7], [2, 1], [3, 0.7]]);
  assert.equal(est.update(), 0, 'one estimate alone is not shown as the tempo');
  const a = est.update(), b = est.update();
  assert.ok(Math.abs(a - 96) < 2 && Math.abs(b - a) < 0.5);
  est.reset(); assert.equal(est.update(), 0);
});

test('TempoTracker.setPeriod keeps the beat phase continuous', () => {
  const tr = new TempoTracker(); tr.anchor = 10; tr.period = 0.5;
  const before = tr.phase(13.1);
  tr.setPeriod(0.52, 13.1);
  assert.ok(Math.abs(tr.phase(13.1) - before * 0.5 / 0.52) < 1e-9);
  assert.equal(tr.period, 0.52);
});

test('FlashLimiter: never more than three full-strength flashes in any one-second window', async () => {
  const { FlashLimiter } = await import('../app/audio-analysis.js');
  const lim = new FlashLimiter(3, 0.25);
  // 8 triggers per second for 5 seconds (e.g. kick + snare + ghost notes at a fast tempo)
  const full = [];
  for (let i = 0; i < 40; i++) { const t = i * 0.125; if (lim.gain(t) === 1) full.push(t); }
  for (let i = 0; i < full.length; i++) {
    const inWindow = full.filter(t => t >= full[i] && t < full[i] + 1).length;
    assert.ok(inWindow <= 3, `window starting ${full[i]} has ${inWindow}`);
  }
  assert.ok(full.length >= 14, 'still flashes three times a second');
  // A slow song (2 per second) is never limited
  const slow = new FlashLimiter(3, 0.25);
  for (let i = 0; i < 20; i++) assert.equal(slow.gain(i * 0.5), 1);
});

test('TempoEstimator: kicks on every half-beat double a half-time reading; hi-hats on the half-beat do not', () => {
  // 171 BPM four-on-the-floor: the prior makes the raw estimate ~85.5
  const feed = (bpm, secs, kickEvery, hatEvery) => {
    const est = new TempoEstimator(); const dt = 1 / 60, beat = 60 / bpm; let bpmOut = 0, tick = 0;
    for (let t = 0; t < secs; t += dt) {
      const on = (every) => ((t / beat) % every) < dt / beat;
      const kick = on(kickEvery) ? 1 : 0.01, hat = hatEvery && on(hatEvery) ? 0.5 : 0;
      est.push(dt, Math.max(kick, hat), kick);
      if ((tick += dt) >= 0.5) { tick = 0; bpmOut = est.update(); }
    }
    return bpmOut;
  };
  const fast = feed(171, 20, 1, 0);
  assert.ok(Math.abs(fast - 171) < 4, `171 BPM four-on-the-floor reads ${fast}`);
  const slow = feed(85.5, 20, 1, 0.5);   // kick on the beat, hats on the half-beat
  assert.ok(Math.abs(slow - 85.5) < 3, `85.5 BPM with half-beat hats reads ${slow}`);
});
