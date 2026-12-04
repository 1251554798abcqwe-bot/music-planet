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
  snare:  [1800, 5000],   // snare crack / clap — back-beat detection
  hat:    [8000, 15000],  // hi-hats and shakers — subdivision detection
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
    this.snareFlux = 0; this.hatFlux = 0;
    this.rawFlux = 0; this.rawKick = 0; this.rawSnare = 0; this.rawHat = 0;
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

    let rawFlux = 0, rawKick = 0, rawSnare = 0, rawHat = 0;
    if (this.prevOnset) {
      rawFlux = Math.min(positiveFlux(onset, this.prevOnset, this.allRange) / 60, 1);
      rawKick = Math.min(positiveFlux(onset, this.prevOnset, r.kick) / 48, 1);
      rawHat = Math.min(positiveFlux(onset, this.prevOnset, r.hat) / 36, 1);
      // Cymbals and hats also splash into the snare band; subtracting part of
      // the hat-band flux keeps hats from reading as snares (0.75 tested on
      // real Web Audio: 0.5 let hats through, 1.1 started missing snares).
      rawSnare = Math.max(0, Math.min(positiveFlux(onset, this.prevOnset, r.snare) / 40, 1) - 0.75 * rawHat);
    } else {
      this.prevOnset = new Uint8Array(onset.length);
    }
    this.prevOnset.set(onset);
    // Unsmoothed per-frame onset strengths (for tempo analysis).
    this.rawFlux = rawFlux; this.rawKick = rawKick; this.rawSnare = rawSnare; this.rawHat = rawHat;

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
    this.snareFlux = env(this.snareFlux, rawSnare, 0.85, 0.3);
    this.hatFlux = env(this.hatFlux, rawHat, 0.9, 0.4);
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
      snareFlux: this.snareFlux, hatFlux: this.hatFlux,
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
  constructor({ ratio = 1.45, floor = 0.045, meanTau = 0.7, minGap = 0.1 } = {}) {
    this.minGap = minGap;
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
    this.cooldown = Math.max(this.minGap, this.interval * 0.38);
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
    this.attackTau = 0.022;   // colour character: lively colours swell faster
    this.releaseMul = 1;      // and gentle colours let go more slowly
  }

  strike(amount, beatInterval) {
    this.target = Math.max(this.target, amount);
    // Decay to ~5% by the next beat: e^(-interval / tau) = 0.05 → tau = interval / 3.
    this.decayTau = Math.min(Math.max(beatInterval / 3 * this.releaseMul, 0.06), 0.42);
  }

  update(dt) {
    // Fast attack towards the strike, then exponential release.
    this.value += (this.target - this.value) * (1 - Math.exp(-dt / this.attackTau));
    this.target *= Math.exp(-dt / this.decayTau);
    if (this.value < 1e-4 && this.target < 1e-4) this.value = this.target = 0;
    return this.value;
  }
}

/**
 * Beat clock: estimates tempo and beat phase from onset times, so visuals can
 * move on the beat grid — including through quiet passages where no kick is
 * detected for a while.
 *
 *  - Period: inter-onset intervals are folded into 0.33–1.0 s (60–180 BPM) by
 *    halving/doubling, then the most supported value wins (a 10 ms histogram
 *    with neighbour smoothing), so missed kicks and off-beat hits don't pull it.
 *  - Phase: a phase-locked loop. Each onset close to the predicted grid nudges
 *    the grid halfway towards it; onsets far off the grid are ignored.
 *  - Confidence (0..1): of the grid beats in the last 4 s, the share that had an
 *    onset on them (stray off-beat hits don't count against it); it fades when
 *    nothing has matched for a few seconds, so visuals can back off.
 */
/**
 * Tempo from the rhythm of the whole mix.
 *
 * The onset strength (full-band spectral flux, one value per frame) is kept
 * for the last `windowSec` seconds at a fixed rate. The tempo is the lag at
 * which that signal best repeats — scored not only at the lag itself but at
 * 2, 3 and 4 times it (a real beat period repeats at its multiples; a 4/3 or
 * 3/2 mistake does not) and weighted by a broad preference around 118 BPM.
 *
 * Measured on five real songs (Dec 2026): the previous estimate, built from
 * gaps between detected kicks, wandered between 68 and 174 BPM within a song;
 * this one held 135.0 / 103 / 96.1 / 95.5 for songs listed at 135 / 103 / 96 /
 * 95. A song listed at 171 first read 85.8 (half-time); the kick-based
 * half/double check in update() now brings it to 171.6.
 *
 * Note on resampling: frames arrive at ~60 Hz, the buffer runs at 100 Hz. Each
 * slot takes the latest value (sample-and-hold). Writing a value once and
 * zeros in between adds a strong false repeat every 50 ms.
 */
export class TempoEstimator {
  constructor({ rate = 100, windowSec = 10, minBpm = 70, maxBpm = 185 } = {}) {
    this.rate = rate; this.minBpm = minBpm; this.maxBpm = maxBpm;
    this.n = Math.round(rate * windowSec);
    this.buf = new Float32Array(this.n);
    this.kbuf = new Float32Array(this.n);   // kick-band onset strength, for the half/double check
    this.x = new Float32Array(this.n);
    this.maxLag = Math.ceil(rate * 60 / minBpm * 4) + 2;
    this.acf = new Float32Array(this.maxLag + 2);
    this.reset();
  }

  reset() {
    this.buf.fill(0); this.kbuf.fill(0); this.w = 0; this.filled = 0; this.acc = 0;
    this.bpm = 0; this.base = 0; this.pending = 0; this.pendingCount = 0;
    this.double = false; this.doubleVotes = 0;
  }

  /** One frame: dt seconds since the last, v = onset strength now, kick = kick-band onset strength (optional). */
  push(dt, v, kick = 0) {
    this.acc += Math.min(dt, 0.25);
    const step = 1 / this.rate;
    while (this.acc >= step) {
      this.acc -= step;
      this.buf[this.w] = v;
      this.kbuf[this.w] = kick;
      this.w = (this.w + 1) % this.n;
      if (this.filled < this.n) this.filled++;
    }
  }

  /** Raw estimate for the current window: { bpm, score } or null (too little signal). */
  estimate() {
    const { filled, n, rate, x, acf } = this;
    // Under ~7 s the window holds too few bars; early guesses were often the
    // 4/3 error (128 for a 96 BPM song in its first seconds).
    if (filled < rate * 7) return null;
    let mean = 0;
    for (let i = 0; i < filled; i++) { x[i] = this.buf[(this.w - filled + i + n) % n]; mean += x[i]; }
    mean /= filled;
    let a0 = 0;
    for (let i = 0; i < filled; i++) { x[i] -= mean; a0 += x[i] * x[i]; }
    if (a0 < 1e-6) return null;
    const maxLag = Math.min(filled - 1, this.maxLag);
    for (let L = 1; L <= maxLag; L++) {
      let sum = 0;
      for (let i = L; i < filled; i++) sum += x[i] * x[i - L];
      acf[L] = sum / a0 * (filled / (filled - L));
    }
    const at = (L) => { const i = Math.floor(L), f = L - i; return i + 1 <= maxLag ? acf[i] * (1 - f) + acf[i + 1] * f : 0; };
    let best = null;
    for (let L = rate * 60 / this.maxBpm; L <= rate * 60 / this.minBpm; L += 0.25) {
      const comb = at(L) + 0.8 * at(2 * L) + 0.6 * at(3 * L) + 0.6 * at(4 * L);
      const bpm = 60 * rate / L;
      const score = comb * Math.exp(-0.5 * (Math.log2(bpm / 118) / 0.9) ** 2);
      if (!best || score > best.score) best = { bpm, score };
    }
    if (!best || best.score <= 0.15) return null;
    // Half or double? The prior favours ~118 BPM, so a 171 BPM song scores best at 85.5.
    // What tells them apart is the kick drum: if it repeats just as strongly at half the
    // chosen beat as at the whole beat, the kicks fall on every half-beat, and the real
    // tempo is double. Hi-hats on the half-beat do not trigger this; only kicks count.
    const L = rate * 60 / best.bpm;
    if (best.bpm * 2 <= this.maxBpm) {
      const ratio = this._kickRepeat(L / 2, filled) / Math.max(1e-6, this._kickRepeat(L, filled));
      best.kickRatio = ratio;   // update() decides; one window is not enough evidence
    }
    return best;
  }

  /** Normalised autocorrelation of the kick-band signal at a (fractional) lag. */
  _kickRepeat(lag, filled) {
    const { n, kbuf } = this;
    let mean = 0;
    for (let i = 0; i < filled; i++) mean += kbuf[(this.w - filled + i + n) % n];
    mean /= filled;
    const v = (i) => kbuf[(this.w - filled + i + n) % n] - mean;
    let a0 = 0; for (let i = 0; i < filled; i++) a0 += v(i) ** 2;
    if (a0 < 1e-9) return 0;
    const one = (Lg) => { let sum = 0; for (let i = Lg; i < filled; i++) sum += v(i) * v(i - Lg); return sum / a0 * (filled / (filled - Lg)); };
    const i0 = Math.floor(lag), f = lag - i0;
    // take the best of the neighbouring lags: a kick is a few samples wide
    return Math.max(one(i0) * (1 - f) + one(i0 + 1) * f, one(Math.max(1, i0 - 1)), one(i0 + 2));
  }

  /**
   * Steady tempo for the visuals: follows small drifts at once, but only jumps
   * to a different tempo after three estimates in a row agree on it.
   * Call a few times a second; returns the current BPM (0 until known).
   */
  update() {
    const e = this.estimate();
    if (!e) return this.bpm;
    // Half/double: four estimates in a row (2 s) with kicks on every half-beat settle it
    // for the rest of the song. Sections with a sparser kick do not undo it: a song does
    // not halve its tempo when the drums thin out.
    if (!this.double && e.kickRatio !== undefined) {
      this.doubleVotes = e.kickRatio > 0.8 ? this.doubleVotes + 1 : 0;
      if (this.doubleVotes >= 4) this.double = true;
    }
    if (!this.base) {
      // First value: wait for two estimates that agree, so one odd early window
      // (a song's first seconds) is never shown as the tempo.
      if (this.pending && Math.abs(e.bpm - this.pending) / this.pending < 0.03) this.base = e.bpm;
      else this.pending = e.bpm;
    } else if (Math.abs(e.bpm - this.base) / this.base < 0.03) {
      this.base += (e.bpm - this.base) * 0.3; this.pendingCount = 0;
    } else if (this.pending && Math.abs(e.bpm - this.pending) / this.pending < 0.03) {
      if (++this.pendingCount >= 3) { this.base = e.bpm; this.pendingCount = 0; this.pending = 0; }
    } else { this.pending = e.bpm; this.pendingCount = 1; }
    const k = this.double && this.base * 2 <= this.maxBpm ? 2 : 1;
    this.bpm = this.base * k;
    return this.bpm;
  }
}

export class TempoTracker {
  constructor() {
    this.onsets = [];
    this.period = 0.5;
    this.anchor = 0;      // time of a beat on the grid
    this.matches = [];    // times of recent onsets that landed on the grid
    this.lastMatch = -Infinity;
    this.locked = false;
  }

  static fold(ioi) {
    if (!(ioi > 0.08)) return null;
    while (ioi < 0.33) ioi *= 2;
    while (ioi > 1.0) ioi /= 2;
    return ioi;
  }

  estimatePeriod() {
    const times = this.onsets;
    const votes = new Map();
    // Every pair within 2 s votes, so a missed beat still contributes.
    for (let i = 0; i < times.length; i++) {
      for (let j = i + 1; j < times.length && times[j] - times[i] < 2.05; j++) {
        const gap = times[j] - times[i];
        for (let k = 1; k <= 4; k++) {
          const p = gap / k;
          if (p < 0.33 || p > 1.0) continue;
          const bin = Math.round(p * 100);
          votes.set(bin, (votes.get(bin) || 0) + 1 / k);
        }
      }
    }
    let best = 0, bestScore = 0;
    for (const [bin, v] of votes) {
      const score = v + 0.5 * ((votes.get(bin - 1) || 0) + (votes.get(bin + 1) || 0));
      if (score > bestScore) { bestScore = score; best = bin; }
    }
    if (!best) return null;
    // Refine: average of the gaps that voted for the winning bin.
    let sum = 0, n = 0;
    for (let i = 0; i < times.length; i++) {
      for (let j = i + 1; j < times.length && times[j] - times[i] < 2.05; j++) {
        const gap = times[j] - times[i];
        for (let k = 1; k <= 4; k++) {
          const p = gap / k;
          if (Math.abs(p * 100 - best) <= 1.5) { sum += p; n++; }
        }
      }
    }
    return n ? sum / n : best / 100;
  }

  /** A new song started: report no confidence until its tempo has been measured. */
  awaitTempo() { this.awaiting = true; this.onsets = []; this.matches = []; this.lastMatch = -Infinity; this.locked = false; }

  /** Use this beat period (seconds), measured elsewhere. Keeps the beat phase continuous at time t. */
  setPeriod(period, t) {
    if (!(period > 0.2 && period < 1.5)) return;
    this.external = true; this.awaiting = false;
    if (Math.abs(period - this.period) < 1e-4) return;
    // Re-anchor on the most recent grid beat so the phase does not jump.
    this.anchor += Math.floor((t - this.anchor) / this.period) * this.period;
    this.period = period;
  }

  /** Feed an onset (e.g. a detected kick) at time t seconds. */
  onset(t) {
    this.onsets.push(t);
    while (this.onsets.length && t - this.onsets[0] > 6) this.onsets.shift();
    // With a period supplied from TempoEstimator the tracker only keeps the
    // phase; otherwise it falls back to estimating from the gaps between onsets.
    const est = this.external ? null : (this.onsets.length >= 3 ? this.estimatePeriod() : null);
    if (est) this.period += (est - this.period) * (this.locked ? 0.35 : 1);

    // Phase error to the nearest predicted beat, as a fraction of a period.
    const beats = (t - this.anchor) / this.period;
    const err = (beats - Math.round(beats)) * this.period;
    const onGrid = Math.abs(err) < this.period * 0.18;
    if (!this.locked) {
      this.anchor = t;
      this.locked = this.onsets.length >= 3;
    } else if (onGrid) {
      this.anchor = t - err * 0.5;   // move the grid halfway to the onset
    } else if (t - this.lastMatch > 2.5) {
      this.anchor = t;               // lost the grid — re-anchor on this onset
    }
    if (onGrid || !this.locked) {
      this.lastMatch = t;
      this.matches.push(t);
      while (this.matches.length && t - this.matches[0] > 4) this.matches.shift();
    }
  }

  /** Position within the current beat, 0 at the beat → 1 just before the next. */
  phase(t) {
    const b = (t - this.anchor) / this.period;
    return b - Math.floor(b);
  }

  /** Integer beat count since the anchor (increments on each grid beat). */
  beatIndex(t) {
    return Math.floor((t - this.anchor) / this.period + 1e-6);
  }

  get bpm() { return 60 / this.period; }

  confidence(t) {
    if (!this.locked || this.awaiting) return 0;
    const recent = this.matches.filter(m => t - m <= 4).length;
    const expected = Math.max(1, Math.min(4, t - (this.onsets[0] ?? t)) / this.period);
    const share = Math.min(1, recent / expected);
    const silence = Math.max(0, t - this.lastMatch - 2);
    return share * Math.exp(-silence / 3);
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
// Look-ahead. The sound is sent to the speakers LOOKAHEAD seconds after it is
// analysed (a DelayNode on the output path), so the visuals know about every
// kick before it is heard. A reaction to a kick cannot start before the kick
// is detected, and then needs a few tens of milliseconds to become visible;
// without look-ahead that made every hit land late on wired output. With it,
// the swell starts REACTION_LEAD seconds before the kick is heard, so it peaks
// on the kick.
/**
 * Keeps beat-driven light inside the WCAG 2.3.1 limit: no more than three flashes in any
 * one-second period. Each light trigger (kick flash, snare accent, grid glow) asks for a
 * gain; the first `maxPerSecond` in any second get 1, further ones get `quiet`, which
 * keeps them a faint shimmer instead of a flash. Movement is not limited, only light.
 */
export class FlashLimiter {
  constructor(maxPerSecond = 3, quiet = 0.25) { this.max = maxPerSecond; this.quiet = quiet; this.times = []; }
  gain(now) {
    while (this.times.length && now - this.times[0] >= 1) this.times.shift();
    if (this.times.length >= this.max) return this.quiet;
    this.times.push(now);
    return 1;
  }
  reset() { this.times.length = 0; }
}

export const LOOKAHEAD = 0.10;
export const REACTION_LEAD = 0.045;

export function playbackDelay(audioCtx, userOffsetMs = 0, lookahead = 0, lead = 0) {
  const out = audioCtx && Number.isFinite(audioCtx.outputLatency) ? audioCtx.outputLatency : 0;
  const base = audioCtx && Number.isFinite(audioCtx.baseLatency) ? audioCtx.baseLatency : 0;
  return Math.min(Math.max(out + base + lookahead - lead + userOffsetMs / 1000, 0), 0.6);
}
