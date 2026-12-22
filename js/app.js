// app.js - camera + MediaPipe + render loop + UI (browser only)
import { CFG, PALETTES } from "./config.js";
import { GestureRecognizer } from "./gestures.js";
import { ParticleSystem, EFFECTS, createEffect, Accumulator } from "./engine.js";

const $ = id => document.getElementById(id);
const canvas = $("view"), ctx = canvas.getContext("2d", { alpha: false });
const video = $("cam"), marks = $("marks"), mctx = marks.getContext("2d");

const HAND_CONNECTIONS = [[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],
  [9,13],[13,14],[14,15],[15,16],[13,17],[17,18],[18,19],[19,20],[0,17]];
const GESTURE_AR = { none: "—", point: "سبابة", open: "كف مفتوح", fist: "قبضة", pinch: "ضم الأصابع" };

// ------------------------------------------------------------------ state
const S = { effect: 0, palette: "Auto", showCam: true, showMarks: true, running: false, starting: false,
            landmarker: null, stream: null, wake: null };
const rec = new GestureRecognizer();
const ps = new ParticleSystem(1280, 720, CFG.MAX_PARTICLES);
ps.count = CFG.DEFAULT_PARTICLES;
let acc = null, imgData = null, sm, smCtx, q, qCtx, e, eCtx, W = 1, H = 1;

// ------------------------------------------------------------------ canvas sizing
function resize() {
  W = Math.max(1, innerWidth); H = Math.max(1, innerHeight);
  const dpr = Math.min(devicePixelRatio || 1, 1.5);
  canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
  const k = CFG.WORLD_SHORT / Math.min(W, H);
  ps.resize(W * k, H * k);
  rec.aspect = W / H;
  const sc = Math.min(0.5, CFG.BUFFER_LONG_SIDE / Math.max(W, H));
  const sw = Math.max(16, Math.round(W * sc)), sh = Math.max(16, Math.round(H * sc));
  acc = new Accumulator(sw, sh);
  imgData = new ImageData(acc.img, sw, sh);
  const mk = (w, h) => { const c = document.createElement("canvas"); c.width = Math.max(2, w); c.height = Math.max(2, h); return c; };
  sm = mk(sw, sh); smCtx = sm.getContext("2d");
  q = mk(sw >> 2, sh >> 2); qCtx = q.getContext("2d");
  e = mk(sw >> 3, sh >> 3); eCtx = e.getContext("2d");
  setEffect(S.effect);
}
addEventListener("resize", resize);

function setEffect(i) {
  S.effect = i;
  ps.setEffect(createEffect(i));
  ps.setPalette(S.palette);
  document.querySelectorAll(".chip").forEach((c, idx) => c.classList.toggle("on", idx === i));
}

// ------------------------------------------------------------------ rendering
function draw() {
  const eff = ps.effect;
  acc.compose(ps, ps.count, eff.trail, eff.gain * (1 + 0.8 * ps.flash));
  smCtx.putImageData(imgData, 0, 0);
  qCtx.drawImage(sm, 0, 0, q.width, q.height);
  eCtx.drawImage(q, 0, 0, e.width, e.height);
  ctx.imageSmoothingEnabled = true;
  ctx.globalCompositeOperation = "source-over";
  ctx.drawImage(sm, 0, 0, canvas.width, canvas.height);
  ctx.globalCompositeOperation = "lighter";
  const passes = 1 + (eff.glow >= 1.5) + (eff.glow >= 2.5);
  for (let i = 0; i < passes; i++) ctx.drawImage(q, 0, 0, canvas.width, canvas.height);
  ctx.drawImage(e, 0, 0, canvas.width, canvas.height);
  ctx.globalCompositeOperation = "source-over";
}

// The <video> must stay "visible" (not display:none) or iOS Safari stops decoding frames,
// so hiding the preview only makes it transparent.
function showPip() { const p = $("pip"); p.style.display = "block"; p.style.opacity = S.showCam ? "1" : "0"; }

function drawMarks(hands) {
  if (!S.showCam) return;
  const w = marks.width = marks.clientWidth || 112, h = marks.height = marks.clientHeight || 150;
  mctx.clearRect(0, 0, w, h);
  if (!S.showMarks) return;
  // the video is object-fit: cover, so map landmark coordinates through the same crop
  const vw = video.videoWidth || 1, vh = video.videoHeight || 1, s = Math.max(w / vw, h / vh);
  const ox = (w - vw * s) / 2, oy = (h - vh * s) / 2;
  const P = p => [p.x * vw * s + ox, p.y * vh * s + oy];
  mctx.lineWidth = 2; mctx.strokeStyle = "#00dcff"; mctx.fillStyle = "#ff3cc8";
  for (const hand of hands) {
    mctx.beginPath();
    for (const [a, b] of HAND_CONNECTIONS) { const [x1, y1] = P(hand[a]), [x2, y2] = P(hand[b]); mctx.moveTo(x1, y1); mctx.lineTo(x2, y2); }
    mctx.stroke();
    for (const p of hand) { const [x, y] = P(p); mctx.beginPath(); mctx.arc(x, y, 2.5, 0, 6.3); mctx.fill(); }
  }
}

// ------------------------------------------------------------------ camera
const msg = (t, cls = "") => { const m = $("msg"); m.textContent = t; m.className = cls; };

async function loadModel() {
  if (S.landmarker) return;
  const { HandLandmarker, FilesetResolver } = await import(CFG.MP_BUNDLE);
  const fileset = await FilesetResolver.forVisionTasks(CFG.MP_WASM);
  const make = delegate => HandLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: CFG.MODEL_URL, delegate },
    runningMode: "VIDEO", numHands: CFG.MAX_HANDS,
    minHandDetectionConfidence: 0.6, minHandPresenceConfidence: 0.5, minTrackingConfidence: 0.5 });
  try { S.landmarker = await make("GPU"); } catch (err) { console.warn("GPU delegate failed, using CPU", err); S.landmarker = await make("CPU"); }
}

function cameraError(err) {
  const n = err && err.name;
  if (n === "NotAllowedError" || n === "SecurityError") return "تم رفض إذن الكاميرا. اسمح للموقع باستخدام الكاميرا من إعدادات المتصفح ثم أعد المحاولة.";
  if (n === "NotFoundError" || n === "OverconstrainedError") return "لم يتم العثور على كاميرا في هذا الجهاز.";
  if (n === "NotReadableError") return "الكاميرا مستخدمة من تطبيق آخر. أغلقه ثم أعد المحاولة.";
  return "تعذّر تشغيل الكاميرا: " + (err && err.message ? err.message : err);
}

async function startCamera() {
  if (S.running || S.starting) return;
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !isSecureContext) {
    msg("الكاميرا تعمل فقط عبر رابط HTTPS (أو localhost). افتح الموقع من رابط آمن.", "err"); return;
  }
  S.starting = true; setButtons();
  try {
    msg("جاري طلب إذن الكاميرا…", "wait"); hud("جاري تشغيل الكاميرا…", "var(--warn)");
    S.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
    video.srcObject = S.stream; await video.play();
    msg("جاري تحميل نموذج اليد (أول مرة فقط، حوالي 8 MB)…", "wait"); hud("جاري تحميل النموذج…", "var(--warn)");
    try { await loadModel(); } catch (err) {
      throw Object.assign(new Error("تعذّر تحميل نموذج MediaPipe. تأكد من اتصالك بالإنترنت (أول مرة) ثم أعد المحاولة."), { custom: true, cause: err });
    }
    S.running = true; lastVideoTime = -1;
    $("intro").style.display = "none"; msg("");
    showPip();
    try { S.wake = await navigator.wakeLock?.request("screen"); } catch (_) { /* optional */ }
  } catch (err) {
    console.error(err); stopCamera(false);
    msg(err.custom ? err.message : cameraError(err), "err");
  }
  S.starting = false; setButtons();
}

function stopCamera(showIntro = false) {
  S.running = false;
  if (S.stream) S.stream.getTracks().forEach(t => t.stop());
  S.stream = null; video.srcObject = null; $("pip").style.display = "none";
  try { S.wake?.release(); } catch (_) {} S.wake = null;
  mctx.clearRect(0, 0, marks.width, marks.height);
  if (showIntro) $("intro").style.display = "flex";
  setButtons();
}

// ------------------------------------------------------------------ main loop
let last = performance.now(), lastVideoTime = -1, lastCamT = 0, fpsS = 60;
function frame(nowMs) {
  const dt = Math.min(Math.max((nowMs - last) / 1000, 0.001), 0.1), now = nowMs / 1000;
  last = nowMs; fpsS += (1 / dt - fpsS) * 0.05;

  if (S.running && S.landmarker && video.readyState >= 2 && video.currentTime !== lastVideoTime) {
    lastVideoTime = video.currentTime;
    try {
      const res = S.landmarker.detectForVideo(video, nowMs);
      const hands = res.landmarks || [];
      const camDt = lastCamT ? Math.min(now - lastCamT, 0.25) : 1 / 30; lastCamT = now;
      rec.ingest(hands, camDt, now, video.videoWidth / video.videoHeight);
      drawMarks(hands);
    } catch (err) { console.error(err); }
  }
  const gs = rec.update(dt, now);
  ps.update(dt, gs);
  draw();
  updateHud(gs);
  requestAnimationFrame(frame);
}

// ------------------------------------------------------------------ HUD / UI
function hud(text, color) { $("hudText").textContent = text; $("hudDot").style.background = color; }
let lastHud = "";
function updateHud(gs) {
  let t, c;
  if (S.starting) return;
  if (!S.running) { t = "الكاميرا متوقفة (وضع تجريبي)"; c = "var(--dim)"; }
  else if (gs.present) { t = (gs.numHands >= 2 ? "يدان" : "يد") + " · " + GESTURE_AR[gs.gesture]; c = "var(--good)"; }
  else { t = "لا توجد يد"; c = "var(--bad)"; }
  if (t !== lastHud) { lastHud = t; hud(t, c); }
  $("info").textContent = `${ps.effect.name} · ${ps.count} · ${fpsS.toFixed(0)} fps`;
}
function setButtons() {
  $("btnStart").disabled = S.starting; $("btnCam").disabled = S.starting;
  $("btnCam").textContent = S.running ? "إيقاف الكاميرا" : "تشغيل الكاميرا";
  $("btnCam").className = S.running ? "danger" : "primary";
}
function toggleSheet(open) { $("sheet").classList.toggle("open", open ?? !$("sheet").classList.contains("open")); }

function buildUi() {
  EFFECTS.forEach((E, i) => {
    const b = document.createElement("button"); b.className = "chip"; b.textContent = new E().name;
    b.onclick = () => setEffect(i); $("chips").appendChild(b);
  });
  const sel = $("palette");
  ["Auto", ...Object.keys(PALETTES)].forEach(n => { const o = document.createElement("option"); o.value = n; o.textContent = n === "Auto" ? "تلقائي (حسب المؤثر)" : n; sel.appendChild(o); });
  sel.onchange = () => { S.palette = sel.value; ps.setPalette(S.palette); };

  const cnt = $("count"); cnt.min = CFG.MIN_PARTICLES; cnt.max = CFG.MAX_PARTICLES; cnt.step = 500; cnt.value = CFG.DEFAULT_PARTICLES;
  cnt.oninput = () => { ps.setCount(+cnt.value); $("vCount").textContent = cnt.value; }; $("vCount").textContent = cnt.value;
  const spd = $("speed"); spd.min = CFG.MIN_SPEED; spd.max = CFG.MAX_SPEED; spd.value = CFG.DEFAULT_SPEED;
  spd.oninput = () => { ps.speed = +spd.value; $("vSpeed").textContent = (+spd.value).toFixed(2) + "x"; }; $("vSpeed").textContent = "1.00x";

  $("tgCam").onchange = ev => { S.showCam = ev.target.checked; if (S.running) showPip(); };
  $("tgMarks").onchange = ev => { S.showMarks = ev.target.checked; };
  $("btnStart").onclick = startCamera;
  $("btnDemo").onclick = () => { $("intro").style.display = "none"; };
  $("btnCam").onclick = () => { if (S.running) stopCamera(false); else startCamera(); };
  $("gear").onclick = () => toggleSheet(); $("btnClose").onclick = () => toggleSheet(false);
  const full = $("btnFull");
  if (!document.documentElement.requestFullscreen) full.style.display = "none";
  full.onclick = () => { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(() => {}); };
  addEventListener("keydown", ev => {
    if (ev.key >= "1" && ev.key <= "8") setEffect(+ev.key - 1);
    else if (ev.key === "f" || ev.key === "F") full.onclick();
    else if (ev.key === "h" || ev.key === "H") toggleSheet();
  });
  document.addEventListener("visibilitychange", async () => {
    if (!document.hidden && S.running) { try { S.wake = await navigator.wakeLock?.request("screen"); } catch (_) {} }
  });
  // show the gear once the intro is gone
  new MutationObserver(() => { const hidden = $("intro").style.display === "none"; $("gear").style.display = hidden ? "block" : "none"; $("info").style.display = hidden ? "block" : "none"; })
    .observe($("intro"), { attributes: true, attributeFilter: ["style"] });
  setButtons();
}

buildUi();
resize();
requestAnimationFrame(frame);
