import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SPEEDS, clampSpeed, stepSpeed, speedLabel } from '../app/speed.js';

test('clampSpeed snaps to an offered speed and survives bad input', () => {
  assert.equal(clampSpeed(1.26), 1.25);
  assert.equal(clampSpeed(9), 1.5);
  assert.equal(clampSpeed('abc'), 1);
  assert.equal(clampSpeed(undefined), 1);
});

test('stepSpeed moves one step and stops at the ends', () => {
  assert.equal(stepSpeed(1, 1), 1.1);
  assert.equal(stepSpeed(1, -1), 0.9);
  assert.equal(stepSpeed(SPEEDS.at(-1), 1), SPEEDS.at(-1));
  assert.equal(stepSpeed(SPEEDS[0], -1), SPEEDS[0]);
});

test('speedLabel', () => {
  assert.equal(speedLabel(1), '1×');
  assert.equal(speedLabel(1.25), '1.25×');
  assert.equal(speedLabel(0.9), '0.9×');
});
