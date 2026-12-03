import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rgbToHsl, hueDistance, kmeans, extractPalette } from '../app/palette.js';

// Builds RGBA data from [count, [r,g,b]] runs (0..255).
function image(runs) {
  const out = [];
  for (const [n, [r, g, b]] of runs) for (let i = 0; i < n; i++) out.push(r, g, b, 255);
  return new Uint8ClampedArray(out);
}

test('rgbToHsl matches known colours', () => {
  assert.deepEqual(rgbToHsl(1, 0, 0), [0, 1, 0.5]);
  const [h, s, l] = rgbToHsl(0, 0, 1);
  assert.ok(Math.abs(h - 2 / 3) < 1e-9 && s === 1 && l === 0.5);
  assert.deepEqual(rgbToHsl(0.5, 0.5, 0.5), [0, 0, 0.5]);
});

test('hueDistance wraps around the colour wheel', () => {
  assert.ok(Math.abs(hueDistance(0.95, 0.05) - 0.1) < 1e-9);
  assert.equal(hueDistance(0.2, 0.2), 0);
});

test('kmeans separates two clear colour groups', () => {
  const pts = [...Array(50).fill([1, 0.5, 0.2]), ...Array(50).fill([0.1, 0.1, 0.8])];
  const c = kmeans(pts, 2).sort((a, b) => b.rgb[0] - a.rgb[0]);
  assert.ok(Math.abs(c[0].share - 0.5) < 1e-9);
  c[0].rgb.forEach((v, i) => assert.ok(Math.abs(v - [1, 0.5, 0.2][i]) < 1e-9));
});

test('an orange-on-blue cover gives orange and blue, not the purple average', () => {
  const data = image([[600, [255, 120, 50]], [900, [30, 40, 200]], [100, [10, 10, 10]]]);
  const { primary, secondary, vivid } = extractPalette(data, { step: 4 });
  assert.equal(vivid, true);
  const hues = [primary[0], secondary[0]].map(h => Math.round(h * 360));
  assert.ok(hues.some(h => h >= 10 && h <= 30), `orange missing: ${hues}`);
  assert.ok(hues.some(h => h >= 225 && h <= 245), `blue missing: ${hues}`);
  // The plain average of these pixels would be a purple (~270°) that is on neither.
  assert.ok(hues.every(h => h < 255 || h > 290));
});

test('a single-colour cover still yields two related tones', () => {
  const { primary, secondary } = extractPalette(image([[400, [20, 180, 90]]]));
  assert.ok(hueDistance(primary[0], secondary[0]) > 0.03 && hueDistance(primary[0], secondary[0]) < 0.12);
});

test('a black-and-white cover is reported as not vivid', () => {
  const r = extractPalette(image([[300, [0, 0, 0]], [300, [250, 250, 250]], [300, [128, 128, 128]]]));
  assert.equal(r.vivid, false);
  assert.equal(r.primary.length, 3);
});

test('transparent or empty images fall back safely', () => {
  assert.equal(extractPalette(new Uint8ClampedArray([255, 0, 0, 0])).vivid, false);
  assert.equal(extractPalette(new Uint8ClampedArray(0)).vivid, false);
});
