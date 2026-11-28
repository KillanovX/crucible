// Trilha sintetizada a partir das mesmas marcações da animação (cues.json). Sem áudio externo.
// Uso, a partir de remotion/: node src/modelmark-15s/build-audio.mjs
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const cues = JSON.parse(fs.readFileSync(path.join(here, 'cues.json'), 'utf8'));
const SR = 48000;
const LEN = Math.round((cues.duration / cues.fps) * SR);
const L = new Float32Array(LEN);
const R = new Float32Array(LEN);
const sec = (frame) => frame / cues.fps;
let seed = 7;
const noise = () => ((seed = (seed * 16807) % 2147483647) / 1073741823.5) - 1;

const add = (at, dur, pan, fn) => {
  const start = Math.round(at * SR);
  const n = Math.round(dur * SR);
  for (let k = 0; k < n && start + k < LEN; k++) {
    const v = fn(k / SR, k / n);
    L[start + k] += v * (1 - pan) * 0.5 * 2;
    R[start + k] += v * (1 + pan) * 0.5 * 2;
  }
};
const click = (at, gain = 0.1, pan = 0) => add(at, 0.03, pan, (t) => noise() * Math.exp(-t * 260) * gain + Math.sin(2 * Math.PI * 2400 * t) * Math.exp(-t * 340) * gain * 0.5);
const thump = (at, gain = 0.5) => add(at, 0.6, 0, (t) => Math.sin(2 * Math.PI * (46 + 70 * Math.exp(-t * 34)) * t) * Math.exp(-t * 7.5) * gain);
const bell = (at, f, gain = 0.1, pan = 0, dur = 1.5) => add(at, dur, pan, (t, p) =>
  (Math.sin(2 * Math.PI * f * t) + 0.32 * Math.sin(2 * Math.PI * f * 2.01 * t) + 0.1 * Math.sin(2 * Math.PI * f * 3.9 * t) * Math.exp(-t * 9))
  * Math.min(1, t * 500) * Math.exp(-t * 3.4) * (1 - p) * gain);
const swish = (at, dur, gain = 0.035) => {
  let low = 0;
  add(at, dur, 0, (t, p) => { low += (noise() - low) * (0.03 + 0.2 * Math.sin(Math.PI * p)); return low * Math.sin(Math.PI * p) ** 2 * gain * 3; });
};

// Pulso de fundo a 120 BPM: entra depois do prompt, some antes da assinatura.
const beat = 0.5;
const notes = [110, 110, 130.81, 98];
for (let b = 0; b * beat < sec(cues.close); b++) {
  const at = b * beat;
  if (at < sec(cues.split)) continue;
  const f = notes[Math.floor(b / 4) % notes.length];
  add(at, 0.42, 0, (t) => (Math.sin(2 * Math.PI * f * t) + 0.3 * Math.sin(2 * Math.PI * f * 2 * t)) * Math.min(1, t * 90) * Math.exp(-t * 7) * 0.13);
  if (b % 2 === 1) add(at, 0.05, 0.2, (t) => noise() * Math.exp(-t * 150) * 0.035);
}

// Digitação
const chars = 36;
for (let c = 0; c < chars; c++) {
  const at = sec(cues.typeStart + ((cues.typeEnd - cues.typeStart) * c) / chars);
  click(at, 0.055 + (c % 3) * 0.012, ((c % 5) - 2) * 0.1);
}
click(sec(cues.enter), 0.2);

// Três notas, uma por instância
const tri = [440, 554.37, 659.25];
tri.forEach((f, i) => bell(sec(cues.split + i * 10), f, 0.09, (i - 1) * 0.55));
thump(sec(cues.split), 0.32);

swish(sec(cues.open), 0.8);
thump(sec(cues.open + 30), 0.5);
tri.forEach((f, i) => bell(sec(cues.open + 34 + i * 9), f / 2, 0.06, (i - 1) * 0.6, 1.1));

[0, 1, 2].forEach((i) => click(sec(cues.labels + i * 7 + 16), 0.13, (i - 1) * 0.5));
swish(sec(cues.swap), 0.95, 0.045);
thump(sec(cues.swap + 40), 0.42);

swish(sec(cues.rows), 0.7);
thump(sec(cues.rows + 34), 0.42);
for (let i = 0; i < 12; i++) click(sec(cues.table + 14 + i * 3.5), 0.05, ((i % 3) - 1) * 0.4);

swish(sec(cues.close), 0.8);
thump(sec(cues.close + 40), 0.62);
tri.forEach((f, i) => bell(sec(cues.close + 40 + i * 1.5), f, 0.085, (i - 1) * 0.4, 2.4));
bell(sec(cues.close + 40), 220, 0.09, 0, 2.4);

// Normaliza e fecha o fim sem clique.
let peak = 0;
for (let k = 0; k < LEN; k++) peak = Math.max(peak, Math.abs(L[k]), Math.abs(R[k]));
const g = 2.6 / peak; // a saturação suave (tanh) segura os picos e levanta o volume percebido
const pcm = Buffer.alloc(44 + LEN * 4);
pcm.write('RIFF', 0); pcm.writeUInt32LE(36 + LEN * 4, 4); pcm.write('WAVEfmt ', 8); pcm.writeUInt32LE(16, 16);
pcm.writeUInt16LE(1, 20); pcm.writeUInt16LE(2, 22); pcm.writeUInt32LE(SR, 24); pcm.writeUInt32LE(SR * 4, 28);
pcm.writeUInt16LE(4, 32); pcm.writeUInt16LE(16, 34); pcm.write('data', 36); pcm.writeUInt32LE(LEN * 4, 40);
for (let k = 0; k < LEN; k++) {
  const fade = Math.min(1, (LEN - k) / (SR * 0.12));
  pcm.writeInt16LE(Math.round(Math.tanh(L[k] * g) * 0.89 * fade * 32767), 44 + k * 4);
  pcm.writeInt16LE(Math.round(Math.tanh(R[k] * g) * 0.89 * fade * 32767), 46 + k * 4);
}
const out = path.join(here, '..', '..', 'public', 'modelmark-15s.wav');
fs.writeFileSync(out, pcm);
console.log('ok', out, (LEN / SR).toFixed(2) + 's');
