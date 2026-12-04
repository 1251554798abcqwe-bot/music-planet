import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hueCurve, tune, mixHue, pickPair, mixScene } from '../app/colour-mixer.js';
import { hueDistance, extractPalette } from '../app/palette.js';

test('each hue gets its own lightness: blue and violet are lifted above yellow and green', () => {
  assert.ok(hueCurve(0.62)[0] > hueCurve(0.16)[0]);
  assert.ok(hueCurve(0.76)[0] > hueCurve(0.33)[0]);
  assert.ok(hueCurve(0.33)[1] < hueCurve(0.08)[1], 'green has a lower saturation ceiling than orange');
  assert.deepEqual(hueCurve(1.25), hueCurve(0.25));   // wraps
});

test('tune keeps the hue, boosts washed-out colours, caps harsh ones', () => {
  const dull = tune([0.6, 0.2, 0.3]);
  assert.equal(dull[0], 0.6);
  assert.ok(dull[1] >= 0.78 && dull[2] > 0.6);
  assert.ok(tune([0.33, 1, 0.5])[1] <= 0.76 + 1e-9);
  const soft = tune([0.6, 0.1, 0.5], { muted: true });
  assert.ok(soft[1] <= 0.38 && soft[2] > 0.65, 'grey covers stay soft and pale');
});

test('mixHue goes the short way round and never through grey', () => {
  const m = mixHue([0.95, 0.9, 0.6], [0.05, 0.9, 0.6], 0.5);
  assert.ok(Math.abs(m[0] - 0) < 1e-9 || Math.abs(m[0] - 1) < 1e-9);
  assert.equal(m[1], 0.9);
});

test('the second colour is chosen for contrast, not just for size', () => {
  const clusters = [
    { hsl: [0.56, 0.6, 0.6], share: 0.4, vivid: 0.5, score: 0.32 },   // sky blue (main)
    { hsl: [0.48, 0.5, 0.3], share: 0.3, vivid: 0.34, score: 0.19 },  // teal neighbour, bigger
    { hsl: [0.93, 0.5, 0.7], share: 0.12, vivid: 0.34, score: 0.12 }, // pink, smaller
    { hsl: [0.57, 0.6, 0.5], share: 0.1, vivid: 0.6, score: 0.19 },   // same hue as main: never
  ];
  const { main, second } = pickPair(clusters);
  assert.equal(main.hsl[0], 0.56);
  assert.equal(second.hsl[0], 0.93);
});

test('scene set: two clearly different tones, a blend between them, readable UI colour', () => {
  const sc = mixScene({ primary: [0.56, 0.6, 0.6], secondary: [0.93, 0.5, 0.7], vivid: true });
  assert.ok(hueDistance(sc.line[0], sc.line2[0]) > 0.3);
  assert.ok(sc.deep[2] < 0.2);
  assert.ok(sc.ui[2] >= 0.56 && sc.ui[2] <= 0.66);
  // contrasting pair → the highlight is a pale tint of the main colour, not a third hue
  assert.equal(sc.blend[0], sc.line[0]);
  assert.ok(sc.blend[2] > sc.line[2] && sc.blend[1] < sc.line[1]);
  // neighbouring pair → the highlight sits between them on the wheel
  const near = mixScene({ primary: [0.54, 0.9, 0.5], secondary: [0.62, 0.9, 0.5], vivid: true });
  assert.ok(near.blend[0] > 0.54 && near.blend[0] < 0.62);
});

test('one-colour covers still get two tones', () => {
  const sc = mixScene({ primary: [0.6, 0.8, 0.5], secondary: [0.61, 0.7, 0.4], vivid: true });
  assert.ok(hueDistance(sc.line[0], sc.line2[0]) >= 0.08);
});

test('extractPalette picks blue + pink from a blue/teal/pink image', () => {
  const px = [];
  const add = (r, g, b, n) => { for (let i = 0; i < n; i++) px.push(r, g, b, 255); };
  add(110, 180, 230, 400); add(20, 90, 95, 300); add(240, 150, 190, 130); add(15, 15, 20, 170);
  const pal = extractPalette(new Uint8ClampedArray(px), { step: 4 });
  assert.ok(hueDistance(pal.primary[0], 0.57) < 0.05, `primary hue ${pal.primary[0]}`);
  assert.ok(hueDistance(pal.secondary[0], 0.93) < 0.05, `secondary hue ${pal.secondary[0]}`);
});

test('light colours are calmed: cyan and yellow come out no brighter than they went in, violet is untouched', async () => {
  const { luminance, calm } = await import('../app/colour-mixer.js');
  assert.ok(luminance([0.5, 0.9, 0.55]) > luminance([0.76, 0.9, 0.65]), 'cyan is brighter to the eye than violet');
  const cyan = [0.5, 0.9, 0.6], violet = [0.76, 0.9, 0.5];
  assert.ok(calm(cyan)[2] < cyan[2]);
  assert.equal(calm(cyan)[0], cyan[0]);
  assert.deepEqual(calm(violet), violet);
  const light = mixScene({ primary: [0.5, 0.8, 0.5], secondary: [0.16, 0.8, 0.5], vivid: true });
  const deep = mixScene({ primary: [0.76, 0.8, 0.5], secondary: [0.68, 0.8, 0.5], vivid: true });
  assert.ok(light.glare > 0.6 && deep.glare < 0.2, `${light.glare} ${deep.glare}`);
});
