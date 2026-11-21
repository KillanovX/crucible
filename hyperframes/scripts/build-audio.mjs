import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

const SR = 48000;
const DUR = 20.0;
const N = Math.floor(SR * DUR);
const L = new Float32Array(N);
const R = new Float32Array(N);

// Deterministic PRNG (mulberry32)
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(20261120);

function addSample(i, l, r = l) {
  if (i >= 0 && i < N) {
    L[i] += l;
    R[i] += r;
  }
}

// Smooth sine/triangle tone with attack/decay envelope and optional pitch glide
function addTone({ t0, dur, f0, f1 = f0, amp = 0.2, attack = 0.004, pan = 0, harmonics = [[1, 1]] }) {
  const start = Math.floor(t0 * SR);
  const len = Math.floor(dur * SR);
  const panL = Math.cos(((pan + 1) * Math.PI) / 4);
  const panR = Math.sin(((pan + 1) * Math.PI) / 4);
  let phase = 0;
  for (let k = 0; k < len; k++) {
    const t = k / SR;
    const u = t / dur;
    const freq = f0 * Math.pow(f1 / f0, Math.min(1, u * 1.4));
    phase += (2 * Math.PI * freq) / SR;
    const atk = t < attack ? t / attack : 1;
    const rel = Math.exp(-u * 4.8) * (1 - Math.pow(u, 6));
    let s = 0;
    for (const [mult, w] of harmonics) {
      s += Math.sin(phase * mult) * w;
    }
    const v = s * amp * atk * rel;
    addSample(start + k, v * panL, v * panR);
  }
}

// Filtered noise burst (tick / hi-hat / whoosh)
function addNoise({ t0, dur, amp = 0.08, attack = 0.002, lp = 0.25, hp = 0.05, pan = 0, shape = 'exp' }) {
  const start = Math.floor(t0 * SR);
  const len = Math.floor(dur * SR);
  const panL = Math.cos(((pan + 1) * Math.PI) / 4);
  const panR = Math.sin(((pan + 1) * Math.PI) / 4);
  let lpState = 0;
  let hpState = 0;
  let prev = 0;
  for (let k = 0; k < len; k++) {
    const t = k / SR;
    const u = t / dur;
    const n = rand() * 2 - 1;
    lpState = lpState + lp * (n - lpState);
    hpState = hp * (hpState + lpState - prev);
    prev = lpState;
    const atk = t < attack ? t / attack : 1;
    let env = 1;
    if (shape === 'exp') env = Math.exp(-u * 6.5) * (1 - u);
    else if (shape === 'bell') env = Math.sin(Math.PI * u) * Math.pow(Math.sin(Math.PI * u), 0.7);
    else if (shape === 'rise') env = Math.pow(u, 2.2) * (1 - Math.max(0, (u - 0.92) / 0.08));
    const v = hpState * amp * atk * env;
    addSample(start + k, v * panL, v * panR);
  }
}

// Warm tactile click
function addClick(t0, pitch = 1400, amp = 0.16, pan = 0) {
  addTone({ t0, dur: 0.045, f0: pitch, f1: pitch * 0.42, amp, attack: 0.001, pan, harmonics: [[1, 1], [2.4, 0.35]] });
  addNoise({ t0, dur: 0.018, amp: amp * 0.45, attack: 0.0008, lp: 0.65, hp: 0.55, pan });
}

// Deep sub impact
function addImpact(t0, amp = 0.38, dur = 0.65) {
  addTone({ t0, dur, f0: 118, f1: 36, amp, attack: 0.003, harmonics: [[1, 1], [2, 0.22]] });
  addNoise({ t0, dur: 0.18, amp: amp * 0.18, attack: 0.003, lp: 0.12, hp: 0.02 });
}

// 1) Minimalist 120 BPM precision pulse (0.0s .. 19.0s)
// Chord progression in D minor / Dorian neutral: D2 (73.42), A1 (55.00), F2 (87.31), G2 (98.00)
const bassNotes = [73.42, 73.42, 55.0, 55.0, 87.31, 87.31, 65.41, 73.42];
for (let beat = 0; beat < 38; beat++) {
  const t = beat * 0.5;
  if (t >= 19.0) break;
  // Soft kick pulse on every beat (stronger on downbeats)
  const isDown = beat % 4 === 0;
  const isHalf = beat % 2 === 0;
  if (isHalf) {
    addTone({
      t0: t,
      dur: 0.22,
      f0: isDown ? 92 : 76,
      f1: 38,
      amp: isDown ? 0.22 : 0.13,
      attack: 0.002,
      harmonics: [[1, 1], [2, 0.12]],
    });
  }
  // Subtle off-beat precision tick (clockwork feel)
  addNoise({
    t0: t + 0.25,
    dur: 0.025,
    amp: 0.032,
    attack: 0.001,
    lp: 0.85,
    hp: 0.82,
    pan: beat % 2 === 0 ? -0.22 : 0.22,
  });
  // Plucky synth bass on eighth-note syncopation
  const root = bassNotes[Math.floor(beat / 4) % bassNotes.length];
  if (beat % 2 === 0 && t < 16.5) {
    addTone({
      t0: t,
      dur: 0.36,
      f0: root,
      f1: root,
      amp: 0.11,
      attack: 0.008,
      harmonics: [[1, 1], [2, 0.32], [3, 0.08]],
    });
  }
}

// 2) Continuous airy harmonic bed (very subtle, monochrome studio texture)
{
  const freqs = [146.83, 220.0, 293.66, 329.63]; // D3, A3, D4, E4 (Dsus2 - modern & neutral)
  for (let i = 0; i < N; i++) {
    const t = i / SR;
    const fadeIn = Math.min(1, t / 0.6);
    const fadeOut = t > 18.8 ? Math.max(0, (20.0 - t) / 1.2) : 1;
    const swell = 0.55 + 0.45 * Math.sin((t / 20) * Math.PI);
    const endBoost = t >= 16.5 && t <= 19.4 ? 1.45 : 1.0;
    let l = 0;
    let r = 0;
    for (let fIdx = 0; fIdx < freqs.length; fIdx++) {
      const f = freqs[fIdx];
      const detune = (fIdx % 2 === 0 ? 1 : -1) * 0.35;
      l += Math.sin(2 * Math.PI * (f + detune) * t) * (fIdx === 0 ? 0.4 : 0.2);
      r += Math.sin(2 * Math.PI * (f - detune) * t) * (fIdx === 0 ? 0.4 : 0.2);
    }
    const g = 0.055 * fadeIn * fadeOut * swell * endBoost;
    addSample(i, l * g, r * g);
  }
}

// 3) Scene-synced SFX choreography
// Scene 1: 0.0s Hero hook impact
addImpact(0.0, 0.36, 0.7);
addNoise({ t0: 0.02, dur: 0.35, amp: 0.06, attack: 0.01, lp: 0.35, hp: 0.15, shape: 'bell' });

// Transition 1->2 at 3.0s
addNoise({ t0: 2.65, dur: 0.45, amp: 0.085, attack: 0.02, lp: 0.28, hp: 0.08, shape: 'rise' });
addImpact(3.0, 0.30, 0.45);

// Scene 2: Cursor clicks "Rodar benchmark" at 3.55s -> 3 parallel instances launch
addClick(3.55, 1650, 0.22, 0.0);
addTone({ t0: 3.56, dur: 0.14, f0: 587.33, f1: 880.0, amp: 0.11, attack: 0.003, harmonics: [[1, 1], [2, 0.2]] });

// 3 staggered model cards launch at 4.05s, 4.35s, 4.65s
addClick(4.05, 1100, 0.15, -0.35);
addTone({ t0: 4.05, dur: 0.22, f0: 440, f1: 440, amp: 0.09, attack: 0.004, pan: -0.35, harmonics: [[1, 1], [2, 0.18]] });

addClick(4.35, 1280, 0.15, 0.0);
addTone({ t0: 4.35, dur: 0.22, f0: 523.25, f1: 523.25, amp: 0.09, attack: 0.004, pan: 0.0, harmonics: [[1, 1], [2, 0.18]] });

addClick(4.65, 1480, 0.15, 0.35);
addTone({ t0: 4.65, dur: 0.24, f0: 659.25, f1: 659.25, amp: 0.09, attack: 0.004, pan: 0.35, harmonics: [[1, 1], [2, 0.18]] });

// Transition 2->3 at 7.5s
addNoise({ t0: 7.15, dur: 0.45, amp: 0.085, attack: 0.02, lp: 0.30, hp: 0.10, shape: 'rise' });
addImpact(7.5, 0.30, 0.45);

// Scene 3: "Avaliação às cegas" toggle flip at 9.30s -> shuffle A / B / C
addClick(9.30, 1900, 0.24, 0.15);
addClick(9.34, 1200, 0.14, 0.15);
addNoise({ t0: 9.32, dur: 0.38, amp: 0.08, attack: 0.01, lp: 0.42, hp: 0.18, shape: 'bell' });
addTone({ t0: 9.52, dur: 0.16, f0: 587.33, f1: 587.33, amp: 0.09, pan: -0.3 });
addTone({ t0: 9.70, dur: 0.16, f0: 659.25, f1: 659.25, amp: 0.09, pan: 0.0 });
addTone({ t0: 9.88, dur: 0.20, f0: 880.0, f1: 880.0, amp: 0.10, pan: 0.3 });

// Transition 3->4 at 12.5s
addNoise({ t0: 12.15, dur: 0.45, amp: 0.085, attack: 0.02, lp: 0.32, hp: 0.10, shape: 'rise' });
addImpact(12.5, 0.30, 0.45);

// Scene 4: Fast monospace counter ticks (12.85s .. 14.25s) + 12/12 verified chime at 14.65s
for (let j = 0; j < 10; j++) {
  const tt = 12.85 + j * 0.13;
  addClick(tt, 1400 + j * 70, 0.065, (j % 2 === 0 ? -0.2 : 0.2));
}
// Clean verification chord (D5 + A5)
addTone({ t0: 14.65, dur: 0.75, f0: 587.33, f1: 587.33, amp: 0.13, attack: 0.006, pan: -0.15, harmonics: [[1, 1], [2, 0.2]] });
addTone({ t0: 14.72, dur: 0.85, f0: 880.0, f1: 880.0, amp: 0.12, attack: 0.006, pan: 0.15, harmonics: [[1, 1], [2, 0.15]] });

// Transition 4->5 (3D Monolith Hero Reveal) at 16.5s
addNoise({ t0: 16.05, dur: 0.55, amp: 0.10, attack: 0.02, lp: 0.36, hp: 0.09, shape: 'rise' });
addImpact(16.5, 0.44, 1.1);
// Hero architectural chord (D3 + A3 + D4 + F#4 subtle open fifth/major glint)
addTone({ t0: 16.52, dur: 2.8, f0: 146.83, f1: 146.83, amp: 0.14, attack: 0.04, pan: 0, harmonics: [[1, 1], [2, 0.25]] });
addTone({ t0: 16.56, dur: 2.7, f0: 220.0, f1: 220.0, amp: 0.11, attack: 0.05, pan: -0.25, harmonics: [[1, 1], [2, 0.15]] });
addTone({ t0: 16.60, dur: 2.6, f0: 293.66, f1: 293.66, amp: 0.09, attack: 0.06, pan: 0.25, harmonics: [[1, 1]] });
addTone({ t0: 16.68, dur: 2.4, f0: 440.0, f1: 440.0, amp: 0.065, attack: 0.08, pan: 0.1, harmonics: [[1, 1]] });
// Subtle click when CTA `node server.js` lands at 17.85s
addClick(17.85, 1600, 0.14, 0);

// Soft limiter + fade-out tail (19.3s .. 20.0s)
const pcm = Buffer.alloc(N * 4);
for (let i = 0; i < N; i++) {
  const t = i / SR;
  const tail = t > 19.3 ? Math.max(0, (20.0 - t) / 0.7) : 1;
  const sl = Math.tanh(L[i] * 1.15) * tail;
  const sr = Math.tanh(R[i] * 1.15) * tail;
  pcm.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(sl * 32767))), i * 4);
  pcm.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(sr * 32767))), i * 4 + 2);
}

// Write raw WAV
const rawWav = 'C:/Users/Flavio/Downloads/modelmark-video/assets/audio/raw-mix.wav';
const finalWav = 'C:/Users/Flavio/Downloads/modelmark-video/assets/audio/soundtrack.wav';
const hdr = Buffer.alloc(44);
hdr.write('RIFF', 0);
hdr.writeUInt32LE(36 + pcm.length, 4);
hdr.write('WAVE', 8);
hdr.write('fmt ', 12);
hdr.writeUInt32LE(16, 16);
hdr.writeUInt16LE(1, 20);
hdr.writeUInt16LE(2, 22);
hdr.writeUInt32LE(SR, 24);
hdr.writeUInt32LE(SR * 4, 28);
hdr.writeUInt16LE(4, 32);
hdr.writeUInt16LE(16, 34);
hdr.write('data', 36);
hdr.writeUInt32LE(pcm.length, 40);
fs.writeFileSync(rawWav, Buffer.concat([hdr, pcm]));

// Master with FFmpeg (clean high-pass at 28Hz + loudness normalization -14 LUFS)
execFileSync('ffmpeg', [
  '-y', '-i', rawWav,
  '-af', 'highpass=f=28,loudnorm=I=-14:TP=-1.5:LRA=9,afade=t=out:st=19.3:d=0.7',
  '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le',
  finalWav,
], { stdio: 'pipe' });
fs.unlinkSync(rawWav);

console.log('AUDIO_BUILT_OK:', finalWav, fs.statSync(finalWav).size, 'bytes');
