// Playback speed (slow down / speed up).
export const SPEEDS = [0.75, 0.9, 1, 1.1, 1.25, 1.5];

export function clampSpeed(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 1;
  return SPEEDS.reduce((best, s) => (Math.abs(s - n) < Math.abs(best - n) ? s : best), 1);
}

/** Next step slower (dir = -1) or faster (dir = +1); stops at the ends. */
export function stepSpeed(current, dir) {
  const i = SPEEDS.indexOf(clampSpeed(current));
  return SPEEDS[Math.max(0, Math.min(SPEEDS.length - 1, i + Math.sign(dir)))];
}

export function speedLabel(v) {
  return `${String(Number(v.toFixed(2)))}×`;
}
