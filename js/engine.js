// engine.js - particle system + the 8 effects (port of particles/engine.py and effects.py)
import { CFG, PALETTES } from "./config.js";

const TAU = Math.PI * 2;
const rnd = Math.random;
function gauss() { let u = 0, v = 0; while (!u) u = rnd(); while (!v) v = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(TAU * v); }

export function buildLut(stops, size = 256) {
  const lut = new Float32Array(size * 3), n = stops.length;
  for (let i = 0; i < size; i++) {
    const f = (i / (size - 1)) * (n - 1), a = Math.min(Math.floor(f), n - 2), t = f - a;
    for (let c = 0; c < 3; c++) lut[i * 3 + c] = (stops[a][c] * (1 - t) + stops[a + 1][c] * t) / 255;
  }
  return lut;
}

export class ParticleSystem {
  constructor(w, h, capacity = CFG.MAX_PARTICLES) {
    this.w = w; this.h = h; this.cap = capacity;
    this.pos = new Float32Array(capacity * 2); this.vel = new Float32Array(capacity * 2);
    this.life = new Float32Array(capacity).fill(1); this.maxLife = new Float32Array(capacity).fill(1);
    this.rand = Float32Array.from({ length: capacity }, rnd);
    this.a1 = new Float32Array(capacity); this.a2 = new Float32Array(capacity); this.a3 = new Float32Array(capacity);
    this.count = CFG.DEFAULT_PARTICLES; this.speed = CFG.DEFAULT_SPEED;
    this.time = 0; this.clock = 0; this.zoom = 1; this.scale = 1; this.spin = 0; this.boost = 1;
    this.presence = 0; this.flash = 0; this.cx = w / 2; this.cy = h / 2;
    this.effect = null; this.paletteName = "Auto"; this.lut = buildLut(PALETTES.Neon);
    this.col = [0, 0, 0];
  }
  resize(w, h) { this.w = w; this.h = h; }
  setEffect(effect) {
    this.effect = effect; this.refreshLut(); this.time = 0; this.spin = 0; this.flash = 0;
    for (let i = 0; i < this.cap; i++) effect.spawn(this, i, true);
  }
  setPalette(name) { this.paletteName = name; this.refreshLut(); }
  refreshLut() {
    let name = this.paletteName;
    if (name === "Auto" || !PALETTES[name]) name = this.effect ? this.effect.defaultPalette : "Neon";
    this.lut = buildLut(PALETTES[name]);
  }
  setCount(n) {
    n = Math.max(1, Math.min(n | 0, this.cap));
    if (n > this.count && this.effect) for (let i = this.count; i < n; i++) this.effect.spawn(this, i, true);
    this.count = n;
  }
  // palette sample -> this.col (0..1)
  pal(t) {
    const i = (Math.min(Math.max(t, 0), 1) * 255 | 0) * 3, l = this.lut;
    this.col[0] = l[i]; this.col[1] = l[i + 1]; this.col[2] = l[i + 2];
    return this.col;
  }
  update(dt, gs) {
    if (!this.effect) return;
    dt = Math.min(Math.max(dt, 0), 0.05); this.clock += dt;
    this.presence += ((gs.present ? 1 : 0) - this.presence) * Math.min(1, dt * 6);
    const boostT = gs.present ? 0.55 + 1.3 * gs.height : 1;
    this.boost += (boostT - this.boost) * Math.min(1, dt * 4);
    const animDt = dt * this.speed * this.boost, sdt = Math.min(animDt, 0.06);
    this.time += animDt;
    this.zoom += (gs.zoom - this.zoom) * Math.min(1, dt * 6);
    this.spin += gs.rotation * 2.5 * dt * this.speed;
    this.scale = this.zoom * (1 + 0.7 * gs.openAmt - 0.5 * gs.fistAmt);

    const p = this.presence, t = this.clock;
    const ix = this.w * (0.5 + 0.20 * Math.sin(0.35 * t)), iy = this.h * (0.5 + 0.17 * Math.sin(0.51 * t + 1));
    this.cx = gs.cx * this.w * p + ix * (1 - p); this.cy = gs.cy * this.h * p + iy * (1 - p);

    const n = this.count;
    if (gs.pinchEvent) this.burst(n);
    if (this.effect.usesGestureForces) this.gestureForces(n, sdt, gs);
    this.effect.step(this, n, sdt, this.time, this.scale, gs);
    this.flash = Math.max(0, this.flash - dt * 2.2);
  }
  gestureForces(n, dt, gs) {
    if (gs.openAmt < 0.01 && gs.fistAmt < 0.01 && Math.abs(gs.rotation) < 0.02) return;
    const P = this.pos, V = this.vel, z = 350 * Math.max(this.zoom, 0.3);
    for (let i = 0; i < n; i++) {
      const dx = P[2 * i] - this.cx, dy = P[2 * i + 1] - this.cy;
      const r = Math.sqrt(dx * dx + dy * dy) + 1e-3, ux = dx / r, uy = dy / r;
      const q = r / z, fall = 1 / (1 + q * q);
      let ax = 0, ay = 0;
      if (gs.openAmt > 0.01) { const a = gs.openAmt * 900 * fall; ax += ux * a; ay += uy * a; }
      if (gs.fistAmt > 0.01) { const a = gs.fistAmt * 1600 * (0.3 + fall); ax -= ux * a; ay -= uy * a; }
      if (Math.abs(gs.rotation) > 0.02) { const a = gs.rotation * 1400 * (0.3 + fall); ax += -uy * a; ay += ux * a; }
      V[2 * i] += ax * dt; V[2 * i + 1] += ay * dt;
    }
  }
  burst(n) {
    const P = this.pos, V = this.vel;
    for (let i = 0; i < n; i++) {
      const dx = P[2 * i] - this.cx, dy = P[2 * i + 1] - this.cy, r = Math.sqrt(dx * dx + dy * dy) + 1e-3;
      const s = (450 + 850 * rnd()) / (1 + r / 700);
      V[2 * i] += dx / r * s; V[2 * i + 1] += dy / r * s;
    }
    this.flash = 1;
  }
}

// ------------------------------------------------------------------ effects
class Effect {
  constructor() { this.name = "Effect"; this.defaultPalette = "Neon"; this.emitter = false;
    this.usesGestureForces = true; this.trail = 0.82; this.glow = 1; this.gain = 1; }
  integrate(ps, n, dt, drag) {
    const e = Math.exp(-drag * dt), P = ps.pos, V = ps.vel;
    for (let i = 0; i < 2 * n; i++) { V[i] *= e; P[i] += V[i] * dt; }
  }
  springTo(ps, i, hx, hy, k, dt) { ps.vel[2 * i] += (hx - ps.pos[2 * i]) * k * dt; ps.vel[2 * i + 1] += (hy - ps.pos[2 * i + 1]) * k * dt; }
  recycle(ps, n, dt) {
    for (let i = 0; i < n; i++) { ps.life[i] -= dt; if (ps.life[i] <= 0) this.spawn(ps, i, false); }
  }
  age(ps, i) { const a = 1 - ps.life[i] / ps.maxLife[i]; return a < 0 ? 0 : a > 1 ? 1 : a; }
}

export class GlowEffect extends Effect {
  constructor() { super(); this.name = "Glowing Particles"; this.defaultPalette = "Neon"; this.trail = 0.84; this.glow = 2; }
  spawn(ps, i, init) {
    const r = 50 + 270 * Math.pow(rnd(), 0.8), a = rnd() * TAU;
    ps.a1[i] = r; ps.a2[i] = a; ps.a3[i] = rnd(); ps.vel[2 * i] = ps.vel[2 * i + 1] = 0;
    if (init) { ps.pos[2 * i] = ps.cx + r * Math.cos(a); ps.pos[2 * i + 1] = ps.cy + r * Math.sin(a) * 0.85; }
  }
  step(ps, n, dt, t, scale, gs) {
    const k = 7 * (1 - 0.5 * gs.fistAmt);
    for (let i = 0; i < n; i++) {
      const r = ps.a1[i], w = 0.35 + 0.9 * (1 - r / 320), ang = ps.a2[i] + w * t + ps.spin;
      const rad = r * scale * (1 + 0.1 * Math.sin(2 * t + ps.a3[i] * TAU));
      this.springTo(ps, i, ps.cx + rad * Math.cos(ang), ps.cy + rad * Math.sin(ang) * 0.85, k, dt);
    }
    this.integrate(ps, n, dt, 3.2);
  }
  color(ps, i, t, out) {
    const idx = (ps.a2[i] / TAU + 0.08 * t + 0.25 * ps.a1[i] / 320) % 1;
    const a = 0.34 * (0.55 + 0.45 * Math.sin(t * 3 + ps.a3[i] * 20)), c = ps.pal(idx);
    out[0] = c[0] * a; out[1] = c[1] * a; out[2] = c[2] * a;
  }
}

export class ExplosionEffect extends Effect {
  constructor() { super(); this.name = "Particle Explosion"; this.defaultPalette = "Gold"; this.emitter = true;
    this.trail = 0.80; this.glow = 1.6; this.gain = 0.55; }
  spawn(ps, i, init) {
    const ang = rnd() * TAU, sp = (60 + 520 * Math.pow(rnd(), 1.5)) * Math.max(ps.scale, 0.3);
    const vx = Math.cos(ang) * sp, vy = Math.sin(ang) * sp, life = 0.7 + 1.6 * rnd();
    ps.maxLife[i] = life; ps.life[i] = init ? life * rnd() : life;
    const age = life - ps.life[i];
    ps.pos[2 * i] = ps.cx + gauss() * 6 + vx * age; ps.pos[2 * i + 1] = ps.cy + gauss() * 6 + vy * age;
    ps.vel[2 * i] = vx; ps.vel[2 * i + 1] = vy;
  }
  step(ps, n, dt) {
    for (let i = 0; i < n; i++) ps.vel[2 * i + 1] += 160 * dt;
    this.integrate(ps, n, dt, 0.9); this.recycle(ps, n, dt);
  }
  color(ps, i, t, out) {
    const age = this.age(ps, i), c = ps.pal(0.35 * ps.rand[i] + 0.65 * age), a = Math.pow(1 - age, 1.2) * 0.5;
    out[0] = c[0] * a; out[1] = c[1] * a; out[2] = c[2] * a;
  }
}

export class GalaxyEffect extends Effect {
  constructor() { super(); this.name = "Galaxy / Spiral"; this.defaultPalette = "Galaxy"; this.trail = 0.85; this.glow = 1.8; this.gain = 0.75; }
  spawn(ps, i, init) {
    const r = 25 + 340 * Math.pow(rnd(), 1.4), arm = Math.floor(rnd() * 3);
    const th = arm * (TAU / 3) + r * 0.012 + gauss() * 0.30;
    ps.a1[i] = r; ps.a2[i] = th; ps.a3[i] = rnd(); ps.vel[2 * i] = ps.vel[2 * i + 1] = 0;
    if (init) { ps.pos[2 * i] = ps.cx + r * Math.cos(th); ps.pos[2 * i + 1] = ps.cy + r * Math.sin(th) * 0.62; }
  }
  step(ps, n, dt, t, scale, gs) {
    const k = 8 * (1 - 0.6 * gs.fistAmt), ct = Math.cos(-0.35), st = Math.sin(-0.35);
    for (let i = 0; i < n; i++) {
      const ang = ps.a2[i] + 0.35 * t + ps.spin, rad = ps.a1[i] * scale;
      const ex = rad * Math.cos(ang), ey = rad * Math.sin(ang) * 0.62;
      this.springTo(ps, i, ps.cx + ex * ct - ey * st, ps.cy + ex * st + ey * ct, k, dt);
    }
    this.integrate(ps, n, dt, 3.5);
  }
  color(ps, i, t, out) {
    const tt = ps.a1[i] / 365, c = ps.pal(tt * 0.9 + 0.1 * ps.a3[i]);
    const a = (0.16 + 0.34 * (1 - tt)) * (0.75 + 0.25 * Math.sin(t * 2 + ps.a3[i] * 40));
    out[0] = c[0] * a; out[1] = c[1] * a; out[2] = c[2] * a;
  }
}

export class FireEffect extends Effect {
  constructor() { super(); this.name = "Fire"; this.defaultPalette = "Fire"; this.emitter = true; this.trail = 0.78; this.glow = 2; this.gain = 0.5; }
  spawn(ps, i, init) {
    const s = Math.max(ps.scale, 0.3), life = 0.5 + 1.1 * rnd();
    ps.maxLife[i] = life; ps.life[i] = init ? life * rnd() : life;
    const age = life - ps.life[i], vx = gauss() * 30, vy = -(80 + 220 * rnd());
    ps.pos[2 * i] = ps.cx + gauss() * 16 * s + vx * age; ps.pos[2 * i + 1] = ps.cy + gauss() * 6 + vy * age;
    ps.vel[2 * i] = vx; ps.vel[2 * i + 1] = vy;
  }
  step(ps, n, dt, t) {
    for (let i = 0; i < n; i++) {
      const a = this.age(ps, i);
      ps.vel[2 * i + 1] -= 300 * dt;
      ps.vel[2 * i] += Math.sin(ps.pos[2 * i + 1] * 0.025 + t * 6 + ps.rand[i] * 20) * 260 * dt;
      ps.vel[2 * i] -= (ps.pos[2 * i] - ps.cx) * (1.5 + 2.5 * a) * dt;
    }
    this.integrate(ps, n, dt, 1.2); this.recycle(ps, n, dt);
  }
  color(ps, i, t, out) {
    const age = this.age(ps, i), c = ps.pal(age * 0.95), a = Math.pow(1 - age, 1.4) * 0.5;
    out[0] = c[0] * a; out[1] = c[1] * a; out[2] = c[2] * a;
  }
}

export class SmokeEffect extends Effect {
  constructor() { super(); this.name = "Smoke"; this.defaultPalette = "Smoke"; this.emitter = true; this.trail = 0.88; this.glow = 2.5; this.gain = 0.45; }
  spawn(ps, i, init) {
    const s = Math.max(ps.scale, 0.3), life = 2.5 + 2.5 * rnd();
    ps.maxLife[i] = life; ps.life[i] = init ? life * rnd() : life;
    const age = life - ps.life[i], vx = gauss() * 18, vy = -(30 + 60 * rnd());
    ps.pos[2 * i] = ps.cx + gauss() * 14 * s + vx * age; ps.pos[2 * i + 1] = ps.cy + gauss() * 5 + vy * age;
    ps.vel[2 * i] = vx; ps.vel[2 * i + 1] = vy;
  }
  step(ps, n, dt, t) {
    for (let i = 0; i < n; i++) {
      const a = this.age(ps, i);
      ps.vel[2 * i + 1] -= 40 * dt;
      ps.vel[2 * i] += Math.sin(ps.pos[2 * i + 1] * 0.01 + t * 1.3 + ps.rand[i] * 20) * 90 * (0.3 + a) * dt;
    }
    this.integrate(ps, n, dt, 0.7); this.recycle(ps, n, dt);
  }
  color(ps, i, t, out) {
    const age = this.age(ps, i), c = ps.pal(age * 0.8), a = Math.sin(Math.PI * age) * 0.06;
    out[0] = c[0] * a; out[1] = c[1] * a; out[2] = c[2] * a;
  }
}

export class MagneticEffect extends Effect {
  constructor() { super(); this.name = "Magnetic Attraction"; this.defaultPalette = "Aurora"; this.trail = 0.86; this.glow = 1.6; this.gain = 0.8;
    this.G = 90000; this.SOFT2 = 900; }
  spawn(ps, i, init) {
    const r = 80 + 260 * rnd(), ang = rnd() * TAU, dir = rnd() < 0.15 ? -1 : 1;
    const v = r * Math.sqrt(this.G / (r * r + this.SOFT2)) * (0.75 + 0.5 * rnd());
    ps.pos[2 * i] = ps.cx + r * Math.cos(ang); ps.pos[2 * i + 1] = ps.cy + r * Math.sin(ang);
    ps.vel[2 * i] = -Math.sin(ang) * v * dir; ps.vel[2 * i + 1] = Math.cos(ang) * v * dir;
  }
  step(ps, n, dt, t, scale, gs) {
    const g = this.G * Math.sqrt(scale) * (1 + 1.2 * gs.fistAmt) * (1 - 0.5 * gs.openAmt);
    for (let i = 0; i < n; i++) {
      const dx = ps.cx - ps.pos[2 * i], dy = ps.cy - ps.pos[2 * i + 1], r2 = dx * dx + dy * dy + this.SOFT2;
      const f = g / r2 * dt; ps.vel[2 * i] += dx * f; ps.vel[2 * i + 1] += dy * f;
    }
    this.integrate(ps, n, dt, 0.15);
    for (let i = 0; i < n; i++) {
      const dx = ps.pos[2 * i] - ps.cx, dy = ps.pos[2 * i + 1] - ps.cy;
      if (dx * dx + dy * dy < 324 || Math.max(Math.abs(dx), Math.abs(dy)) > 900) this.spawn(ps, i, false);
    }
  }
  color(ps, i, t, out) {
    const sp = Math.hypot(ps.vel[2 * i], ps.vel[2 * i + 1]), c = ps.pal(sp / 650);
    out[0] = c[0] * 0.3; out[1] = c[1] * 0.3; out[2] = c[2] * 0.3;
  }
}

export class WaveEffect extends Effect {
  constructor() { super(); this.name = "Wave"; this.defaultPalette = "Ocean"; this.trail = 0.80; this.glow = 1.4; this.aspect = 2.64; this.ripple = 0; this.w1 = 0; }
  spawn(ps, i) { ps.pos[2 * i] = rnd() * ps.w; ps.pos[2 * i + 1] = rnd() * ps.h; ps.vel[2 * i] = ps.vel[2 * i + 1] = 0; }
  step(ps, n, dt, t, scale, gs) {
    // grid keeps ~square cells for any screen shape
    const gw = 0.92 * ps.w * scale, gh = 0.62 * Math.min(ps.h, ps.w * 0.9) * scale;
    const cols = Math.max(2, Math.floor(Math.sqrt(n * gw / gh))), rows = Math.max(2, Math.ceil(n / cols));
    this.cols = cols; this.rows = rows;
    const amp = 34 * (1 + 0.8 * gs.openAmt);
    for (let i = 0; i < n; i++) {
      const gx = (i % cols) / (cols - 1), gy = Math.floor(i / cols) / (rows - 1);
      const x = ps.w / 2 + (gx - 0.5) * gw, y = ps.h / 2 + (gy - 0.5) * gh;
      const dx = x - ps.cx, dy = y - ps.cy, rr = Math.sqrt(dx * dx + dy * dy) + 1;
      const w1 = amp * Math.sin(x * 0.012 + t * 1.8 + gy * 3), rip = 60 * Math.sin(rr * 0.028 - t * 5) * Math.exp(-rr / 420);
      this.springTo(ps, i, x + rip * 0.35 * dx / rr, y + w1 + rip, 14, dt);
      ps.a1[i] = gx; ps.a2[i] = rip; ps.a3[i] = w1;
    }
    this.amp = amp; this.integrate(ps, n, dt, 5);
  }
  color(ps, i, t, out) {
    const c = ps.pal((ps.a1[i] * 0.85 + 0.15 * (0.5 + 0.5 * Math.sin(t * 0.4))) % 1);
    const a = Math.min(1, 0.2 + 0.5 * Math.abs(ps.a2[i]) / 60 + 0.2 * Math.abs(ps.a3[i]) / (this.amp || 34)) * 0.7;
    out[0] = c[0] * a; out[1] = c[1] * a; out[2] = c[2] * a;
  }
}

export class StarFieldEffect extends Effect {
  constructor() { super(); this.name = "Star Field"; this.defaultPalette = "Ice"; this.usesGestureForces = false; this.trail = 0.78; this.glow = 1.2; this.gain = 2.2; }
  spawn(ps, i, init) {
    const rad = Math.sqrt(rnd()), ang = rnd() * TAU;
    ps.a1[i] = rad * Math.cos(ang); ps.a2[i] = rad * Math.sin(ang); ps.a3[i] = init ? 0.03 + 0.97 * rnd() : 1;
    if (init) { ps.pos[2 * i] = ps.cx; ps.pos[2 * i + 1] = ps.cy; }
  }
  step(ps, n, dt, t, scale, gs) {
    const speed = 0.35 * (1 + 9 * ps.flash) * (1 + 0.6 * gs.openAmt - 0.4 * gs.fistAmt);
    const da = gs.rotation * 1.2 * dt, c = Math.cos(da), s = Math.sin(da), f = 0.25 * Math.max(ps.w, ps.h) * scale;
    for (let i = 0; i < n; i++) {
      ps.a3[i] -= dt * speed;
      if (Math.abs(da) > 1e-6) { const x = ps.a1[i], y = ps.a2[i]; ps.a1[i] = x * c - y * s; ps.a2[i] = x * s + y * c; }
      const z = Math.max(ps.a3[i], 0.02), sx = ps.cx + ps.a1[i] * f / z, sy = ps.cy + ps.a2[i] * f / z;
      if (ps.a3[i] <= 0.03 || Math.abs(sx - ps.cx) > ps.w * 0.75 || Math.abs(sy - ps.cy) > ps.h * 0.75) {
        this.spawn(ps, i, false); ps.pos[2 * i] = ps.cx; ps.pos[2 * i + 1] = ps.cy;
      } else { ps.pos[2 * i] = sx; ps.pos[2 * i + 1] = sy; }
    }
  }
  color(ps, i, t, out) {
    const depth = 1 - Math.min(Math.max(ps.a3[i], 0), 1), a = (0.05 + 0.9 * Math.pow(depth, 1.5)) * 0.6, c = ps.pal(0.15 + 0.7 * ps.rand[i]);
    out[0] = c[0] * a; out[1] = c[1] * a; out[2] = c[2] * a;
  }
}

export const EFFECTS = [GlowEffect, ExplosionEffect, GalaxyEffect, FireEffect, SmokeEffect, MagneticEffect, WaveEffect, StarFieldEffect];
export const createEffect = i => new EFFECTS[((i % EFFECTS.length) + EFFECTS.length) % EFFECTS.length]();

// ------------------------------------------------------------------ accumulator (pure typed arrays)
export class Accumulator {
  constructor(sw, sh) {
    this.sw = sw; this.sh = sh; this.buf = new Float32Array(sw * sh * 3);
    this.img = new Uint8ClampedArray(sw * sh * 4);
    this.tone = new Uint8Array(2048);                        // 1 - exp(-x) lookup, x in [0,16)
    for (let i = 0; i < 2048; i++) this.tone[i] = Math.round(255 * (1 - Math.exp(-i / 128)));
  }
  // pos in logical world units; sx,sy convert world -> buffer pixels
  compose(ps, n, trail, gain) {
    const { sw, sh, buf, img, tone } = this, sx = sw / ps.w, sy = sh / ps.h, eff = ps.effect, out = [0, 0, 0], P = ps.pos, t = ps.time;
    for (let i = 0; i < buf.length; i++) buf[i] *= trail;
    for (let i = 0; i < n; i++) {
      const x = (P[2 * i] * sx) | 0, y = (P[2 * i + 1] * sy) | 0;
      if (x < 0 || x >= sw || y < 0 || y >= sh) continue;
      eff.color(ps, i, t, out);
      const o = (y * sw + x) * 3; buf[o] += out[0]; buf[o + 1] += out[1]; buf[o + 2] += out[2];
    }
    const g = gain * 128;
    for (let p = 0, q = 0, b = 0; p < sw * sh; p++, q += 4, b += 3) {
      let r = (buf[b] * g) | 0, gg = (buf[b + 1] * g) | 0, bl = (buf[b + 2] * g) | 0;
      img[q] = tone[r > 2047 ? 2047 : r]; img[q + 1] = tone[gg > 2047 ? 2047 : gg]; img[q + 2] = tone[bl > 2047 ? 2047 : bl]; img[q + 3] = 255;
    }
    return img;
  }
}
