// Album-art palette extraction for Nebula.
// Pure functions (no DOM) so they are unit-tested in test/palette.test.mjs.
//
// Averaging every pixel turns a two-colour cover (say orange on blue) into a
// muddy middle colour that appears nowhere on the cover. Instead, pixels are
// clustered with k-means and the clusters are scored by size × vividness, so the
// scene picks up the colours people actually see on the artwork.

/** RGB 0..1 → HSL 0..1. */
export function rgbToHsl(r, g, b) {
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h / 6, s, l];
}

/** Shortest distance between two hues on the 0..1 colour wheel. */
export function hueDistance(a, b) {
  const d = Math.abs(a - b) % 1;
  return Math.min(d, 1 - d);
}

/** Deterministic k-means on RGB points (each [r, g, b] in 0..1). */
export function kmeans(points, k = 5, iterations = 12) {
  if (!points.length) return [];
  k = Math.min(k, points.length);
  // Seed with evenly spaced points after sorting by luminance — stable across runs.
  const sorted = [...points].sort((p, q) => (p[0] + p[1] + p[2]) - (q[0] + q[1] + q[2]));
  let centers = Array.from({ length: k }, (_, i) => [...sorted[Math.floor((i + 0.5) * sorted.length / k)]]);
  let assign = new Int32Array(points.length);
  for (let it = 0; it < iterations; it++) {
    for (let i = 0; i < points.length; i++) {
      let best = 0, bestD = Infinity;
      for (let c = 0; c < k; c++) {
        const dr = points[i][0] - centers[c][0], dg = points[i][1] - centers[c][1], db = points[i][2] - centers[c][2];
        const dd = dr * dr + dg * dg + db * db;
        if (dd < bestD) { bestD = dd; best = c; }
      }
      assign[i] = best;
    }
    const sums = centers.map(() => [0, 0, 0, 0]);
    for (let i = 0; i < points.length; i++) {
      const s = sums[assign[i]];
      s[0] += points[i][0]; s[1] += points[i][1]; s[2] += points[i][2]; s[3]++;
    }
    centers = sums.map((s, c) => (s[3] ? [s[0] / s[3], s[1] / s[3], s[2] / s[3]] : centers[c]));
  }
  const counts = new Array(k).fill(0);
  for (let i = 0; i < points.length; i++) counts[assign[i]]++;
  return centers.map((rgb, c) => ({ rgb, share: counts[c] / points.length }));
}

/**
 * Extracts { primary, secondary } HSL triples from RGBA pixel data
 * (e.g. ctx.getImageData(...).data of a small thumbnail).
 *  - primary:   the most prominent vivid colour (size × saturation)
 *  - secondary: the strongest colour with a clearly different hue (≥ 0.08
 *               apart); if the cover is monochrome, a neighbouring hue of the
 *               primary so the scene still has two tones.
 */
export function extractPalette(rgba, { step = 4 } = {}) {
  const points = [];
  for (let i = 0; i + 3 < rgba.length; i += step) {
    if (rgba[i + 3] < 128) continue;
    points.push([rgba[i] / 255, rgba[i + 1] / 255, rgba[i + 2] / 255]);
  }
  const fallback = { primary: [0.75, 0.9, 0.55], secondary: [0.68, 0.9, 0.45], vivid: false };
  if (!points.length) return fallback;

  const clusters = kmeans(points, 8).map(c => {
    const hsl = rgbToHsl(...c.rgb);
    // Vividness: saturation, but near-black and near-white clusters count little.
    const lightWeight = 1 - Math.abs(hsl[2] - 0.5) * 1.6;
    const vivid = hsl[1] * Math.max(lightWeight, 0);
    // Skin tones (soft orange-pink, mid lightness) fill many covers but are
    // rarely "the colour of the cover"; they count for much less.
    const skin = (hsl[0] <= 0.11 || hsl[0] >= 0.97) && hsl[1] >= 0.12 && hsl[1] <= 0.62 && hsl[2] >= 0.3 && hsl[2] <= 0.88;
    return { ...c, hsl, vivid, score: Math.sqrt(c.share) * vivid * (skin ? 0.3 : 1) };
  }).filter(c => c.share > 0.012);

  clusters.sort((a, b) => b.score - a.score);
  const top = clusters[0];
  if (!top || top.vivid < 0.06) {
    // Greyscale cover: keep the hue it leans towards but mark it as muted.
    const avg = points.reduce((s, p) => [s[0] + p[0], s[1] + p[1], s[2] + p[2]], [0, 0, 0]).map(v => v / points.length);
    const [h, s] = rgbToHsl(...avg);
    return { primary: [h, Math.max(s, 0.35), 0.55], secondary: [(h + 0.06) % 1, Math.max(s, 0.3), 0.45], vivid: false };
  }
  // Second colour: weighed by presence AND hue distance from the main colour,
  // so a cover with (say) a blue sky, teal shadows and a pink figure gives
  // blue + pink rather than blue + its neighbour teal.
  let second = null, best = 0;
  for (const c of clusters.slice(1)) {
    const d = hueDistance(c.hsl[0], top.hsl[0]);
    if (d < 0.08 || c.vivid < 0.10) continue;
    const value = c.score * (0.35 + Math.min(d, 0.33) * 2.6);
    if (value > best) { best = value; second = c; }
  }
  const secondary = second ? second.hsl : [(top.hsl[0] + 0.07) % 1, top.hsl[1], Math.max(top.hsl[2] - 0.1, 0.2)];
  return { primary: top.hsl, secondary, vivid: true, clusters: clusters.map(c => ({ hsl: c.hsl, share: c.share, score: c.score })) };
}
