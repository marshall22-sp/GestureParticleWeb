// Run:  node tests/selftest.mjs     (needs Node 18+; tests logic only, no camera/browser)
import { GestureRecognizer, handFeatures } from "../js/gestures.js";
import { createEffect, EFFECTS, ParticleSystem, Accumulator } from "../js/engine.js";
import { CFG } from "../js/config.js";

let failed = 0;
const check = (name, fn) => { try { const info = fn(); console.log(`  [PASS] ${name}${info ? "  (" + info + ")" : ""}`); }
  catch (e) { failed++; console.log(`  [FAIL] ${name}: ${e.message}`); } };
const assert = (c, m) => { if (!c) throw new Error(m); };

// synthetic hand in MediaPipe layout; coordinates are RAW (un-mirrored) camera coordinates
function makeHand(kind = "open", cx = 0.5, cy = 0.6, L = 0.1) {
  const p = Array.from({ length: 21 }, () => ({ x: 0, y: 0, z: 0 })), set = (i, x, y) => { p[i].x = x; p[i].y = y; };
  set(0, cx, cy);
  const mcps = { 5: -0.45, 9: -0.15, 13: 0.15, 17: 0.45 };
  for (const [m, off] of Object.entries(mcps)) set(+m, cx + off * L, cy - L * (+m === 9 ? 1 : 0.95));
  const fingers = { 5: [6, 7, 8], 9: [10, 11, 12], 13: [14, 15, 16], 17: [18, 19, 20] };
  for (const [m, [pip, dip, tip]] of Object.entries(fingers)) {
    const bx = p[+m].x, by = p[+m].y;
    const ext = kind === "open" || (kind === "point" && +m === 5) || (kind === "pinch" && +m !== 5);
    if (ext) { set(pip, bx, by - 0.45 * L); set(dip, bx, by - 0.75 * L); set(tip, bx, by - L); }
    else { set(pip, bx, by - 0.35 * L); set(dip, bx, by - 0.15 * L); set(tip, bx, by + 0.1 * L); }
  }
  if (kind === "open" || kind === "pinch") { set(1, cx - 0.3 * L, cy - 0.2 * L); set(2, cx - 0.6 * L, cy - 0.4 * L); set(3, cx - 0.8 * L, cy - 0.55 * L); set(4, cx - L, cy - 0.7 * L); }
  else { set(1, cx - 0.2 * L, cy - 0.2 * L); set(2, cx - 0.3 * L, cy - 0.4 * L); set(3, cx - 0.25 * L, cy - 0.5 * L); set(4, cx - 0.15 * L, cy - 0.6 * L); }
  if (kind === "pinch") { set(6, p[5].x - 0.3 * L, p[5].y - 0.3 * L); set(7, p[4].x + 0.1 * L, p[4].y - 0.1 * L); set(8, p[4].x + 0.04 * L, p[4].y - 0.02 * L); }
  return p;
}
function run(kinds, frames = 14, aspect = 4 / 3) {
  const rec = new GestureRecognizer(); let t = 1;
  for (let k = 0; k < frames; k++) { t += 1 / 30; rec.ingest(kinds(k), 1 / 30, t, aspect); rec.update(1 / 60, t); }
  return rec;
}

console.log("Gesture Particle Web - logic self test\n");
check("gesture classification", () => {
  for (const kind of ["open", "fist", "point", "pinch"]) {
    const r = run(() => [makeHand(kind)]);
    assert(r.state.present, kind + ": not present");
    assert(r.state.gesture === kind, `${kind} classified as ${r.state.gesture} ${JSON.stringify(handFeatures(makeHand(kind), 4 / 3))}`);
  }
  const o = run(() => [makeHand("open")]).state, f = run(() => [makeHand("fist")]).state;
  assert(o.openAmt > 0.8 && o.fistAmt < 0.1, "open amounts"); assert(f.fistAmt > 0.8 && f.openAmt < 0.1, "fist amounts");
  return "open / fist / point / pinch";
});
check("pinch fires exactly once", () => {
  const rec = new GestureRecognizer(); let t = 1, n = 0;
  for (let k = 0; k < 40; k++) { t += 1 / 30; rec.ingest([makeHand(k < 10 ? "open" : "pinch")], 1 / 30, t, 4 / 3); n += rec.update(1 / 60, t).pinchEvent ? 1 : 0; }
  assert(n === 1, "events: " + n);
});
check("position, rotation, height, zoom, hand lost", () => {
  const p = run(() => [makeHand("point", 0.3, 0.7)], 30).state;      // raw x=0.3 -> mirrored: right side of screen
  assert(p.cx > 0.6 && p.cy > 0.4, `cx ${p.cx} cy ${p.cy}`);
  for (const dir of [1, -1]) {                                       // user moves right => raw x decreases
    const r = run(k => [makeHand("open", 0.5 - dir * (-0.2 + 0.4 * k / 15))], 16).state;
    assert(dir * r.rotation > 0.25, `rotation ${r.rotation} dir ${dir}`);
  }
  assert(run(() => [makeHand("open", 0.5, 0.35)]).state.height > run(() => [makeHand("open", 0.5, 0.6)]).state.height, "height");
  const z = run(k => { const g = 0.10 + 0.20 * Math.min(k, 25) / 25; return [makeHand("open", 0.5 - g), makeHand("open", 0.5 + g)]; }, 40).state;
  assert(z.twoHands && z.zoom > 1.6, "zoom " + z.zoom);
  const rec = run(() => [makeHand("open")]); rec.update(1 / 60, 100);
  assert(!rec.state.present, "should be lost");
});

const base = { present: true, numHands: 1, cx: 0.5, cy: 0.5, gesture: "none", openAmt: 0, fistAmt: 0, pinchEvent: false, rotation: 0, height: 0.5, zoom: 1, twoHands: false };
function sim(ei, frames, over = {}, n = 3000) {
  const ps = new ParticleSystem(1280, 720, 6000); ps.count = n; const e = createEffect(ei); ps.setEffect(e);
  const out = [0, 0, 0];
  for (let f = 0; f < frames; f++) { ps.update(1 / 60, { ...base, ...over }); }
  for (let i = 0; i < n; i++) { e.color(ps, i, ps.time, out); assert(out.every(v => Number.isFinite(v) && v > -1e-4), `${e.name} color ${out}`); assert(Number.isFinite(ps.pos[2 * i]) && Number.isFinite(ps.pos[2 * i + 1]), `${e.name} NaN position`); }
  return ps;
}
check("all effects run with all gesture states", () => {
  const spread = {};
  EFFECTS.forEach((E, i) => {
    for (const o of [{}, { openAmt: 1 }, { fistAmt: 1 }, { rotation: 0.8 }, { zoom: 2 }]) sim(i, 40, o);
    const d = ps => { let s = 0; for (let k = 0; k < 3000; k++) s += Math.hypot(ps.pos[2 * k] - ps.cx, ps.pos[2 * k + 1] - ps.cy); return s / 3000; };
    spread[new E().name] = [d(sim(i, 90, { openAmt: 1 })), d(sim(i, 90, { fistAmt: 1 }))];
  });
  for (const n of ["Glowing Particles", "Galaxy / Spiral", "Wave", "Fire", "Particle Explosion"]) assert(spread[n][0] > spread[n][1], `${n}: open ${spread[n][0].toFixed(0)} <= fist ${spread[n][1].toFixed(0)}`);
  return "8 effects x 5 states; open spreads, fist gathers";
});
check("pinch burst + live count/palette change", () => {
  const ps = new ParticleSystem(1280, 720, 6000); ps.count = 3000; ps.setEffect(createEffect(0));
  const d = () => { let s = 0; for (let k = 0; k < 3000; k++) s += Math.hypot(ps.pos[2 * k] - ps.cx, ps.pos[2 * k + 1] - ps.cy); return s / 3000; };
  for (let f = 0; f < 60; f++) ps.update(1 / 60, base);
  const before = d(); ps.update(1 / 60, { ...base, pinchEvent: true }); assert(ps.flash > 0.9, "flash");
  for (let f = 0; f < 12; f++) ps.update(1 / 60, base);
  assert(d() > before * 1.3, `before ${before} after ${d()}`);
  ps.setCount(5500); ps.setCount(1000); ps.setPalette("Fire"); ps.update(1 / 60, base);
});
check("portrait screen (world 720 x 1560) works", () => {
  const ps = new ParticleSystem(720, 1560, 6000); ps.count = 3000;
  for (let i = 0; i < EFFECTS.length; i++) { ps.setEffect(createEffect(i)); for (let f = 0; f < 30; f++) ps.update(1 / 60, base); }
});
check("renderer output + speed", () => {
  const ps = new ParticleSystem(1280, 720, CFG.MAX_PARTICLES); ps.count = CFG.DEFAULT_PARTICLES;
  const acc = new Accumulator(640, 360); let worst = 0;
  EFFECTS.forEach((E, i) => {
    const e = createEffect(i); ps.setEffect(e); const t0 = performance.now();
    for (let f = 0; f < 60; f++) { ps.update(1 / 60, base); acc.compose(ps, ps.count, e.trail, e.gain); }
    worst = Math.max(worst, (performance.now() - t0) / 60);
    let lit = 0; for (let k = 0; k < acc.img.length; k += 4) if (acc.img[k] + acc.img[k + 1] + acc.img[k + 2] > 30) lit++;
    assert(lit > 50, `${e.name}: image is empty`);
  });
  return `worst ${worst.toFixed(1)} ms/frame (sim + accumulate, desktop CPU, ${CFG.DEFAULT_PARTICLES} particles)`;
});
console.log(failed ? `\n${failed} FAILED` : "\nall passed"); process.exit(failed ? 1 : 0);
