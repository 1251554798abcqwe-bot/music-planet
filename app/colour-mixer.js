// Colour mixer: turns the raw colours found on a cover into the set of colours
// the scene actually uses, each one tuned to look good glowing on a dark sky.
//
// Why raw cover colours are not used directly:
//  - Hues are not equally bright to the eye. Pure blue or violet at the same
//    HSL lightness as yellow looks dim and heavy on black; pure green and pure
//    red look harsh at full saturation. Each hue gets its own lightness and a
//    saturation ceiling (HUE_CURVE below).
//  - The "second colour" should give contrast. It is chosen for hue distance
//    from the main colour as well as for how much of the cover it fills.
//  - Mixing two colours through RGB passes through grey. Mixes here travel
//    around the hue wheel (shortest way) and hold their saturation.
//
// All functions are pure; HSL triples are [h, s, l] in 0..1.
import { hueDistance } from './palette.js';

// hue → [lightness for a glowing line, saturation ceiling]
const HUE_CURVE = [
  [0.00, 0.58, 0.90],  // red: slightly lifted, not fire-engine
  [0.08, 0.57, 0.95],  // orange
  [0.16, 0.56, 0.95],  // yellow
  [0.25, 0.53, 0.84],  // lime
  [0.33, 0.52, 0.76],  // green: full saturation is harsh
  [0.45, 0.52, 0.82],  // teal
  [0.52, 0.55, 0.90],  // cyan
  [0.60, 0.62, 0.95],  // blue: needs lifting to glow
  [0.68, 0.65, 0.92],  // indigo
  [0.76, 0.65, 0.90],  // violet
  [0.85, 0.61, 0.90],  // magenta
  [0.93, 0.61, 0.92],  // pink
  [1.00, 0.58, 0.90],
];

const wrap = h => (h >= 0 && h < 1 ? h : ((h % 1) + 1) % 1);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** [lightness, saturationCeiling] for a hue, interpolated along HUE_CURVE. */
export function hueCurve(h) {
  h = wrap(h);
  for (let i = 1; i < HUE_CURVE.length; i++) {
    const a = HUE_CURVE[i - 1], b = HUE_CURVE[i];
    if (h <= b[0]) {
      const t = (h - a[0]) / (b[0] - a[0]);
      return [a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    }
  }
  return [HUE_CURVE[0][1], HUE_CURVE[0][2]];
}

/**
 * A cover colour tuned to glow well: its own hue, the lightness that suits that
 * hue, and its saturation boosted but kept under that hue's ceiling. `muted`
 * covers (near-greyscale) stay soft instead of being forced vivid.
 */
export function tune([h, s], { muted = false } = {}) {
  const [l, cap] = hueCurve(h);
  // Near-greyscale covers: pale and soft (champagne, silver, sage), because a
  // dim low-saturation colour reads as brown or mud on a dark sky.
  const sat = muted ? clamp(s * 1.2, 0.22, 0.38) : clamp(s * 1.4, Math.min(0.78, cap), cap);
  return [wrap(h), sat, muted ? Math.min(0.74, l + 0.10) : l];
}

/** Mix two colours around the hue wheel (shortest way); saturation never dips below the lower of the two. */
export function mixHue(a, b, t) {
  let dh = wrap(b[0] - a[0]); if (dh > 0.5) dh -= 1;
  return [wrap(a[0] + dh * t), a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/**
 * Chooses the main and second colour from scored clusters
 * [{ hsl, share, vivid, score }] (best score first is not required).
 * The second colour is the one that best combines presence on the cover with
 * hue distance from the main colour; near-identical hues (< 0.08) never qualify.
 */
export function pickPair(clusters) {
  const sorted = [...clusters].sort((p, q) => q.score - p.score);
  const main = sorted[0];
  if (!main) return { main: null, second: null };
  let second = null, best = 0;
  for (const c of sorted.slice(1)) {
    const d = hueDistance(c.hsl[0], main.hsl[0]);
    if (d < 0.08 || c.vivid < 0.10) continue;
    // Distance counts up to a third of the wheel; beyond that it is all "contrasting".
    const value = c.score * (0.35 + Math.min(d, 0.33) * 2.6);
    if (value > best) { best = value; second = c; }
  }
  return { main, second };
}

/**
 * The scene's colour set from a palette { primary, secondary, vivid }.
 *   line    main glowing colour (orb lines, galaxy arms, aurora hem)
 *   line2   second glowing colour (orb's other tone, rims, clouds)
 *   blend   half-way between them around the wheel, a little lighter (highlights)
 *   deep    very dark tone of the second colour (orb interior)
 *   glow    second colour, slightly deeper (rings, halo, glow light)
 *   ui      main colour adjusted for buttons and text on dark panels
 *   ui2     lighter companion for ui
 */
export function mixScene(palette) {
  const muted = palette.vivid === false;
  let p = tune(palette.primary, { muted });
  let s = tune(palette.secondary, { muted });
  // One-colour covers: open the pair up to a neighbouring hue so there are still two tones.
  if (hueDistance(p[0], s[0]) < 0.06) s = tune([p[0] + 0.09, palette.primary[1]], { muted });
  // Highlight tone. Neighbouring colours meet half-way round the wheel; for
  // contrasting pairs the half-way hue belongs to neither (blue + orange would
  // give green), so the highlight is a pale tint of the main colour instead.
  const apart = hueDistance(p[0], s[0]);
  const blend = apart <= 0.22 ? mixHue(p, s, 0.5) : [p[0], p[1] * 0.7, p[2]];
  blend[2] = Math.min(0.76, blend[2] + (apart <= 0.22 ? 0.06 : 0.12));
  return {
    line: p,
    line2: s,
    blend,
    deep: [s[0], Math.min(0.9, s[1] + 0.1), 0.13],
    glow: [s[0], Math.min(s[1], 0.88), muted ? 0.5 : Math.max(0.44, s[2] - 0.12)],
    ui: [p[0], Math.min(p[1], 0.78), clamp(p[2], 0.56, 0.66)],
    ui2: [p[0], Math.min(p[1] * 0.85, 0.66), Math.min(0.76, clamp(p[2], 0.56, 0.66) + 0.12)],
  };
}
