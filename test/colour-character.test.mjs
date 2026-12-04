import { test } from 'node:test';
import assert from 'node:assert/strict';
import { traits, character, easeCharacter, NEUTRAL } from '../app/colour-character.js';

const pal = (h, s = 0.85, vivid = true) => ({ primary: [h, s, 0.5], secondary: [h + 0.04, s, 0.5], vivid });

test('energy rises from blue and green to red, and with saturation', () => {
  assert.ok(traits([0.0, 0.9]).energy > traits([0.36, 0.9]).energy);
  assert.ok(traits([0.36, 0.9]).energy > traits([0.6, 0.9]).energy);
  assert.ok(traits([0.0, 0.9]).energy > traits([0.0, 0.3]).energy, 'a pale red is calmer than a vivid one');
});

test('each colour has its own manner: red is sharp and fast, blue slow and deep, yellow sparkles, pink is soft', () => {
  const red = character(pal(0.0)), blue = character(pal(0.6)), yellow = character(pal(0.16)), pink = character(pal(0.93));
  assert.ok(red.spin > blue.spin && red.spike > blue.spike && red.attack < blue.attack);
  assert.ok(blue.breathe > red.breathe && blue.release > red.release && blue.glow > red.glow);
  assert.ok(yellow.sparks > red.sparks && yellow.sparks > blue.sparks);
  assert.ok(pink.softness > red.softness && pink.glow > red.glow);
  assert.equal(red.name, '热烈'); assert.equal(blue.name, '沉静'); assert.equal(yellow.name, '明快'); assert.equal(pink.name, '温柔');
});

test('near-grey covers are quiet whatever their hue; multipliers stay inside their ranges', () => {
  const grey = character(pal(0.0, 0.05, false));
  assert.equal(grey.name, '素净');
  assert.ok(grey.energy < 0.2 && grey.sparks < 0.7 && grey.spin < 0.85);
  for (let h = 0; h < 1; h += 0.05) for (const s of [0.1, 0.5, 1]) {
    const c = character(pal(h, s));
    assert.ok(c.spin >= 0.75 && c.spin <= 1.35 && c.spike >= 0.65 && c.spike <= 1.25, `h=${h} s=${s}`);
    assert.ok(c.sparks >= 0.55 && c.sparks <= 1.6 && c.attack >= 0.018 && c.attack <= 0.032 && c.glow >= 0.42 && c.glow <= 0.64);
  }
});

test('easeCharacter moves part of the way and ends at the target', () => {
  const cur = Object.assign({}, NEUTRAL), target = character(pal(0.0));
  easeCharacter(cur, target, 0.5);
  assert.ok(cur.spin > 1 && cur.spin < target.spin);
  for (let i = 0; i < 40; i++) easeCharacter(cur, target, 0.5);
  assert.ok(Math.abs(cur.spin - target.spin) < 1e-6);
  assert.equal(cur.name, target.name);
});
