// audio.js — every sound in Lanterndeep is synthesised live.
// Rain on stone, a sub-bass drone, a heartbeat that follows how
// close she is, and thirty-odd one-shots for steps, paper, hair,
// water and screaming. No samples, no network, nothing to load.
//
// The context is created lazily on the first user gesture (the
// start click), because browsers refuse audio before that. All
// public functions are safe to call before then: they no-op.

let ctx = null;          // AudioContext, once unlocked
let master = null;       // final gain everything passes through
let rainGain = null;     // looping rain level (hush ducks this)
let droneGain = null;    // looping low drone level
let noiseBuf = null;     // shared white-noise buffer
let volume = 0.85;       // user volume 0..1
let danger = 0;          // 0 calm .. 1 she is on you
let hushed = false;      // rain-stop scare: world goes silent
let ambienceOn = false;
let heartTimer = null;

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const rand = (lo, hi) => lo + Math.random() * (hi - lo);

// Build the graph once. Rain is filtered looping noise with a
// slow swell; the drone is two detuned sines beating against
// each other under the floor of hearing.
function ensureContext() {
  if (ctx) {
    if (ctx.state === 'suspended') ctx.resume();
    return true;
  }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return false;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = volume;
  // a gentle compressor keeps scream+thunder from clipping
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -18;
  comp.ratio.value = 6;
  master.connect(comp);
  comp.connect(ctx.destination);

  const len = ctx.sampleRate * 2;
  noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = noiseBuf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) {
    // slightly browned noise reads as rain, not static
    const white = Math.random() * 2 - 1;
    last = (last + 0.02 * white) / 1.02;
    data[i] = (white * 0.35 + last * 2.4) * 0.6;
  }
  return true;
}

function startRain() {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  src.loop = true;
  const low = ctx.createBiquadFilter();
  low.type = 'lowpass';
  low.frequency.value = 1400;
  const high = ctx.createBiquadFilter();
  high.type = 'highpass';
  high.frequency.value = 320;
  rainGain = ctx.createGain();
  rainGain.gain.value = 0.0;
  src.connect(low); low.connect(high); high.connect(rainGain);
  rainGain.connect(master);
  src.start();
  rainGain.gain.linearRampToValueAtTime(
    hushed ? 0.0 : 0.16, ctx.currentTime + 2.5);
  // slow weather swell so the loop never feels mechanical
  const lfo = ctx.createOscillator();
  lfo.frequency.value = 0.07;
  const lfoGain = ctx.createGain();
  lfoGain.gain.value = 0.035;
  lfo.connect(lfoGain);
  lfoGain.connect(rainGain.gain);
  lfo.start();
}

function startDrone() {
  droneGain = ctx.createGain();
  droneGain.gain.value = 0.0;
  droneGain.connect(master);
  for (const freq of [46, 46.7, 92.3]) {
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.value = freq > 60 ? 0.25 : 0.6;
    osc.connect(g); g.connect(droneGain);
    osc.start();
  }
  droneGain.gain.linearRampToValueAtTime(
    hushed ? 0.0 : 0.05, ctx.currentTime + 3);
}

// Heartbeat: two low thumps whose rate and weight follow danger.
// Scheduled with setTimeout so the interval can breathe.
function scheduleHeart() {
  if (!ctx) return;
  const interval = 1150 - danger * 620;      // 1150ms .. 530ms
  heartTimer = setTimeout(() => {
    if (danger > 0.04 && !hushed) {
      thump(0.10 + danger * 0.30, 58);
      setTimeout(() => thump(0.07 + danger * 0.20, 50), 170);
    }
    scheduleHeart();
  }, interval * rand(0.92, 1.08));
}

function thump(level, freq) {
  if (!ctx) return;
  const t = ctx.currentTime;
  const osc = ctx.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(freq, t);
  osc.frequency.exponentialRampToValueAtTime(freq * 0.55, t + 0.16);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(level, t + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
  osc.connect(g); g.connect(master);
  osc.start(t); osc.stop(t + 0.25);
}

// --- small synthesis helpers -------------------------------------

function panner(pan) {
  if (!ctx.createStereoPanner) return master;
  const p = ctx.createStereoPanner();
  p.pan.value = Math.max(-1, Math.min(1, pan || 0));
  p.connect(master);
  return p;
}

// A pitched tone with an exponential decay envelope; optional
// glide target and stereo placement.
function tone({ type = 'sine', from = 440, to = null, dur = 0.3,
  level = 0.2, pan = 0, delay = 0, attack = 0.01 }) {
  if (!ctx) return;
  const t = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(from, t);
  if (to) osc.frequency.exponentialRampToValueAtTime(
    Math.max(20, to), t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(level, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(g); g.connect(panner(pan));
  osc.start(t); osc.stop(t + dur + 0.05);
}

// Filtered noise burst: steps, splashes, paper, breath, thunder.
function noise({ dur = 0.2, level = 0.2, pan = 0, delay = 0,
  type = 'bandpass', freq = 900, q = 0.8, sweepTo = null,
  attack = 0.01 }) {
  if (!ctx) return;
  const t = ctx.currentTime + delay;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  src.loop = true;
  src.playbackRate.value = rand(0.85, 1.15);
  const filter = ctx.createBiquadFilter();
  filter.type = type;
  filter.frequency.setValueAtTime(freq, t);
  if (sweepTo) filter.frequency.exponentialRampToValueAtTime(
    Math.max(30, sweepTo), t + dur);
  filter.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(level, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(filter); filter.connect(g); g.connect(panner(pan));
  src.start(t, rand(0, 1.5)); src.stop(t + dur + 0.05);
}

// --- public controls ----------------------------------------------

export function startAmbience() {
  if (!ensureContext() || ambienceOn) return;
  ambienceOn = true;
  startRain();
  startDrone();
  scheduleHeart();
}

export function setVolume(v) {
  volume = clamp01(v);
  if (master) {
    master.gain.linearRampToValueAtTime(
      volume, ctx.currentTime + 0.1);
  }
}

export function setDanger(v) {
  danger = clamp01(v);
}

// The rain-stop scare: rain and drone die together, leaving only
// the heartbeat and whatever is breathing behind you.
export function setHush(on) {
  hushed = !!on;
  if (!ctx) return;
  const t = ctx.currentTime;
  if (rainGain) {
    rainGain.gain.cancelScheduledValues(t);
    rainGain.gain.linearRampToValueAtTime(hushed ? 0 : 0.16, t + 0.4);
  }
  if (droneGain) {
    droneGain.gain.cancelScheduledValues(t);
    droneGain.gain.linearRampToValueAtTime(hushed ? 0 : 0.05, t + 0.4);
  }
}

// --- one-shots ------------------------------------------------------
// Every effect guards on ctx so calls before unlock are harmless.
// Pan arguments are -1 (hard left) .. 1 (hard right) and always
// come from her real direction relative to the player's ears.

export const sfx = {
  // wet stone footstep; sprinting lands heavier
  step(run = false) {
    noise({ dur: 0.13, level: run ? 0.30 : 0.18, freq: 420,
      sweepTo: 160, q: 0.6 });
    noise({ dur: 0.07, level: 0.08, freq: 2400, q: 0.5 });
  },

  // a step that answers yours from somewhere in the dark
  echoStep(pan = 0, level = 0.5) {
    noise({ dur: 0.16, level: 0.16 * level, pan, freq: 380,
      sweepTo: 140, q: 0.7, delay: 0.02 });
    noise({ dur: 0.12, level: 0.07 * level, pan: pan * 0.6,
      freq: 300, sweepTo: 120, delay: 0.34 });
  },

  // bare feet in standing water, coming closer
  splashStep(pan = 0, level = 0.6) {
    noise({ dur: 0.22, level: 0.22 * level, pan, freq: 1100,
      sweepTo: 500, q: 0.5 });
    noise({ dur: 0.10, level: 0.10 * level, pan, freq: 3000,
      delay: 0.05 });
  },

  // embroidered shoes on wet stone: soft, wrong, empty
  shoeStep(pan = 0, level = 0.6) {
    noise({ dur: 0.10, level: 0.13 * level, pan, freq: 700,
      sweepTo: 300, q: 1.2 });
    tone({ type: 'triangle', from: 210, to: 150, dur: 0.09,
      level: 0.05 * level, pan });
  },

  // the mirror-walker's reversed step
  mirrorStep(pan = 0, level = 0.6) {
    noise({ dur: 0.18, level: 0.15 * level, pan, freq: 260,
      sweepTo: 640, q: 0.8, attack: 0.09 });
  },

  // paper effigy: dry creak of bamboo and paste
  paperCreak(pan = 0, level = 0.7) {
    noise({ dur: 0.35, level: 0.16 * level, pan, freq: 1800,
      sweepTo: 900, q: 4 });
    noise({ dur: 0.22, level: 0.10 * level, pan, freq: 2600,
      sweepTo: 1500, q: 5, delay: 0.08 });
  },

  paperStep(pan = 0, level = 0.6) {
    noise({ dur: 0.14, level: 0.18 * level, pan, freq: 1500,
      sweepTo: 700, q: 1.4 });
    tone({ type: 'triangle', from: 130, to: 90, dur: 0.10,
      level: 0.06 * level, pan });
  },

  paperFlutter(pan = 0, level = 0.6) {
    for (let i = 0; i < 4; i++) {
      noise({ dur: 0.09, level: 0.10 * level, pan,
        freq: rand(1600, 2600), q: 2, delay: i * 0.09 });
    }
  },

  // a palm pressing through wet paper from the other side
  paperPress(pan = 0) {
    noise({ dur: 0.6, level: 0.20, pan, freq: 900,
      sweepTo: 350, q: 1.1, attack: 0.18 });
    tone({ type: 'sine', from: 90, to: 55, dur: 0.6,
      level: 0.14, pan });
  },

  bump() {
    tone({ type: 'sine', from: 110, to: 60, dur: 0.18, level: 0.25 });
    noise({ dur: 0.10, level: 0.12, freq: 500, sweepTo: 200 });
  },

  coin() {
    tone({ type: 'triangle', from: 1560, dur: 0.18, level: 0.12 });
    tone({ type: 'triangle', from: 2090, dur: 0.28,
      level: 0.10, delay: 0.06 });
  },

  // brass key: a bright chime that curdles a quarter-tone flat
  key() {
    tone({ type: 'triangle', from: 1320, dur: 0.5, level: 0.16 });
    tone({ type: 'triangle', from: 1980, dur: 0.6,
      level: 0.10, delay: 0.05 });
    tone({ type: 'sine', from: 1245, to: 1180, dur: 0.9,
      level: 0.07, delay: 0.22 });
  },

  locked() {
    tone({ type: 'square', from: 180, to: 120, dur: 0.12,
      level: 0.08 });
    noise({ dur: 0.08, level: 0.14, freq: 900, q: 3 });
    noise({ dur: 0.08, level: 0.12, freq: 700, q: 3, delay: 0.14 });
  },

  unlock() {
    noise({ dur: 0.10, level: 0.16, freq: 1200, q: 2 });
    tone({ type: 'triangle', from: 660, dur: 0.3, level: 0.12,
      delay: 0.08 });
    tone({ type: 'triangle', from: 990, dur: 0.5, level: 0.12,
      delay: 0.20 });
    noise({ dur: 0.7, level: 0.10, freq: 300, sweepTo: 900,
      delay: 0.25, attack: 0.2 });
  },

  thunder(level = 1) {
    noise({ dur: 2.6, level: 0.5 * level, type: 'lowpass',
      freq: 900, sweepTo: 70, attack: 0.02 });
    noise({ dur: 1.4, level: 0.22 * level, type: 'lowpass',
      freq: 2400, sweepTo: 300, delay: 0.05 });
    tone({ type: 'sine', from: 52, to: 34, dur: 2.2,
      level: 0.30 * level });
  },

  // her scream: two detuned saws tearing upward then collapsing
  scream() {
    tone({ type: 'sawtooth', from: 700, to: 1750, dur: 0.35,
      level: 0.20, attack: 0.03 });
    tone({ type: 'sawtooth', from: 743, to: 1660, dur: 0.4,
      level: 0.16, attack: 0.03 });
    tone({ type: 'sawtooth', from: 1750, to: 420, dur: 0.8,
      level: 0.18, delay: 0.32 });
    noise({ dur: 0.9, level: 0.14, freq: 2800, sweepTo: 900,
      q: 0.6, delay: 0.05 });
  },

  sting() {
    tone({ type: 'sawtooth', from: 110, to: 104, dur: 0.9,
      level: 0.16 });
    tone({ type: 'sawtooth', from: 116.5, to: 110, dur: 0.9,
      level: 0.16 });
    tone({ type: 'triangle', from: 1244, to: 1175, dur: 0.7,
      level: 0.08 });
  },

  whisper(pan = 0, level = 0.7) {
    // formant-ish band noise, shaped like syllables
    const syllables = 3 + Math.floor(Math.random() * 3);
    for (let i = 0; i < syllables; i++) {
      noise({ dur: rand(0.10, 0.2), level: 0.13 * level, pan,
        freq: rand(900, 1900), sweepTo: rand(500, 900), q: 6,
        delay: i * rand(0.13, 0.2), attack: 0.04 });
    }
  },

  breathBehind() {
    noise({ dur: 0.9, level: 0.20, pan: rand(-0.25, 0.25),
      freq: 650, sweepTo: 380, q: 0.7, attack: 0.3 });
    noise({ dur: 0.7, level: 0.13, pan: rand(-0.2, 0.2),
      freq: 520, sweepTo: 300, q: 0.7, delay: 0.85, attack: 0.25 });
  },

  growl(level = 0.5) {
    const v = clamp01(level);
    tone({ type: 'sawtooth', from: 68, to: 54, dur: 0.8,
      level: 0.10 + v * 0.14 });
    tone({ type: 'square', from: 102, to: 81, dur: 0.8,
      level: 0.04 + v * 0.06 });
    noise({ dur: 0.8, level: 0.05 + v * 0.07, freq: 300,
      sweepTo: 180, q: 0.8, attack: 0.15 });
  },

  // she counts your steps aloud, from wherever she really is
  count(n = 1, pan = 0) {
    const base = 520 - Math.min(n, 10) * 14;
    tone({ type: 'triangle', from: base, to: base * 0.82,
      dur: 0.34, level: 0.13, pan, attack: 0.05 });
    noise({ dur: 0.3, level: 0.07, pan, freq: 1200,
      sweepTo: 700, q: 5, attack: 0.06 });
  },

  cry(pan = 0, level = 0.6) {
    for (let i = 0; i < 3; i++) {
      tone({ type: 'sine', from: 880, to: 620, dur: 0.42,
        level: 0.09 * level, pan, delay: i * 0.55, attack: 0.09 });
      tone({ type: 'sine', from: 1320, to: 930, dur: 0.42,
        level: 0.03 * level, pan, delay: i * 0.55, attack: 0.09 });
    }
  },

  scratch(pan = 0, level = 0.8) {
    for (let i = 0; i < 4; i++) {
      noise({ dur: 0.16, level: 0.13 * level, pan,
        freq: rand(2200, 3400), sweepTo: 1200, q: 7,
        delay: i * 0.17 });
    }
  },

  crawlScrape(pan = 0, level = 0.7) {
    noise({ dur: 0.7, level: 0.16 * level, pan, freq: 480,
      sweepTo: 240, q: 1.3, attack: 0.12 });
    noise({ dur: 0.4, level: 0.09 * level, pan, freq: 1600,
      sweepTo: 800, q: 3, delay: 0.15 });
  },

  hairBrush(pan = 0, level = 0.7) {
    noise({ dur: 0.8, level: 0.11 * level, pan, freq: 3400,
      sweepTo: 1800, q: 0.5, attack: 0.25 });
  },

  ceilHair(pan = 0, level = 0.7) {
    noise({ dur: 1.0, level: 0.10 * level, pan, freq: 2600,
      sweepTo: 1400, q: 0.5, attack: 0.3 });
    tone({ type: 'sine', from: 1180, to: 940, dur: 0.8,
      level: 0.03 * level, pan, delay: 0.2 });
  },

  vanish() {
    noise({ dur: 0.5, level: 0.16, freq: 2400, sweepTo: 300,
      q: 0.7 });
    tone({ type: 'sine', from: 880, to: 220, dur: 0.5,
      level: 0.06 });
  },

  lanternOut() {
    noise({ dur: 0.35, level: 0.22, freq: 1600, sweepTo: 400,
      q: 0.6 });
    tone({ type: 'sine', from: 320, to: 90, dur: 0.4, level: 0.10 });
  },

  relight() {
    noise({ dur: 0.12, level: 0.14, freq: 2800, q: 2 });
    tone({ type: 'triangle', from: 520, to: 780, dur: 0.25,
      level: 0.08, delay: 0.06 });
  },

  coverLantern() {
    noise({ dur: 0.3, level: 0.12, freq: 800, sweepTo: 300,
      q: 0.8, attack: 0.08 });
  },

  uncoverLantern() {
    noise({ dur: 0.25, level: 0.10, freq: 500, sweepTo: 1300,
      q: 0.8, attack: 0.05 });
  },

  puddleFace() {
    noise({ dur: 0.8, level: 0.14, freq: 900, sweepTo: 420,
      q: 0.6, attack: 0.2 });
    tone({ type: 'sine', from: 392, to: 370, dur: 1.1,
      level: 0.07, delay: 0.15 });
    tone({ type: 'sine', from: 466, to: 440, dur: 1.1,
      level: 0.05, delay: 0.15 });
  },

  wetWriting() {
    for (let i = 0; i < 5; i++) {
      noise({ dur: 0.28, level: 0.08, freq: rand(700, 1100),
        sweepTo: 450, q: 2.5, delay: i * 0.3, attack: 0.08 });
    }
  },

  wallFace() {
    tone({ type: 'sine', from: 74, to: 49, dur: 1.2, level: 0.22,
      attack: 0.25 });
    noise({ dur: 1.0, level: 0.10, freq: 260, sweepTo: 140,
      q: 0.9, attack: 0.3 });
  },

  wallFaceOpen() {
    noise({ dur: 0.6, level: 0.18, freq: 500, sweepTo: 1500,
      q: 1.2 });
    tone({ type: 'sawtooth', from: 196, to: 392, dur: 0.6,
      level: 0.07 });
  },

  win() {
    const notes = [523, 659, 784, 1047];
    notes.forEach((freq, i) => {
      tone({ type: 'triangle', from: freq, dur: 0.7,
        level: 0.13, delay: i * 0.16 });
    });
    noise({ dur: 1.6, level: 0.05, freq: 3000, sweepTo: 1200,
      delay: 0.2, attack: 0.4 });
  },
};
