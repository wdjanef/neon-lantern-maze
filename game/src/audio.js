// Tiny WebAudio synth: footsteps, key chime, coin, door, win fanfare. No assets.
let ctx = null, master = null, volume = 0.85;
function ac() {
  if (!ctx) {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain();
    master.gain.value = volume;
    master.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}
function out() { ac(); return master; }
export function setVolume(v) {
  volume = Math.max(0, Math.min(1, v));
  if (master) master.gain.value = volume;
}
export function getVolume() { return volume; }
function tone(freq, dur, type = 'sine', gain = 0.12, when = 0, slide = 0) {
  try {
    const a = ac(), t = a.currentTime + when;
    const o = a.createOscillator(), g = a.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(out());
    o.start(t); o.stop(t + dur + 0.02);
  } catch { /* audio is decoration */ }
}
export const sfx = {
  step: () => tone(180 + Math.random() * 40, 0.05, 'triangle', 0.03),
  // her step, half a beat behind yours: wetter, lower, panned to
  // wherever she actually is — and one more after you stop.
  echoStep: (pan = 0, close = 0.5) => {
    try {
      const a = ac(), t = a.currentTime;
      const dest = a.createStereoPanner ? a.createStereoPanner() : null;
      if (dest) { dest.pan.value = Math.max(-1, Math.min(1, pan)); dest.connect(out()); }
      const sink = dest || out();
      const len = Math.floor(a.sampleRate * 0.16), buf = a.createBuffer(1, len, a.sampleRate);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < len; i++)
        ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.2);
      const src = a.createBufferSource(); src.buffer = buf;
      const lp = a.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 640;
      const g = a.createGain(); g.gain.value = 0.10 + close * 0.16;
      src.connect(lp).connect(g).connect(sink); src.start(t);
      const o = a.createOscillator(), og = a.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(96, t);
      o.frequency.exponentialRampToValueAtTime(52, t + 0.14);
      og.gain.setValueAtTime(0.05 + close * 0.09, t);
      og.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
      o.connect(og).connect(sink); o.start(t); o.stop(t + 0.18);
    } catch { /* audio is decoration */ }
  },
  // her backwards step: a wet drag that swells instead of striking —
  // the sound of a footstep played in reverse, panned to her side
  mirrorStep: (pan = 0, close = 0.5) => {
    try {
      const a = ac(), t = a.currentTime;
      const dest = a.createStereoPanner ? a.createStereoPanner() : null;
      if (dest) { dest.pan.value = Math.max(-1, Math.min(1, pan)); dest.connect(out()); }
      const sink = dest || out();
      const len = Math.floor(a.sampleRate * 0.3), buf = a.createBuffer(1, len, a.sampleRate);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < len; i++)
        ch[i] = (Math.random() * 2 - 1) * Math.pow(i / len, 2.4);
      const src = a.createBufferSource(); src.buffer = buf;
      const bp = a.createBiquadFilter(); bp.type = 'bandpass';
      bp.frequency.setValueAtTime(480, t);
      bp.frequency.exponentialRampToValueAtTime(1150, t + 0.28);
      const g = a.createGain(); g.gain.value = 0.05 + close * 0.11;
      src.connect(bp).connect(g).connect(sink); src.start(t);
      const o = a.createOscillator(), og = a.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(58, t);
      o.frequency.exponentialRampToValueAtTime(104, t + 0.26);
      og.gain.setValueAtTime(0.02 + close * 0.05, t);
      og.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
      o.connect(og).connect(sink); o.start(t); o.stop(t + 0.32);
    } catch { /* audio is decoration */ }
  },
  // she counts: one wet syllable-pulse per twenty steps, panned to
  // where she stands — the number is in the rhythm, not the words
  count: (tens = 1, pan = 0) => {
    try {
      const a2 = ac(), t = a2.currentTime;
      const dest = a2.createStereoPanner ? a2.createStereoPanner() : null;
      if (dest) { dest.pan.value = Math.max(-1, Math.min(1, pan)); dest.connect(out()); }
      const sink = dest || out();
      const n = Math.max(1, Math.min(6, Math.round(tens)));
      for (let i = 0; i < n; i++) {
        const at = t + i * 0.34;
        const len = Math.floor(a2.sampleRate * 0.22), buf = a2.createBuffer(1, len, a2.sampleRate);
        const ch = buf.getChannelData(0);
        for (let j = 0; j < len; j++)
          ch[j] = (Math.random() * 2 - 1) * Math.sin(Math.PI * j / len);
        const src = a2.createBufferSource(); src.buffer = buf;
        const bp = a2.createBiquadFilter(); bp.type = 'bandpass';
        bp.frequency.setValueAtTime(900 - i * 70, at);
        bp.frequency.exponentialRampToValueAtTime(420, at + 0.2);
        bp.Q.value = 6;
        const g = a2.createGain();
        g.gain.setValueAtTime(0.0001, at);
        g.gain.exponentialRampToValueAtTime(0.16, at + 0.05);
        g.gain.exponentialRampToValueAtTime(0.0001, at + 0.22);
        src.connect(bp).connect(g).connect(sink); src.start(at);
      }
    } catch { /* audio is decoration */ }
  },
  bump: () => tone(90, 0.09, 'square', 0.05, 0, -40),
  coin: () => { tone(988, 0.09, 'sine', 0.1); tone(1319, 0.16, 'sine', 0.1, 0.07); },
  key: () => [660, 880, 1320].forEach((f, i) => tone(f, 0.18, 'triangle', 0.12, i * 0.09)),
  unlock: () => { tone(392, 0.2, 'triangle', 0.14); tone(784, 0.35, 'triangle', 0.14, 0.15); },
  locked: () => tone(220, 0.15, 'square', 0.06, 0, -60),
  win: () => [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, 0.4, 'triangle', 0.14, i * 0.13)),
  // The Warden: a wet, detuned growl that swells as it closes in.
  growl: (heat = 0.5) => {
    tone(58, 0.9, 'sawtooth', 0.05 + heat * 0.10, 0, -18);
    tone(87, 0.9, 'square', 0.03 + heat * 0.06, 0.05, -30);
    tone(116, 0.7, 'triangle', 0.02 + heat * 0.04, 0.1, -44);
  },
  // Jumpscare scream: shrieking glissando + noise burst + sub thump.
  scream: () => {
    try {
      const a = ac(), t = a.currentTime;
      for (const [f0, f1, g] of [[1900, 420, 0.20], [2400, 560, 0.14], [1250, 300, 0.16]]) {
        const o = a.createOscillator(), gn = a.createGain();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(f0, t);
        o.frequency.exponentialRampToValueAtTime(f1, t + 0.65);
        gn.gain.setValueAtTime(g, t);
        gn.gain.exponentialRampToValueAtTime(0.0001, t + 0.8);
        o.connect(gn).connect(out()); o.start(t); o.stop(t + 0.85);
      }
      const len = a.sampleRate * 0.5, buf = a.createBuffer(1, len, a.sampleRate);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * (1 - i / len);
      const src = a.createBufferSource(); src.buffer = buf;
      const bp = a.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1600; bp.Q.value = 0.7;
      const ng = a.createGain(); ng.gain.value = 0.30;
      src.connect(bp).connect(ng).connect(out()); src.start(t);
      tone(52, 0.7, 'sine', 0.34, 0, -22);
    } catch { /* audio is decoration */ }
  },
  sting: () => { tone(1568, 0.5, 'sawtooth', 0.07, 0, -900); tone(1175, 0.5, 'square', 0.05, 0.03, -700); },
  // thunder: cracked noise burst rolling into a long low rumble
  thunder: (delay = 0.6) => {
    try {
      const a = ac(), t = a.currentTime + delay;
      const len = a.sampleRate * 3.2, buf = a.createBuffer(1, len, a.sampleRate);
      const ch = buf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        last = (last + 0.02 * white) / 1.02; // brown-ish rumble
        const env = Math.min(1, i / (a.sampleRate * 0.06)) * Math.pow(1 - i / len, 1.6);
        ch[i] = (last * 3.2 + white * 0.25 * Math.pow(1 - i / len, 3)) * env;
      }
      const src = a.createBufferSource(); src.buffer = buf;
      const lp = a.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420;
      const g = a.createGain(); g.gain.value = 0.85;
      src.connect(lp).connect(g).connect(out()); src.start(t);
      tone(38, 2.4, 'sine', 0.20, delay, -14);
    } catch { /* audio is decoration */ }
  },
  // a whisper right beside your ear, too close, saying nothing you can
  // make out: three wet syllable bursts sweeping across the stereo field.
  // pan -1..1 (which ear), close 0..1 (how near she is).
  whisper: (pan = 0, close = 0) => {
    try {
      const a = ac(), t = a.currentTime;
      const dest = a.createStereoPanner ? a.createStereoPanner() : null;
      if (dest) {
        dest.pan.setValueAtTime(Math.max(-1, Math.min(1, pan)), t);
        // she drifts from one ear toward the other as she speaks
        dest.pan.linearRampToValueAtTime(Math.max(-1, Math.min(1, -pan * 0.55)), t + 1.15);
        dest.connect(out());
      }
      const sink = dest || out();
      const syllables = [[2600, 1100, 0], [1900, 750, 0.34], [2900, 900, 0.68]];
      for (const [f0, f1, at] of syllables) {
        const dur = 0.42;
        const len = Math.floor(a.sampleRate * dur), buf = a.createBuffer(1, len, a.sampleRate);
        const ch = buf.getChannelData(0);
        for (let i = 0; i < len; i++) {
          const env = Math.sin(i / len * Math.PI);
          ch[i] = (Math.random() * 2 - 1) * env * env *
            (0.55 + 0.45 * Math.sin(i / a.sampleRate * 31));
        }
        const src = a.createBufferSource(); src.buffer = buf;
        const bp = a.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 3.1;
        bp.frequency.setValueAtTime(f0, t + at);
        bp.frequency.exponentialRampToValueAtTime(f1, t + at + dur);
        const g = a.createGain();
        g.gain.setValueAtTime(0.0001, t + at);
        g.gain.exponentialRampToValueAtTime(0.13 + close * 0.15, t + at + 0.09);
        g.gain.exponentialRampToValueAtTime(0.0001, t + at + dur);
        src.connect(bp).connect(g).connect(sink); src.start(t + at);
      }
      // breath under the words — the part that makes it feel near
      tone(118, 1.05, 'sine', 0.028 + close * 0.035, 0.05, -34);
    } catch { /* audio is decoration */ }
  },
  // the lantern dies: a hiss, a glass tick, then nothing
  lanternOut: () => {
    try {
      const a = ac(), t = a.currentTime;
      const len = Math.floor(a.sampleRate * 0.55), buf = a.createBuffer(1, len, a.sampleRate);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 1.7);
      const src = a.createBufferSource(); src.buffer = buf;
      const hp = a.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 2600;
      const g = a.createGain(); g.gain.value = 0.20;
      src.connect(hp).connect(g).connect(out()); src.start(t);
      tone(2100, 0.07, 'triangle', 0.05, 0.30, -900); // cooling glass tick
      tone(72, 0.5, 'sine', 0.16, 0.02, -26);          // the dark lands
    } catch { /* audio is decoration */ }
  },
  // breath on the back of your neck: two slow wet exhales, centred
  // behind you, no words at all
  breathBehind: () => {
    try {
      const a = ac(), t = a.currentTime;
      for (const at of [0, 1.15]) {
        const dur = 0.95, len = Math.floor(a.sampleRate * dur);
        const buf = a.createBuffer(1, len, a.sampleRate), ch = buf.getChannelData(0);
        for (let i = 0; i < len; i++) {
          const env = Math.sin(i / len * Math.PI);
          ch[i] = (Math.random() * 2 - 1) * env * env;
        }
        const src = a.createBufferSource(); src.buffer = buf;
        const lp = a.createBiquadFilter(); lp.type = 'lowpass';
        lp.frequency.setValueAtTime(1500, t + at);
        lp.frequency.exponentialRampToValueAtTime(420, t + at + dur);
        const g = a.createGain();
        g.gain.setValueAtTime(0.0001, t + at);
        g.gain.exponentialRampToValueAtTime(0.22, t + at + 0.28);
        g.gain.exponentialRampToValueAtTime(0.0001, t + at + dur);
        src.connect(lp).connect(g).connect(out()); src.start(t + at);
      }
      tone(96, 2.0, 'sine', 0.05, 0.1, -30);
    } catch { /* audio is decoration */ }
  },
  // a woman crying inside the walls: three wet sobs, formant-swept,
  // panned to wherever the sound pretends to come from. It is bait.
  cry: (pan = 0, close = 0.4) => {
    try {
      const a = ac(), t = a.currentTime;
      const dest = a.createStereoPanner ? a.createStereoPanner() : null;
      if (dest) { dest.pan.value = Math.max(-1, Math.min(1, pan)); dest.connect(out()); }
      const sink = dest || out();
      for (const [at, f0, dur] of [[0, 760, 0.85], [1.15, 690, 0.95], [2.45, 810, 1.25]]) {
        const o = a.createOscillator(), o2 = a.createOscillator();
        o.type = 'sine'; o2.type = 'triangle';
        // sob contour: catch in the throat, fall, shudder on the way down
        o.frequency.setValueAtTime(f0 * 0.82, t + at);
        o.frequency.exponentialRampToValueAtTime(f0, t + at + 0.14);
        o.frequency.exponentialRampToValueAtTime(f0 * 0.62, t + at + dur);
        o2.frequency.setValueAtTime(f0 * 2.02, t + at);
        o2.frequency.exponentialRampToValueAtTime(f0 * 1.24, t + at + dur);
        const vib = a.createOscillator(), vg = a.createGain();
        vib.frequency.value = 11 + Math.random() * 4; vg.gain.value = f0 * 0.035;
        vib.connect(vg).connect(o.frequency);
        const bp = a.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 2.4;
        bp.frequency.setValueAtTime(1150, t + at);
        bp.frequency.exponentialRampToValueAtTime(640, t + at + dur);
        const g = a.createGain();
        g.gain.setValueAtTime(0.0001, t + at);
        g.gain.exponentialRampToValueAtTime(0.055 + close * 0.075, t + at + 0.16);
        g.gain.exponentialRampToValueAtTime(0.0001, t + at + dur);
        const g2 = a.createGain(); g2.gain.value = 0.35;
        o.connect(bp); o2.connect(g2).connect(bp); bp.connect(g).connect(sink);
        o.start(t + at); o2.start(t + at); vib.start(t + at);
        o.stop(t + at + dur + 0.05); o2.stop(t + at + dur + 0.05); vib.stop(t + at + dur + 0.05);
        // the wet inhale between sobs
        const len = Math.floor(a.sampleRate * 0.3), buf = a.createBuffer(1, len, a.sampleRate);
        const ch = buf.getChannelData(0);
        for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * Math.sin(i / len * Math.PI);
        const src = a.createBufferSource(); src.buffer = buf;
        const hp = a.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1800;
        const ng = a.createGain(); ng.gain.value = 0.028 + close * 0.03;
        src.connect(hp).connect(ng).connect(sink); src.start(t + at + dur * 0.82);
      }
    } catch { /* audio is decoration */ }
  },
  // hair brushing past your face: dry strands, too many, too close
  hairBrush: (close = 0.5) => {
    try {
      const a = ac(), t = a.currentTime;
      for (const at of [0, 0.16, 0.34]) {
        const dur = 0.5, len = Math.floor(a.sampleRate * dur);
        const buf = a.createBuffer(1, len, a.sampleRate), ch = buf.getChannelData(0);
        for (let i = 0; i < len; i++)
          ch[i] = (Math.random() * 2 - 1) * Math.sin(i / len * Math.PI)
            * (0.6 + 0.4 * Math.sin(i / a.sampleRate * 47 + at * 20));
        const src = a.createBufferSource(); src.buffer = buf;
        const bp = a.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.1;
        bp.frequency.setValueAtTime(3400, t + at);
        bp.frequency.exponentialRampToValueAtTime(1300, t + at + dur);
        const g = a.createGain();
        g.gain.setValueAtTime(0.0001, t + at);
        g.gain.exponentialRampToValueAtTime(0.05 + close * 0.11, t + at + 0.12);
        g.gain.exponentialRampToValueAtTime(0.0001, t + at + dur);
        src.connect(bp).connect(g).connect(out()); src.start(t + at);
      }
      tone(84, 0.7, 'sine', 0.05 + close * 0.06, 0.05, -28);
    } catch { /* audio is decoration */ }
  },
  // nails dragged down stone beside you, panned to the wall she is
  // inside: four gritty strokes that slow down as they go deeper
  scratch: (pan = 0, close = 0.5) => {
    try {
      const a = ac(), t = a.currentTime;
      const dest = a.createStereoPanner ? a.createStereoPanner() : null;
      if (dest) { dest.pan.value = Math.max(-1, Math.min(1, pan)); dest.connect(out()); }
      const sink = dest || out();
      for (let s = 0; s < 4; s++) {
        const at = s * 0.09, dur = 0.55 + s * 0.07;
        const len = Math.floor(a.sampleRate * dur);
        const buf = a.createBuffer(1, len, a.sampleRate), ch = buf.getChannelData(0);
        for (let i = 0; i < len; i++)
          ch[i] = (Math.random() * 2 - 1) * Math.sin(i / len * Math.PI)
            * (0.55 + 0.45 * Math.sin(i / a.sampleRate * (90 - s * 13)));
        const src = a.createBufferSource(); src.buffer = buf;
        const bp = a.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 6;
        bp.frequency.setValueAtTime(4200 - s * 650, t + at);
        bp.frequency.exponentialRampToValueAtTime(1500 - s * 180, t + at + dur);
        const g = a.createGain();
        g.gain.setValueAtTime(0.0001, t + at);
        g.gain.exponentialRampToValueAtTime(0.035 + close * 0.075, t + at + 0.08);
        g.gain.exponentialRampToValueAtTime(0.0001, t + at + dur);
        src.connect(bp).connect(g).connect(sink); src.start(t + at);
      }
      tone(58, 0.8, 'sine', 0.04 + close * 0.05, 0.1, -18);
    } catch { /* audio is decoration */ }
  },
  // a palm pressing lantern paper from the inside: slow creak of
  // fibres giving, five soft finger taps, then the drag down
  paperPress: (pan = 0) => {
    try {
      const a = ac(), t = a.currentTime;
      const dest = a.createStereoPanner ? a.createStereoPanner() : null;
      if (dest) { dest.pan.value = Math.max(-1, Math.min(1, pan)); dest.connect(out()); }
      const sink = dest || out();
      const len = Math.floor(a.sampleRate * 2.6);
      const buf = a.createBuffer(1, len, a.sampleRate), ch = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        const u = i / len;
        ch[i] = (Math.random() * 2 - 1) * Math.sin(u * Math.PI)
          * (0.4 + 0.6 * Math.abs(Math.sin(u * 40)) * (u > 0.55 ? 1.6 : 0.7));
      }
      const src = a.createBufferSource(); src.buffer = buf;
      const lp = a.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 2;
      lp.frequency.setValueAtTime(900, t);
      lp.frequency.exponentialRampToValueAtTime(2400, t + 1.4);
      lp.frequency.exponentialRampToValueAtTime(700, t + 2.6);
      const g = a.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.16, t + 1.1);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 2.6);
      src.connect(lp).connect(g).connect(sink); src.start(t);
      for (let f = 0; f < 5; f++)
        tone(180 + f * 37, 0.16, 'sine', 0.05, 0.35 + f * 0.22, -60);
      tone(52, 1.6, 'sine', 0.10, 0.9, -14);
    } catch { /* audio is decoration */ }
  },
  // she was never there: a sucked-in whoosh and one glass tick
  vanish: () => {
    try {
      const a = ac(), t = a.currentTime;
      const len = Math.floor(a.sampleRate * 0.5), buf = a.createBuffer(1, len, a.sampleRate);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < len; i++)
        ch[i] = (Math.random() * 2 - 1) * Math.pow(i / len, 1.6) * (1 - i / len);
      const src = a.createBufferSource(); src.buffer = buf;
      const bp = a.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.4;
      bp.frequency.setValueAtTime(320, t);
      bp.frequency.exponentialRampToValueAtTime(2600, t + 0.42);
      const g = a.createGain(); g.gain.value = 0.30;
      src.connect(bp).connect(g).connect(out()); src.start(t);
      tone(1900, 0.06, 'triangle', 0.045, 0.44, -1100);
      tone(64, 0.45, 'sine', 0.14, 0.40, -20);
    } catch { /* audio is decoration */ }
  },
  // relight: match strike, flame catches with a soft whoomph
  relight: () => {
    try {
      const a = ac(), t = a.currentTime;
      const len = Math.floor(a.sampleRate * 0.4), buf = a.createBuffer(1, len, a.sampleRate);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * Math.sin(i / len * Math.PI);
      const src = a.createBufferSource(); src.buffer = buf;
      const bp = a.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 0.8;
      bp.frequency.setValueAtTime(700, t);
      bp.frequency.exponentialRampToValueAtTime(2400, t + 0.35);
      const g = a.createGain(); g.gain.value = 0.16;
      src.connect(bp).connect(g).connect(out()); src.start(t);
      tone(523, 0.35, 'triangle', 0.05, 0.12, 180);
    } catch { /* audio is decoration */ }
  },
  // wet writing seeping through stone: three slow drips, one per
  // character, each lower and closer than the last, under a seep of
  // water moving inside the wall where no water should move
  wetWriting: () => {
    try {
      const a = ac(), t = a.currentTime;
      const len = Math.floor(a.sampleRate * 3.4);
      const buf = a.createBuffer(1, len, a.sampleRate), ch = buf.getChannelData(0);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const u = i / len;
        lp += ((Math.random() * 2 - 1) - lp) * 0.045; // muffled, inside stone
        ch[i] = lp * Math.sin(u * Math.PI) * (0.7 + 0.3 * Math.sin(u * 22));
      }
      const src = a.createBufferSource(); src.buffer = buf;
      const filt = a.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = 620;
      const g = a.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.20, t + 1.2);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 3.4);
      src.connect(filt).connect(g).connect(out()); src.start(t);
      // one drip per character: 别… 回… 头…
      [0.35, 1.25, 2.15].forEach((at, i) => {
        tone(1180 - i * 260, 0.22, 'sine', 0.055 + i * 0.02, at, -620);
        tone(2400 - i * 420, 0.07, 'triangle', 0.02, at + 0.03, -900);
      });
      tone(49, 2.6, 'sine', 0.09, 0.5, -10);
    } catch { /* audio is decoration */ }
  },
  // a face surfacing in a puddle: one drop falls UP out of the
  // water (pitch climbs), then the surface holds its breath —
  // a low sine that swells and stops short, like something
  // deciding whether to rise the rest of the way
  puddleFace: () => {
    try {
      const a = ac(), t = a.currentTime;
      tone(420, 0.5, 'sine', 0.07, 0, 900);       // the drop, reversed
      tone(1320, 0.3, 'triangle', 0.03, 0.42, 500);
      tone(58, 2.4, 'sine', 0.10, 0.55, 14);      // held breath below
      const len = Math.floor(a.sampleRate * 1.8);
      const buf = a.createBuffer(1, len, a.sampleRate), ch = buf.getChannelData(0);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const u = i / len;
        lp += ((Math.random() * 2 - 1) - lp) * 0.02;
        ch[i] = lp * Math.sin(u * Math.PI) * 0.8;  // water settling
      }
      const src = a.createBufferSource(); src.buffer = buf;
      const filt = a.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = 480;
      const g = a.createGain(); g.gain.value = 0.14;
      src.connect(filt).connect(g).connect(out()); src.start(t + 0.3);
    } catch { /* audio is decoration */ }
  },
  // funeral paper fluttering against the rain: dry papery ticks,
  // panned to the slip, each one a little closer than the last
  paperFlutter: (pan = 0, close = 0.5) => {
    try {
      const a = ac(), t = a.currentTime;
      const dest = a.createStereoPanner ? a.createStereoPanner() : null;
      if (dest) { dest.pan.value = Math.max(-1, Math.min(1, pan)); dest.connect(out()); }
      const sink = dest || out();
      for (let k = 0; k < 3; k++) {
        const len = Math.floor(a.sampleRate * 0.07);
        const buf = a.createBuffer(1, len, a.sampleRate), ch = buf.getChannelData(0);
        for (let i = 0; i < len; i++)
          ch[i] = (Math.random() * 2 - 1) * Math.sin((i / len) * Math.PI);
        const src = a.createBufferSource(); src.buffer = buf;
        const bp = a.createBiquadFilter(); bp.type = 'bandpass';
        bp.frequency.value = 2600 + k * 700; bp.Q.value = 1.4;
        const g = a.createGain(); g.gain.value = 0.03 + close * 0.07;
        src.connect(bp).connect(g).connect(sink);
        src.start(t + k * 0.11);
      }
      tone(196, 0.5, 'sine', 0.025 + close * 0.03, 0.05, -60);
    } catch { /* audio is decoration */ }
  },
  // stone straining over a face: slow creaks and grit ticks inside
  // the wall, panned to her side, under a muffled held breath
  wallFace: (pan = 0) => {
    try {
      const a = ac(), t = a.currentTime;
      const dest = a.createStereoPanner ? a.createStereoPanner() : null;
      if (dest) { dest.pan.value = Math.max(-1, Math.min(1, pan)); dest.connect(out()); }
      const sink = dest || out();
      const len = Math.floor(a.sampleRate * 3.2);
      const buf = a.createBuffer(1, len, a.sampleRate), ch = buf.getChannelData(0);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const u = i / len;
        lp += ((Math.random() * 2 - 1) - lp) * 0.03;
        // creaks: slow swells where the stone gives a little more
        ch[i] = lp * Math.sin(u * Math.PI) * (0.55 + 0.45 * Math.sin(u * 17 + Math.sin(u * 5) * 2));
      }
      const src = a.createBufferSource(); src.buffer = buf;
      const filt = a.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = 520;
      const g = a.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.22, t + 1.1);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 3.2);
      src.connect(filt).connect(g).connect(sink); src.start(t);
      // grit ticks as cracks run
      for (let k = 0; k < 7; k++) {
        const at = 0.3 + k * 0.42 + Math.random() * 0.18;
        const bl = Math.floor(a.sampleRate * 0.05);
        const bb = a.createBuffer(1, bl, a.sampleRate), bc = bb.getChannelData(0);
        for (let i = 0; i < bl; i++) bc[i] = (Math.random() * 2 - 1) * (1 - i / bl);
        const bs = a.createBufferSource(); bs.buffer = bb;
        const bp = a.createBiquadFilter(); bp.type = 'bandpass';
        bp.frequency.value = 900 + Math.random() * 1400; bp.Q.value = 2.2;
        const bg = a.createGain(); bg.gain.value = 0.05 + k * 0.012;
        bs.connect(bp).connect(bg).connect(sink); bs.start(t + at);
      }
      tone(44, 2.8, 'sine', 0.10, 0.4, -8); // held breath in the stone
    } catch { /* audio is decoration */ }
  },
  // the stone gives: one crack, then she is through it
  // palm over the paper: cloth drag, flame hiss strangled to a bean
  coverLantern: () => {
    try {
      const a = ac(), t = a.currentTime;
      const len = Math.floor(a.sampleRate * 0.55);
      const buf = a.createBuffer(1, len, a.sampleRate), ch = buf.getChannelData(0);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const u = i / len;
        lp += ((Math.random() * 2 - 1) - lp) * 0.08;
        ch[i] = lp * Math.sin(u * Math.PI) * (1 - u * 0.6);
      }
      const src = a.createBufferSource(); src.buffer = buf;
      const filt = a.createBiquadFilter(); filt.type = 'lowpass';
      filt.frequency.setValueAtTime(1600, t);
      filt.frequency.exponentialRampToValueAtTime(320, t + 0.5);
      const g = a.createGain(); g.gain.value = 0.20;
      src.connect(filt).connect(g).connect(out()); src.start(t);
      tone(58, 0.5, 'sine', 0.05, 0.1, -14); // your own held breath
    } catch { /* audio is decoration */ }
  },
  uncoverLantern: () => {
    try {
      const a = ac(), t = a.currentTime;
      const len = Math.floor(a.sampleRate * 0.4);
      const buf = a.createBuffer(1, len, a.sampleRate), ch = buf.getChannelData(0);
      for (let i = 0; i < len; i++)
        ch[i] = (Math.random() * 2 - 1) * Math.sin(Math.PI * i / len);
      const src = a.createBufferSource(); src.buffer = buf;
      const filt = a.createBiquadFilter(); filt.type = 'bandpass';
      filt.frequency.setValueAtTime(500, t);
      filt.frequency.exponentialRampToValueAtTime(2400, t + 0.35);
      const g = a.createGain(); g.gain.value = 0.12;
      src.connect(filt).connect(g).connect(out()); src.start(t);
    } catch { /* audio is decoration */ }
  },
  wallFaceOpen: () => {
    try {
      const a = ac(), t = a.currentTime;
      const len = Math.floor(a.sampleRate * 0.4);
      const buf = a.createBuffer(1, len, a.sampleRate), ch = buf.getChannelData(0);
      for (let i = 0; i < len; i++)
        ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 1.6);
      const src = a.createBufferSource(); src.buffer = buf;
      const filt = a.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = 2400;
      const g = a.createGain(); g.gain.value = 0.34;
      src.connect(filt).connect(g).connect(out()); src.start(t);
      tone(70, 0.7, 'sine', 0.16, 0, -34);
    } catch { /* audio is decoration */ }
  },
  // hair sliding over stone above you: dry rustle strands and a
  // slow creak as her weight shifts, panned to where she hangs
  ceilHair: (pan = 0) => {
    try {
      const a = ac(), t = a.currentTime;
      const dest = a.createStereoPanner ? a.createStereoPanner() : null;
      if (dest) { dest.pan.value = Math.max(-1, Math.min(1, pan)); dest.connect(out()); }
      const sink = dest || out();
      for (let k = 0; k < 9; k++) {
        const at = k * 0.16 + Math.random() * 0.08;
        const len = Math.floor(a.sampleRate * 0.22);
        const buf = a.createBuffer(1, len, a.sampleRate), ch = buf.getChannelData(0);
        for (let i = 0; i < len; i++)
          ch[i] = (Math.random() * 2 - 1) * Math.sin(Math.PI * i / len);
        const src = a.createBufferSource(); src.buffer = buf;
        const hp = a.createBiquadFilter(); hp.type = 'highpass';
        hp.frequency.value = 2600 + Math.random() * 1800;
        const g = a.createGain(); g.gain.value = 0.035 + k * 0.006;
        src.connect(hp).connect(g).connect(sink); src.start(t + at);
      }
      tone(66, 1.6, 'sine', 0.08, 0.2, -18); // weight shifting overhead
      tone(99, 1.2, 'triangle', 0.04, 0.55, -30);
    } catch { /* audio is decoration */ }
  },
  // nails and wet cloth dragging over stone, panned to her side:
  // a long scrape, three nail ticks, and the gown slapping wet
  crawlScrape: (pan = 0, close = 0.5) => {
    try {
      const a = ac(), t = a.currentTime;
      const dest = a.createStereoPanner ? a.createStereoPanner() : null;
      if (dest) { dest.pan.value = Math.max(-1, Math.min(1, pan)); dest.connect(out()); }
      const sink = dest || out();
      const len = Math.floor(a.sampleRate * 0.55);
      const buf = a.createBuffer(1, len, a.sampleRate), ch = buf.getChannelData(0);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const u = i / len;
        lp += ((Math.random() * 2 - 1) - lp) * 0.06;
        ch[i] = lp * Math.sin(u * Math.PI) * (0.7 + 0.3 * Math.sin(u * 23));
      }
      const src = a.createBufferSource(); src.buffer = buf;
      const bp = a.createBiquadFilter(); bp.type = 'bandpass';
      bp.frequency.setValueAtTime(700, t);
      bp.frequency.exponentialRampToValueAtTime(1900, t + 0.5);
      bp.Q.value = 1.1;
      const g = a.createGain(); g.gain.value = 0.05 + close * 0.16;
      src.connect(bp).connect(g).connect(sink); src.start(t);
      for (let k = 0; k < 3; k++) { // nail ticks at the end of the drag
        const at = 0.34 + k * 0.09;
        const bl = Math.floor(a.sampleRate * 0.04);
        const bb = a.createBuffer(1, bl, a.sampleRate), bc = bb.getChannelData(0);
        for (let i = 0; i < bl; i++) bc[i] = (Math.random() * 2 - 1) * (1 - i / bl);
        const bs = a.createBufferSource(); bs.buffer = bb;
        const hf = a.createBiquadFilter(); hf.type = 'highpass'; hf.frequency.value = 3200;
        const bg = a.createGain(); bg.gain.value = 0.02 + close * 0.05;
        bs.connect(hf).connect(bg).connect(sink); bs.start(t + at);
      }
      tone(52, 0.5, 'sine', 0.03 + close * 0.05, 0.05, -12); // body weight on stone
    } catch { /* audio is decoration */ }
  },
  // an empty embroidered shoe taking one wet step: a soft cloth slap,
  // a tiny sole squeak, and water squeezed out under nobody's weight
  shoeStep: (pan = 0, close = 0.5) => {
    try {
      const a = ac(), t = a.currentTime;
      const dest = a.createStereoPanner ? a.createStereoPanner() : null;
      if (dest) { dest.pan.value = Math.max(-1, Math.min(1, pan)); dest.connect(out()); }
      const sink = dest || out();
      const len = Math.floor(a.sampleRate * 0.30);
      const buf = a.createBuffer(1, len, a.sampleRate), ch = buf.getChannelData(0);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const u = i / len;
        lp += ((Math.random() * 2 - 1) - lp) * 0.10;
        ch[i] = lp * Math.pow(1 - u, 1.7) * (0.75 + 0.25 * Math.sin(u * 31));
      }
      const src = a.createBufferSource(); src.buffer = buf;
      const bp = a.createBiquadFilter(); bp.type = 'bandpass';
      bp.frequency.setValueAtTime(520, t);
      bp.frequency.exponentialRampToValueAtTime(1500, t + 0.16);
      bp.Q.value = 0.9;
      const g = a.createGain(); g.gain.value = 0.035 + close * 0.13;
      src.connect(bp).connect(g).connect(sink); src.start(t);
      // sole squeak, too small for the thing making it
      const osc = a.createOscillator(), og = a.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1180 + Math.random() * 180, t + 0.05);
      osc.frequency.exponentialRampToValueAtTime(760, t + 0.20);
      og.gain.setValueAtTime(0.0001, t + 0.05);
      og.gain.exponentialRampToValueAtTime(0.012 + close * 0.028, t + 0.09);
      og.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
      osc.connect(og).connect(sink); osc.start(t + 0.05); osc.stop(t + 0.24);
      tone(64, 0.34, 'sine', 0.018 + close * 0.045, 0.01, -16);
    } catch { /* audio is decoration */ }
  },
  // dry paper and bamboo turning where no hand is touching it:
  // short fibre tears, frame ticks, and a creak that rises as the
  // painted head comes around toward you
  paperCreak: (pan = 0, close = 0.5, turn = 0.5) => {
    try {
      const a = ac(), t = a.currentTime;
      const dest = a.createStereoPanner ? a.createStereoPanner() : null;
      if (dest) { dest.pan.value = Math.max(-1, Math.min(1, pan)); dest.connect(out()); }
      const sink = dest || out();
      for (let k = 0; k < 5; k++) {
        const at = t + k * (0.13 - turn * 0.035) + Math.random() * 0.035;
        const len = Math.floor(a.sampleRate * 0.11);
        const buf = a.createBuffer(1, len, a.sampleRate), ch = buf.getChannelData(0);
        for (let i = 0; i < len; i++)
          ch[i] = (Math.random() * 2 - 1) * Math.sin(Math.PI * i / len)
            * (0.65 + 0.35 * Math.sin(i * 0.31));
        const src = a.createBufferSource(); src.buffer = buf;
        const hp = a.createBiquadFilter(); hp.type = 'highpass';
        hp.frequency.value = 1900 + turn * 1500 + k * 180;
        const g = a.createGain();
        g.gain.setValueAtTime(0.0001, at);
        g.gain.exponentialRampToValueAtTime(0.018 + close * 0.055, at + 0.025);
        g.gain.exponentialRampToValueAtTime(0.0001, at + 0.11);
        src.connect(hp).connect(g).connect(sink); src.start(at);
      }
      const o = a.createOscillator(), og = a.createGain();
      o.type = 'triangle';
      o.frequency.setValueAtTime(118 + turn * 46, t);
      o.frequency.exponentialRampToValueAtTime(196 + turn * 90, t + 0.48);
      og.gain.setValueAtTime(0.0001, t);
      og.gain.exponentialRampToValueAtTime(0.012 + close * 0.035, t + 0.16);
      og.gain.exponentialRampToValueAtTime(0.0001, t + 0.52);
      o.connect(og).connect(sink); o.start(t); o.stop(t + 0.55);
    } catch { /* audio is decoration */ }
  },
  // one stiff hop on bamboo feet: paper slap, frame knock, wet sole
  paperStep: (pan = 0, close = 0.5) => {
    try {
      const a = ac(), t = a.currentTime;
      const dest = a.createStereoPanner ? a.createStereoPanner() : null;
      if (dest) { dest.pan.value = Math.max(-1, Math.min(1, pan)); dest.connect(out()); }
      const sink = dest || out();
      const len = Math.floor(a.sampleRate * 0.34);
      const buf = a.createBuffer(1, len, a.sampleRate), ch = buf.getChannelData(0);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const u = i / len;
        lp += ((Math.random() * 2 - 1) - lp) * 0.16;
        ch[i] = lp * Math.pow(1 - u, 1.45) * (0.72 + 0.28 * Math.sin(u * 53));
      }
      const src = a.createBufferSource(); src.buffer = buf;
      const bp = a.createBiquadFilter(); bp.type = 'bandpass';
      bp.frequency.setValueAtTime(2400, t);
      bp.frequency.exponentialRampToValueAtTime(720, t + 0.24);
      bp.Q.value = 0.75;
      const g = a.createGain(); g.gain.value = 0.04 + close * 0.15;
      src.connect(bp).connect(g).connect(sink); src.start(t);
      for (const [at, f] of [[0.02, 210], [0.10, 164]]) {
        const o = a.createOscillator(), og = a.createGain();
        o.type = 'triangle'; o.frequency.setValueAtTime(f, t + at);
        o.frequency.exponentialRampToValueAtTime(f * 0.62, t + at + 0.12);
        og.gain.setValueAtTime(0.025 + close * 0.06, t + at);
        og.gain.exponentialRampToValueAtTime(0.0001, t + at + 0.14);
        o.connect(og).connect(sink); o.start(t + at); o.stop(t + at + 0.16);
      }
    } catch { /* audio is decoration */ }
  },
  // an invisible foot striking standing water: a wet slap, spray
  // hissing outward, then droplets falling back — panned to the
  // ripple, louder as the rings walk closer to where you stand
  splashStep: (pan = 0, close = 0.5) => {
    try {
      const a = ac(), t = a.currentTime;
      const dest = a.createStereoPanner ? a.createStereoPanner() : null;
      if (dest) { dest.pan.value = Math.max(-1, Math.min(1, pan)); dest.connect(out()); }
      const sink = dest || out();
      const len = Math.floor(a.sampleRate * 0.42);
      const buf = a.createBuffer(1, len, a.sampleRate), ch = buf.getChannelData(0);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const u = i / len;
        lp += ((Math.random() * 2 - 1) - lp) * 0.22;
        ch[i] = lp * Math.pow(1 - u, 1.6) * (0.8 + 0.2 * Math.sin(u * 47));
      }
      const src = a.createBufferSource(); src.buffer = buf;
      const bp = a.createBiquadFilter(); bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1900, t);
      bp.frequency.exponentialRampToValueAtTime(620, t + 0.30);
      bp.Q.value = 0.8;
      const g = a.createGain(); g.gain.value = 0.05 + close * 0.17;
      src.connect(bp).connect(g).connect(sink); src.start(t);
      // droplets raining back into the puddle, off the beat
      for (let dIdx = 0; dIdx < 3; dIdx++) {
        const o = a.createOscillator(), og = a.createGain();
        const at = t + 0.14 + dIdx * 0.09 + Math.random() * 0.04;
        o.type = 'sine';
        o.frequency.setValueAtTime(1500 + Math.random() * 700, at);
        o.frequency.exponentialRampToValueAtTime(700, at + 0.09);
        og.gain.setValueAtTime(0.0001, at);
        og.gain.exponentialRampToValueAtTime(0.008 + close * 0.02, at + 0.02);
        og.gain.exponentialRampToValueAtTime(0.0001, at + 0.11);
        o.connect(og).connect(sink); o.start(at); o.stop(at + 0.13);
      }
      tone(58, 0.4, 'sine', 0.015 + close * 0.05, 0.01, -18);
    } catch { /* audio is decoration */ }
  },
};

// Danger 0..1 (monster proximity) drives the heartbeat rate and weight.
let danger = 0;
export function setDanger(d) { danger = Math.max(0, Math.min(1, d)); }

// --- horror ambience: heartbeat, rain noise, drips, low drone (all synthesized) ---
let ambienceOn = false;
// the hush: rain and drone die together; only your heartbeat is left,
// and it is much too loud. setHush(true/false) ramps both ways.
let rainGain = null, droneGains = [], hushed = false;
export function setHush(on) {
  hushed = !!on;
  try {
    if (!ctx) return;
    const t = ctx.currentTime;
    if (rainGain) {
      rainGain.gain.cancelScheduledValues(t);
      rainGain.gain.setValueAtTime(rainGain.gain.value, t);
      rainGain.gain.linearRampToValueAtTime(on ? 0.0008 : 0.045, t + (on ? 0.35 : 1.1));
    }
    for (const [g, base] of droneGains) {
      g.gain.cancelScheduledValues(t);
      g.gain.setValueAtTime(g.gain.value, t);
      g.gain.linearRampToValueAtTime(on ? 0.0015 : base, t + (on ? 0.4 : 1.2));
    }
  } catch { /* audio is decoration */ }
}
export function isHushed() { return hushed; }
export function startAmbience() {
  if (ambienceOn) return;
  try {
    const a = ac(); ambienceOn = true;
    // low drone
    const drone = a.createOscillator(), dg = a.createGain();
    drone.type = 'sine'; drone.frequency.value = 55;
    dg.gain.value = 0.035; drone.connect(dg).connect(out()); drone.start();
    const drone2 = a.createOscillator(), dg2 = a.createGain();
    drone2.type = 'triangle'; drone2.frequency.value = 58.3;
    dg2.gain.value = 0.018; drone2.connect(dg2).connect(out()); drone2.start();
    droneGains = [[dg, 0.035], [dg2, 0.018]];
    // rain: filtered white noise
    const len = a.sampleRate * 2, buf = a.createBuffer(1, len, a.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
    const rain = a.createBufferSource(); rain.buffer = buf; rain.loop = true;
    const filt = a.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = 900;
    const rg = a.createGain(); rg.gain.value = 0.045;
    rain.connect(filt).connect(rg).connect(out()); rain.start();
    rainGain = rg;
    if (hushed) setHush(true);
    // heartbeat: lub-dub every ~1.15s, slowly quickening then easing
    let beat = 0;
    const thump = (when, gain) => {
      const o = a.createOscillator(), g = a.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(64, when);
      o.frequency.exponentialRampToValueAtTime(38, when + 0.16);
      g.gain.setValueAtTime(gain, when);
      g.gain.exponentialRampToValueAtTime(0.0001, when + 0.2);
      o.connect(g).connect(out()); o.start(when); o.stop(when + 0.24);
    };
    const heartbeat = () => {
      if (!ambienceOn) return;
      const t = a.currentTime + 0.05;
      // Calm ~52bpm; with the Warden on top of you it races past 130bpm.
      // In the hush there is nothing else to hear, so it fills your head.
      const hushBoost = hushed ? 1.9 : 1;
      thump(t, (0.13 + danger * 0.17) * hushBoost);
      thump(t + 0.22 - danger * 0.07, (0.09 + danger * 0.12) * hushBoost);
      beat++;
      const period = (1150 - 260 * Math.abs(Math.sin(beat / 9))) * (1 - danger * 0.62);
      setTimeout(heartbeat, Math.max(360, period));
    };
    heartbeat();
    // random water drips in the dark
    const drip = () => {
      if (!ambienceOn) return;
      if (!hushed) tone(1400 + Math.random() * 900, 0.14, 'sine', 0.035, 0, -900);
      setTimeout(drip, 1800 + Math.random() * 5200);
    };
    setTimeout(drip, 1200);
  } catch { /* audio is decoration */ }
}
