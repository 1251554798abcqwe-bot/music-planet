// Drag that feels like turning something floating in water.
//
// The pointer does not turn the orb 1:1. It drags the water around it:
//   - Viscous coupling: the orb's spin eases toward the pointer's speed
//     (it lags a little when you start and when you change direction).
//   - Glide: after release the spin fades slowly, as in a liquid.
//   - Slosh: the body is soft. Speeding up or slowing down makes it lean
//     against the change and wobble back (an under-damped spring), and sends
//     ripples over the surface that die away.
//
// Pure (no DOM), so the feel is unit-tested. Angles in radians, time in seconds.

export class FluidSpin {
  constructor({ grip = 14, glide = 1.4, stiffness = 90, damping = 7, lean = 1.2, maxSpeed = 9 } = {}) {
    Object.assign(this, { grip, glide, stiffness, damping, lean, maxSpeed });
    this.wx = 0; this.wy = 0;          // spin (rad/s): wx turns about the vertical axis, wy about the horizontal
    this.px = 0; this.py = 0;          // pointer speed (rad/s), smoothed
    this.sx = 0; this.sy = 0;          // slosh: how far the body leans, about -1..1 each way
    this.svx = 0; this.svy = 0;
    this.ripple = 0;                   // 0..1 surface ripple strength
    this.held = false; this.idle = 0;
  }

  grab() { this.held = true; this.px = this.py = 0; this.idle = 0; }

  /** Pointer moved by (dx, dy) radians' worth of travel over dt seconds. */
  move(dx, dy, dt) {
    dt = Math.max(dt, 0.004);
    const c = (v) => Math.max(-this.maxSpeed, Math.min(this.maxSpeed, v));
    this.px = c(this.px * 0.5 + (dx / dt) * 0.5);
    this.py = c(this.py * 0.5 + (dy / dt) * 0.5);
    this.idle = 0;
  }

  release() { this.held = false; }

  /** Advance by dt. Returns the rotation to apply this frame: { turnX, turnY }. */
  step(dt) {
    dt = Math.min(Math.max(dt, 0), 0.05);
    const wx0 = this.wx, wy0 = this.wy;
    if (this.held) {
      // A held-still pointer stops the water.
      if ((this.idle += dt) > 0.06) { this.px *= Math.exp(-dt / 0.05); this.py *= Math.exp(-dt / 0.05); }
      const k = 1 - Math.exp(-dt * this.grip);
      this.wx += (this.px - this.wx) * k; this.wy += (this.py - this.wy) * k;
    } else {
      const k = Math.exp(-dt / this.glide);
      this.wx *= k; this.wy *= k;
      if (Math.abs(this.wx) + Math.abs(this.wy) < 0.004) this.wx = this.wy = 0;
    }
    if (dt > 0) {
      // The body leans against changes of speed and springs back.
      const ax = (this.wx - wx0) / dt, ay = (this.wy - wy0) / dt;
      this.svx += (-this.stiffness * this.sx - this.damping * this.svx - this.lean * ax) * dt;
      this.svy += (-this.stiffness * this.sy - this.damping * this.svy - this.lean * ay) * dt;
      this.sx = Math.max(-1, Math.min(1, this.sx + this.svx * dt));
      this.sy = Math.max(-1, Math.min(1, this.sy + this.svy * dt));
      this.ripple = Math.min(1, this.ripple * Math.exp(-dt / 0.9) + Math.hypot(ax, ay) * dt * 0.1);
      if (Math.abs(this.sx) + Math.abs(this.sy) + Math.abs(this.svx) + Math.abs(this.svy) < 1e-4) this.sx = this.sy = this.svx = this.svy = 0;
    }
    return { turnX: this.wx * dt, turnY: this.wy * dt };
  }

  get active() { return this.held || this.wx !== 0 || this.wy !== 0 || this.sx !== 0 || this.sy !== 0 || this.ripple > 0.002; }
}
