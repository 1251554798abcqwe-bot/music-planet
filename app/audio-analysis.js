// Audio analysis for the Nebula visualiser.
//
// Pure functions and small classes with no DOM or Three.js dependency, so they
// can be unit-tested in Node (test/audio-analysis.test.mjs).
//
// Design notes (see README "How the visuals follow the music"):
//  * Bands are defined in Hz, not as a percentage of the FFT bins. AnalyserNode
//    bins are spread linearly from 0 Hz to half the sample rate, so at 48 kHz
//    with fftSize 2048 the old "first 6% of bins" bass band spanned 0-1.4 kHz
//    and reacted to vocals and snares.
//  * Beats are detected from spectral flux (sum of positive frame-to-frame
//    increases) in the kick-drum band only, read from an analyser with no
//    time smoothing so attacks are not blurred or delayed.
//  * Every smoothing step is time-based, so the look is the same at 60 Hz and
//    120 Hz displays.
//  * Features are delayed by the output latency (Bluetooth headphones can add
//    a large delay) so the ball moves when the sound reaches your ears.

export const BANDS = {
  kick:   [40, 150],      // kick-drum fundamental — beat detection
  bass:   [20, 250],      // sub + bass
  mid:    [250, 2000],    // low-mids, vocals, snare body
  high:   [2000, 6000],   // presence
  bright: [6000, 16000],  // air / cymbals
};

/** [start, end) bin indices covering loHz..hiHz; always at least one bin. */
export function bandBins(sampleRate, fftSize, loHz, hiHz) {
  const binHz = sampleRate / fftSize;
  const count = fftSize / 2;
  const start = Math.min(Math.max(Math.floor(loHz / binHz), 0), count - 1);
  const end = Math.min(Math.max(Math.ceil(hiHz / binHz), start + 1), count);
  return [start, end];
}

/**
 * Converts a per-frame smoothing factor that was tuned at 60 fps into the
 * equivalent factor for a frame of `dt` seconds, so behaviour does not change
 * with display refresh rate.
 */
export function frameCoef(perFrameAt60, dt) {
  return 1 - Math.pow(1 - perFrameAt60, dt * 60);
}

/** Per-frame decay multiplier tuned at 60 fps, scaled to `dt` seconds. */
export function frameDecay(perFrameAt60, dt) {
  return Math.pow(perFrameAt60, dt * 60);
}

function meanBins(spectrum, [start, end]) {
  let sum = 0;
  for (let i = start; i < end; i++) sum += spectrum[i];
  return sum / (end - start);
}

function positiveFlux(curr, prev, [start, end]) {
  let sum = 0;
  for (let i = start; i < end; i++) {
    const d = curr[i] - prev[i];
    if (d > 0) sum += d;
  }
  return sum / (end - start);
}

/**
 * Log-spaced band edges (bin indices) from loHz to hiHz: `n` bands that each
 * cover the same musical interval, so bass is not squeezed into one bar.
 * Every band gets at least one bin.
 */
export function logBandEdges(sampleRate, fftSize, n, loHz = 40, hiHz = 14000) {
  const binHz = sampleRate / fftSize;
  const maxBin = fftSize / 2;
  const edges = [];
  let prev = Math.max(1, Math.floor(loHz / binHz));
  for (let i = 0; i < n; i++) {
    const f = loHz * Math.pow(hiHz / loHz, (i + 1) / n);
    const end = Math.min(Math.max(Math.round(f / binHz), prev + 1), maxBin);
    edges.push([Math.min(prev, maxBin - 1), end]);
    prev = end;
  }
  return edges;
}

/**
 * Turns byte spectra (0-255 per bin, as from getByteFrequencyData) into
 * smoothed 0..1 band levels plus onset (flux) signals.
 */
export class AudioFeatures {
  constructor(sampleRate, fftSize) {
    this.ranges = {};
    for (const [name, [lo, hi]] of Object.entries(BANDS)) {
      this.ranges[name] = bandBins(sampleRate, fftSize, lo, hi);
    }
    this.allRange = [0, fftSize / 2];
    this.bandEdges = logBandEdges(sampleRate, fftSize, 48);
    this.spectrum = new Float32Array(this.bandEdges.length);
    this.prevOnset = null;
    this.bass = 0; this.mid = 0; this.high = 0; this.bright = 0;
    this.overall = 0; this.flux = 0; this.kickFlux = 0;
  }

  /**
   * @param levels  smoothed spectrum (analyser with smoothingTimeConstant ~0.8) for levels
   * @param onset   unsmoothed spectrum (smoothingTimeConstant 0) for flux
   * @param dt      seconds since the previous frame
   */
  update(levels, onset, dt) {
    const r = this.ranges;
    const rawBass   = Math.pow(meanBins(levels, r.bass)   / 255, 0.85);
    const rawMid    = Math.pow(meanBins(levels, r.mid)    / 255, 0.85);
    const rawHigh   = Math.pow(meanBins(levels, r.high)   / 255, 0.85);
    const rawBright = Math.pow(meanBins(levels, r.bright) / 255, 0.75);
    const rawAll    = Math.pow(meanBins(levels, this.allRange) / 255, 0.85);

    let rawFlux = 0, rawKick = 0;
    if (this.prevOnset) {
      rawFlux = Math.min(positiveFlux(onset, this.prevOnset, this.allRange) / 60, 1);
      rawKick = Math.min(positiveFlux(onset, this.prevOnset, r.kick) / 48, 1);
    } else {
      this.prevOnset = new Uint8Array(onset.length);
    }
    this.prevOnset.set(onset);

    // Fast attack / slow release envelopes (factors are the old 60 fps values).
    const env = (cur, raw, atk, rel) =>
      cur + (raw - cur) * frameCoef(raw > cur ? atk : rel, dt);
    this.bass     = env(this.bass,   rawBass,   0.68, 0.08);
    this.mid      = env(this.mid,    rawMid,    0.68, 0.08);
    this.high     = env(this.high,   rawHigh,   0.68, 0.08);
    this.bright   = env(this.bright, rawBright, 0.45, 0.08);
    this.flux     = env(this.flux,   rawFlux,   0.70, 0.18);
    this.overall  = env(this.overall, rawAll,   0.15, 0.15);
    this.kickFlux = env(this.kickFlux, rawKick, 0.85, 0.25);
    // 48 log-spaced bands for the spectrum ring (fast rise, gentle fall).
    for (let b = 0; b < this.bandEdges.length; b++) {
      const raw = Math.pow(meanBins(levels, this.bandEdges[b]) / 255, 1.6);
      this.spectrum[b] = env(this.spectrum[b], raw, 0.6, 0.12);
    }
    return this;
  }

  snapshot() {
    return {
      bass: this.bass, mid: this.mid, high: this.high, bright: this.bright,
      overall: this.overall, flux: this.flux, kickFlux: this.kickFlux,
      spectrum: Float32Array.from(this.spectrum),
    };
  }
}

/**
 * Adaptive-threshold onset picker on the kick-band flux. A beat fires when the
 * flux rises above `ratio` x its recent average (time constant ~0.7 s) and is
 * still rising, with a refractory period tied to the measured beat interval.
 */
export class BeatDetector {
  constructor({ ratio = 1.45, floor = 0.045, meanTau = 0.7 } = {}) {
    this.ratio = ratio;
    this.floor = floor;
    this.meanTau = meanTau;
    this.mean = 0;
    this.prev = 0;
    this.cooldown = 0;     // seconds
    this.lastBeat = -1;    // seconds
    this.interval = 0.5;   // seconds between beats (starts at 120 BPM)
  }

  /** @returns {{onBeat: boolean, strength: number}} strength 0..1.6 */
  update(kickFlux, now, dt, sens = 1) {
    this.mean += (kickFlux - this.mean) * (1 - Math.exp(-dt / this.meanTau));
    this.cooldown = Math.max(0, this.cooldown - dt);
    const threshold = Math.max(this.mean * this.ratio, this.floor) / Math.max(sens, 0.25);
    const onBeat = kickFlux > threshold && kickFlux > this.prev * 1.05 && this.cooldown === 0;
    this.prev = kickFlux;
    if (!onBeat) return { onBeat: false, strength: 0 };

    if (this.lastBeat >= 0) {
      const gap = now - this.lastBeat;
      // Ignore pauses (track changes, breakdowns) when learning the tempo.
      if (gap < 2) this.interval = this.interval * 0.82 + gap * 0.18;
    }
    this.lastBeat = now;
    this.cooldown = Math.max(0.1, this.interval * 0.38);
    const strength = Math.min(0.5 + (kickFlux - threshold) / (threshold + 0.02), 1.6);
    return { onBeat: true, strength };
  }
}

/**
 * Beat-locked radius swell: on each kick the ball pushes outward quickly
 * (~35 ms) and eases back, settling just before the next expected beat. This
 * replaces the old free-running 6-18 Hz oscillation, which had no relation to
 * the music and, at 60 fps, was sampled only 3-10 times per cycle so it read
 * as jitter.
 */
export class KickSwell {
  constructor() {
    this.value = 0;
    this.target = 0;
    this.decayTau = 0.12;
  }

  strike(amount, beatInterval) {
    this.target = Math.max(this.target, amount);
    // Decay to ~5% by the next beat: e^(-interval / tau) = 0.05 → tau = interval / 3.
    this.decayTau = Math.min(Math.max(beatInterval / 3, 0.06), 0.35);
  }

  update(dt) {
    // Fast attack towards the strike, then exponential release.
    this.value += (this.target - this.value) * (1 - Math.exp(-dt / 0.035));
    this.target *= Math.exp(-dt / this.decayTau);
    if (this.value < 1e-4 && this.target < 1e-4) this.value = this.target = 0;
    return this.value;
  }
}

/**
 * Delays values by a variable number of seconds so visuals line up with what
 * the listener hears. push() each frame, then read(now - delay).
 */
export class DelayLine {
  constructor(maxSeconds = 1) {
    this.maxSeconds = maxSeconds;
    this.items = [];
  }

  push(t, value) {
    this.items.push({ t, value });
    const oldest = t - this.maxSeconds;
    while (this.items.length > 2 && this.items[1].t <= oldest) this.items.shift();
  }

  /** Latest value recorded at or before time t (or the oldest one held). */
  read(t) {
    let found = this.items[0];
    for (const item of this.items) {
      if (item.t <= t) found = item; else break;
    }
    return found ? found.value : undefined;
  }
}

/** Total delay between analysis and hearing, in seconds, clamped to 0..0.5. */
export function playbackDelay(audioCtx, userOffsetMs = 0) {
  const out = audioCtx && Number.isFinite(audioCtx.outputLatency) ? audioCtx.outputLatency : 0;
  const base = audioCtx && Number.isFinite(audioCtx.baseLatency) ? audioCtx.baseLatency : 0;
  return Math.min(Math.max(out + base + userOffsetMs / 1000, 0), 0.5);
}
