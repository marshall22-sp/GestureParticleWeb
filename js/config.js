// config.js - all tunable numbers (same meaning as config.py in the desktop version)
export const CFG = {
  // Where MediaPipe is loaded from. To run 100% offline, download these files into /vendor
  // and change the three lines (see README.md).
  MP_BUNDLE: "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs",
  MP_WASM: "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm",
  MODEL_URL: "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",

  WORLD_SHORT: 720,          // logical size of the short screen side
  MAX_HANDS: 2,
  HAND_LOST_GRACE: 0.30,
  INPUT_MARGIN: 0.10,
  OPEN_RATIO_CURLED: 1.05,
  OPEN_RATIO_EXTENDED: 1.75,
  PINCH_ENTER: 0.28,
  PINCH_EXIT: 0.45,
  PINCH_COOLDOWN: 0.45,
  ROTATION_DEADZONE: 0.12,
  ROTATION_GAIN: 1.1,
  ZOOM_MIN: 0.35,
  ZOOM_MAX: 3.0,

  MIN_PARTICLES: 1000,
  MAX_PARTICLES: 20000,
  DEFAULT_PARTICLES: 5000,
  MIN_SPEED: 0.25,
  MAX_SPEED: 3.0,
  DEFAULT_SPEED: 1.0,
  BUFFER_LONG_SIDE: 640,     // particle buffer resolution (lower = faster)
};

export const PALETTES = {
  Neon:    [[0,255,255],[80,120,255],[255,0,200],[255,120,255]],
  Fire:    [[255,245,180],[255,190,60],[255,90,10],[170,20,0],[40,0,0]],
  Ocean:   [[200,255,255],[0,200,255],[0,90,255],[10,20,120]],
  Aurora:  [[120,255,160],[0,230,200],[80,120,255],[190,60,255]],
  Galaxy:  [[255,255,255],[180,200,255],[130,90,255],[255,70,170],[60,20,120]],
  Rainbow: [[255,0,0],[255,200,0],[0,255,80],[0,170,255],[180,0,255],[255,0,120]],
  Gold:    [[255,255,220],[255,215,80],[255,140,0],[150,60,0]],
  Ice:     [[255,255,255],[190,230,255],[110,170,255],[60,90,200]],
  Smoke:   [[235,240,250],[170,180,200],[110,120,145],[50,55,75]],
};
