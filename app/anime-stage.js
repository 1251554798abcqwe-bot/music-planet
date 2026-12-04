// 动漫 visual mode: the user's own anime picture (image, GIF or short video
// loop) sits where the orb would be and moves with the same rhythm signals —
// the kick swell, the bass pulse and the breathing — so it obeys the calm-
// motion rule: one steady swell per kick, light-only reactions for the rest.
//
// The picture is stored locally in IndexedDB (never uploaded anywhere), so it
// is still there next time Nebula opens.

const DB_NAME = 'nebula-anime';
const STORE = 'media';
const KEY = 'current';
export const MAX_MEDIA_BYTES = 200 * 1024 * 1024;   // 200 MB: room for a video loop

export function isSupportedMedia(file) {
  if (!file) return false;
  return /^image\//.test(file.type) || file.type === 'video/mp4' || file.type === 'video/webm';
}

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveAnimeMedia(file) {
  const db = await openDb();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put({ blob: file, type: file.type, name: file.name || '' }, KEY);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function loadAnimeMedia() {
  const db = await openDb();
  const rec = await new Promise((resolve, reject) => {
    const req = db.transaction(STORE).objectStore(STORE).get(KEY);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return rec;
}

/**
 * How the picture moves this frame. Pure so it can be tested.
 *  - scale: one swell per kick (ring) plus a small bass pulse and breathing,
 *    softly capped at +8% so the picture never jumps.
 *  - bob: a slow float (px), independent of loudness, so it never stands dead still.
 *  - glow / bright: light reacts to kicks, snares, hats and the beat grid.
 */
export function animeMotion({ ring = 0, bassPulse = 0, breathe = 0, time = 0,
  beatFlash = 0, snare = 0, hat = 0, grid = 0, energy = 0 } = {}) {
  const grow = ring * 0.38 + bassPulse * 0.25 + breathe * 0.25;
  const scale = 1 + 0.08 * Math.tanh(Math.max(-0.5, grow) / 0.08);
  const bob = Math.sin(time * 0.55) * 5 + Math.sin(time * 0.31 + 1.3) * 3;
  const glow = Math.min(1, 0.28 + energy * 0.35 + beatFlash * 0.45 + snare * 0.18 + grid * 0.08 + hat * 0.05);
  const bright = 1 + Math.min(0.14, beatFlash * 0.12 + snare * 0.04);
  return { scale, bob, glow, bright };
}

/** Soft drifting petals drawn on a 2D canvas; a kick briefly lifts the wind. */
export class PetalField {
  constructor(canvas, count = 42) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.count = count;
    this.petals = [];
    this.w = 0; this.h = 0; this.dpr = 1;
    this.wind = 1;
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth, h = window.innerHeight;
    if (w === this.w && h === this.h && dpr === this.dpr) return;
    this.w = w; this.h = h; this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    if (!this.petals.length) for (let i = 0; i < this.count; i++) this.petals.push(this.spawn(true));
  }

  spawn(anywhere) {
    const size = 5 + Math.random() * 7;
    return {
      x: anywhere ? Math.random() * this.w : -20 - Math.random() * 80,
      y: anywhere ? Math.random() * this.h : Math.random() * this.h * 0.8 - 40,
      vx: 18 + Math.random() * 22, vy: 10 + Math.random() * 16,
      size, rot: Math.random() * Math.PI * 2, spin: (Math.random() - 0.5) * 1.6,
      sway: Math.random() * Math.PI * 2, depth: 0.45 + Math.random() * 0.55,
    };
  }

  /** dt in seconds; push = how much the music is pushing the wind (0..1+). */
  update(dt, push, tint) {
    this.resize();
    const target = 1 + push * 2.2;
    this.wind += (target - this.wind) * (1 - Math.exp(-dt / (target > this.wind ? 0.12 : 0.9)));
    const { ctx, dpr } = this;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);
    for (let i = 0; i < this.petals.length; i++) {
      const p = this.petals[i];
      p.sway += dt * 1.1;
      p.x += (p.vx * this.wind + Math.sin(p.sway) * 12) * p.depth * dt;
      p.y += (p.vy + Math.cos(p.sway * 0.8) * 6) * p.depth * dt;
      p.rot += p.spin * dt * (0.6 + this.wind * 0.4);
      if (p.x > this.w + 30 || p.y > this.h + 30) this.petals[i] = this.spawn(false);
      const s = p.size * p.depth;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.scale(1, 0.55 + 0.45 * Math.abs(Math.sin(p.sway)));   // tumbling
      ctx.globalAlpha = 0.22 + p.depth * 0.38;
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, s);
      g.addColorStop(0, 'rgba(255,246,250,0.95)');
      g.addColorStop(1, tint);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(0, 0, s, s * 0.62, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  clear() {
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }
}

// ── GIFs that follow the music ────────────────────────────────────────
// A GIF normally plays at its own speed. Here its frames are decoded and
// shown by the beat clock instead: one loop of the GIF lasts a whole number
// of beats (1, 2, 4 … whichever is closest to its natural length), and the
// loop restarts exactly on a beat. A dance loop therefore dances in time.

export const LOOP_BEATS = [0.5, 1, 2, 4, 8, 16];

/** Beats one loop should span: the option closest (as a ratio) to the GIF's natural length. */
export function loopBeats(loopSeconds, beatSeconds) {
  if (!(loopSeconds > 0) || !(beatSeconds > 0)) return 1;
  const natural = loopSeconds / beatSeconds;
  return LOOP_BEATS.reduce((best, b) => (Math.abs(Math.log(b / natural)) < Math.abs(Math.log(best / natural)) ? b : best), 1);
}

/** Index of the frame showing at time t (seconds, already wrapped into the loop). */
export function frameAt(durations, t) {
  let acc = 0;
  for (let i = 0; i < durations.length; i++) { acc += durations[i]; if (t < acc) return i; }
  return durations.length - 1;
}

/**
 * Which frame to show now.
 *   durations: seconds per frame; beat: { position (beats, continuous), seconds, locked }
 *   freeTime:  seconds of wall-clock playback, used while no tempo is locked.
 */
export function syncedFrame(durations, beat, freeTime) {
  const total = durations.reduce((a, b) => a + b, 0);
  if (!(total > 0)) return 0;
  if (!beat || !beat.locked) return frameAt(durations, ((freeTime % total) + total) % total);
  const span = loopBeats(total, beat.seconds);
  const pos = (((beat.position / span) % 1) + 1) % 1;
  return frameAt(durations, pos * total + 1e-9);
}

/**
 * Decodes an animated image into frames. Resolves null when the browser cannot
 * decode it, it has a single frame, or it would use too much memory.
 */
export async function decodeAnimation(blob, { maxFrames = 300, maxPixels = 160e6 } = {}) {
  if (typeof ImageDecoder === 'undefined') return null;
  try {
    const dec = new ImageDecoder({ data: await blob.arrayBuffer(), type: blob.type });
    await dec.tracks.ready;
    const track = dec.tracks.selectedTrack;
    const n = track?.frameCount || 0;
    if (!track?.animated || n < 2 || n > maxFrames) { dec.close(); return null; }
    const frames = [], durations = [];
    let w = 0, h = 0;
    for (let i = 0; i < n; i++) {
      const { image } = await dec.decode({ frameIndex: i });
      w = image.displayWidth; h = image.displayHeight;
      if (w * h * n > maxPixels) { image.close(); frames.forEach(f => f.close()); dec.close(); return null; }
      durations.push(Math.max(0.02, (image.duration || 100000) / 1e6));
      frames.push(await createImageBitmap(image));
      image.close();
    }
    dec.close();
    return { frames, durations, width: w, height: h };
  } catch (_) { return null; }
}
