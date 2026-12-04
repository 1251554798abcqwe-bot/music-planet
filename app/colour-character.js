// Colour character: each colour moves in its own way.
//
// The colour mixer decides what a cover's colours look like; this decides how
// they behave. Three traits (0..1) come from the hue and its saturation:
//
//   energy    how lively the colour is (arousal). In colour research arousal
//             rises from blue and green to red, and with saturation
//             (Wilms & Oberfeld 2018; Valdez & Mehrabian 1994).
//   softness  how gentle it is: pink (love, pleasure) at one end, red (love and
//             anger) at the other (associations from Jonauskaite et al. 2020).
//   sparkle   how playful it is: yellow is joy and orange amusement in the same
//             survey, so they get the most sparks.
//
// Near-grey covers are quiet whatever their hue (grey: sadness, disappointment).
// The traits become gentle multipliers for things the scene already does — how
// fast it turns, how sharp the spikes are, how deep it breathes, how many sparks
// a kick throws, how snappy the swell is, how wide the glow spreads. They never
// add new motion and never change colour, so the calm-motion rules still hold.
//
// All functions are pure; HSL triples are [h, s, l] in 0..1.

//   hue   energy softness sparkle  name
const ANCHORS = [
  [0.00, 1.00, 0.15, 0.40, '热烈'],   // red
  [0.08, 0.82, 0.35, 0.90, '俏皮'],   // orange
  [0.16, 0.74, 0.40, 1.00, '明快'],   // yellow
  [0.25, 0.55, 0.50, 0.55, '清新'],   // lime
  [0.36, 0.34, 0.65, 0.30, '安宁'],   // green
  [0.50, 0.30, 0.70, 0.30, '清澈'],   // cyan
  [0.60, 0.20, 0.75, 0.20, '沉静'],   // blue
  [0.70, 0.30, 0.75, 0.30, '深邃'],   // indigo
  [0.78, 0.45, 0.72, 0.45, '梦幻'],   // violet
  [0.86, 0.70, 0.55, 0.55, '妩媚'],   // magenta
  [0.93, 0.60, 0.92, 0.65, '温柔'],   // pink
  [1.00, 1.00, 0.15, 0.40, '热烈'],
];

const wrap = h => (h >= 0 && h < 1 ? h : ((h % 1) + 1) % 1);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const lerp = (a, b, t) => a + (b - a) * t;

/** Traits { energy, softness, sparkle, name } of one colour. */
export function traits([h, s], { muted = false } = {}) {
  h = wrap(h);
  let a = ANCHORS[0], b = ANCHORS[1];
  for (let i = 1; i < ANCHORS.length; i++) { if (h <= ANCHORS[i][0]) { a = ANCHORS[i - 1]; b = ANCHORS[i]; break; } }
  const t = (h - a[0]) / (b[0] - a[0]);
  // Saturation: a pale version of any colour is calmer and softer than a vivid one.
  const vivid = muted ? 0 : clamp((s - 0.15) / 0.55, 0, 1);
  const energy = lerp(0.12, lerp(a[1], b[1], t), vivid);
  const softness = lerp(0.85, lerp(a[2], b[2], t), vivid);
  const sparkle = lerp(0.08, lerp(a[3], b[3], t), vivid);
  const name = vivid < 0.25 ? '素净' : (t < 0.5 ? a[4] : b[4]);
  return { energy, softness, sparkle, name };
}

/**
 * The scene's character from a palette { primary, secondary, vivid }: the main
 * colour leads (70%), the second colour tints it (30%). Returns the traits plus
 * multipliers, each 1 for a middling colour:
 *   spin     turning speed                0.75 .. 1.35
 *   spike    surface spike height         0.65 .. 1.25
 *   breathe  breathing depth              0.85 .. 1.30
 *   breatheRate  breathing speed          0.75 .. 1.20
 *   sparks   sparks per kick              0.55 .. 1.60
 *   attack   swell attack time (s)        0.018 .. 0.032  (lively = snappier)
 *   release  swell release time factor    0.85 .. 1.30    (gentle = longer)
 *   glow     bloom radius                 0.42 .. 0.64    (gentle = wider, softer)
 */
export function character(palette) {
  const muted = palette.vivid === false;
  const p = traits(palette.primary, { muted }), q = traits(palette.secondary, { muted });
  const energy = p.energy * 0.7 + q.energy * 0.3;
  const softness = p.softness * 0.7 + q.softness * 0.3;
  const sparkle = p.sparkle * 0.7 + q.sparkle * 0.3;
  return {
    name: p.name, energy, softness, sparkle,
    spin: 0.75 + 0.6 * energy,
    spike: clamp(0.8 + 0.5 * energy - 0.15 * softness, 0.65, 1.25),
    breathe: 0.85 + 0.45 * softness,
    breatheRate: 1.2 - 0.45 * softness,
    sparks: 0.55 + 1.05 * sparkle,
    attack: 0.032 - 0.014 * energy,
    release: 0.85 + 0.45 * softness,
    glow: 0.42 + 0.22 * softness,
  };
}

/** Eases every numeric field of `cur` toward `target` (k = 0..1 share per call). */
export function easeCharacter(cur, target, k) {
  for (const key in target) if (typeof target[key] === 'number') cur[key] = (cur[key] ?? target[key]) + (target[key] - (cur[key] ?? target[key])) * k;
  cur.name = target.name;
  return cur;
}

export const NEUTRAL = Object.freeze({ name: '', energy: 0.5, softness: 0.5, sparkle: 0.5, spin: 1, spike: 1, breathe: 1, breatheRate: 1, sparks: 1, attack: 0.022, release: 1, glow: 0.5 });
