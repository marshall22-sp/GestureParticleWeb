// gestures.js - landmarks -> smooth GestureState (port of hand_tracking/gestures.py)
import { CFG } from "./config.js";

export function makeState() {
  return { present: false, numHands: 0, cx: 0.5, cy: 0.5, gesture: "none", openAmt: 0, fistAmt: 0,
           pinchEvent: false, rotation: 0, height: 0.5, zoom: 1, twoHands: false };
}

class OneEuro {
  constructor(minCutoff = 1.5, beta = 5, dCutoff = 1) {
    this.minCutoff = minCutoff; this.beta = beta; this.dCutoff = dCutoff; this.x = null; this.dx = null;
  }
  reset() { this.x = null; this.dx = null; }
  static alpha(cutoff, dt) { const tau = 1 / (2 * Math.PI * cutoff); return 1 / (1 + tau / dt); }
  filter(v, dt) {
    dt = Math.max(dt, 1e-3);
    if (this.x === null) { this.x = v.slice(); this.dx = v.map(() => 0); return this.x; }
    const aD = OneEuro.alpha(this.dCutoff, dt);
    this.dx = v.map((vi, i) => aD * ((vi - this.x[i]) / dt) + (1 - aD) * this.dx[i]);
    const speed = Math.hypot(...this.dx);
    const a = OneEuro.alpha(this.minCutoff + this.beta * speed, dt);
    this.x = v.map((vi, i) => a * vi + (1 - a) * this.x[i]);
    return this.x;
  }
}

const smoothstep = (e0, e1, x) => { const t = Math.min(Math.max((x - e0) / (e1 - e0), 0), 1); return t * t * (3 - 2 * t); };
const clamp = (x, a, b) => Math.min(Math.max(x, a), b);
const PALM_POINTS = [0, 5, 9, 13, 17];

// pts: array of 21 {x,y}; ar = video width/height so distances are not stretched.
export function handFeatures(pts, ar = 1) {
  const d = (a, b) => Math.hypot((pts[a].x - pts[b].x) * ar, pts[a].y - pts[b].y);
  const palm = Math.max(d(0, 9), 1e-4);
  const ratios = [8, 12, 16, 20].map(t => d(t, 0) / palm);
  const mean = ratios.reduce((s, r) => s + r, 0) / 4;
  const openness = clamp((mean - CFG.OPEN_RATIO_CURLED) / (CFG.OPEN_RATIO_EXTENDED - CFG.OPEN_RATIO_CURLED), 0, 1);
  return { openness, pinchRatio: d(4, 8) / palm,
           point: ratios[0] > 1.45 && Math.max(ratios[1], ratios[2], ratios[3]) < 1.25 };
}

export class GestureRecognizer {
  constructor(aspect = 16 / 9) {
    this.state = makeState(); this.aspect = aspect;
    this.fIndex = new OneEuro(1.2, 6); this.fPalm = new OneEuro(1.0, 2.0);
    this.lastHandTime = -1e9; this.pinching = false; this.lastPinch = -1e9; this.pendingPinch = false;
    this.twoPrev = false; this.zoomRef = 0.2; this.zoomBase = 1;
    this.t = { cx: 0.5, cy: 0.5, open: 0, fist: 0, rot: 0, height: 0.5, zoom: 1 };
    this.gesture = "none"; this.handsNow = 0; this.twoNow = false;
  }
  toScreen(x, y) {                       // mirrored selfie view + central crop
    const m = CFG.INPUT_MARGIN;
    return [clamp(((1 - x) - m) / (1 - 2 * m), 0, 1), clamp((y - m) / (1 - 2 * m), 0, 1)];
  }
  // Call when a NEW camera frame was analysed.
  ingest(hands, camDt, now, videoAspect = 1) {
    if (!hands.length) return;
    this.lastHandTime = now; this.handsNow = hands.length;
    const p = hands[0], f = handFeatures(p, videoAspect);

    if (!this.pinching && f.pinchRatio < CFG.PINCH_ENTER) {
      this.pinching = true;
      if (now - this.lastPinch > CFG.PINCH_COOLDOWN) { this.pendingPinch = true; this.lastPinch = now; }
    } else if (this.pinching && f.pinchRatio > CFG.PINCH_EXIT) this.pinching = false;

    const o = f.openness;
    if (this.pinching) { this.gesture = "pinch"; this.t.open = this.t.fist = 0; }
    else if (f.point) { this.gesture = "point"; this.t.open = this.t.fist = 0; }
    else {
      this.t.open = smoothstep(0.55, 0.85, o);
      this.t.fist = 1 - smoothstep(0.20, 0.50, o);
      this.gesture = o > 0.72 ? "open" : o < 0.30 ? "fist" : "none";
    }

    const palmXY = PALM_POINTS.reduce((s, i) => [s[0] + p[i].x / 5, s[1] + p[i].y / 5], [0, 0]);
    const palm = this.fPalm.filter(this.toScreen(palmXY[0], palmXY[1]), camDt);
    let index = this.toScreen(p[8].x, p[8].y);

    this.twoNow = hands.length >= 2;
    if (this.twoNow) {
      const q = hands[1];
      const i2 = this.toScreen(q[8].x, q[8].y);
      index = [(index[0] + i2[0]) / 2, (index[1] + i2[1]) / 2];
      const pq = PALM_POINTS.reduce((s, i) => [s[0] + q[i].x / 5, s[1] + q[i].y / 5], [0, 0]);
      const p2 = this.toScreen(pq[0], pq[1]);
      const d = Math.hypot((palm[0] - p2[0]) * this.aspect, palm[1] - p2[1]);
      if (!this.twoPrev) { this.zoomRef = Math.max(d, 0.08); this.zoomBase = this.t.zoom; }
      this.t.zoom = clamp(this.zoomBase * d / this.zoomRef, CFG.ZOOM_MIN, CFG.ZOOM_MAX);
    }
    this.twoPrev = this.twoNow;

    const idx = this.fIndex.filter(index, camDt);
    this.t.cx = idx[0]; this.t.cy = idx[1]; this.t.height = 1 - palm[1];
    const vx = this.fPalm.dx ? this.fPalm.dx[0] : 0;
    const mag = Math.max(Math.abs(vx) - CFG.ROTATION_DEADZONE, 0);
    this.t.rot = clamp(Math.sign(vx) * mag * CFG.ROTATION_GAIN, -1, 1);
  }
  // Call every render frame.
  update(dt, now) {
    const st = this.state, t = this.t;
    st.pinchEvent = false;
    const was = st.present;
    st.present = (now - this.lastHandTime) < CFG.HAND_LOST_GRACE;
    if (!st.present) {
      t.open = t.fist = t.rot = 0; this.gesture = "none"; this.handsNow = 0; this.twoNow = false;
      this.twoPrev = false; this.pinching = false;
      if (now - this.lastHandTime > 4) t.zoom = 1;
      this.fIndex.reset(); this.fPalm.reset();
    } else if (!was) { st.cx = t.cx; st.cy = t.cy; }
    const k = tau => 1 - Math.exp(-Math.max(dt, 0) / tau);
    const kp = k(0.045);
    st.cx += (t.cx - st.cx) * kp; st.cy += (t.cy - st.cy) * kp;
    st.openAmt += (t.open - st.openAmt) * k(0.12);
    st.fistAmt += (t.fist - st.fistAmt) * k(0.12);
    st.rotation += (t.rot - st.rotation) * k(0.15);
    st.height += (t.height - st.height) * k(0.10);
    st.zoom += (t.zoom - st.zoom) * k(0.10);
    st.gesture = this.gesture; st.numHands = this.handsNow; st.twoHands = this.twoNow;
    if (this.pendingPinch) { st.pinchEvent = true; this.pendingPinch = false; }
    return st;
  }
}
