// Trilha do filme de 15 s, sintetizada só com senoides e ruído, a 120 BPM.
// Os tempos vêm de assets/marks.js. Uso: node scripts/build-audio.mjs (precisa do ffmpeg no PATH).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
await import(pathToFileURL(path.join(ROOT, 'assets/marks.js')).href);
const M = globalThis.MARKS;

const SR = 48000, DUR = M.duration, N = Math.floor(SR * DUR);
const L = new Float32Array(N), R = new Float32Array(N);

function prng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const rand = prng(20261122);
const add = (i, l, r = l) => { if (i >= 0 && i < N) { L[i] += l; R[i] += r; } };
const pan = (p) => [Math.cos(((p + 1) * Math.PI) / 4), Math.sin(((p + 1) * Math.PI) / 4)];

function tone({ t0, dur, f0, f1 = f0, amp = 0.2, attack = 0.004, p = 0, harm = [[1, 1]], decay = 4.8 }) {
  const s0 = Math.floor(t0 * SR), len = Math.floor(dur * SR), [pl, pr] = pan(p);
  let ph = 0;
  for (let k = 0; k < len; k++) {
    const t = k / SR, u = t / dur;
    ph += (2 * Math.PI * f0 * Math.pow(f1 / f0, Math.min(1, u * 1.4))) / SR;
    const env = (t < attack ? t / attack : 1) * Math.exp(-u * decay) * (1 - Math.pow(u, 6));
    let s = 0;
    for (const [m, w] of harm) s += Math.sin(ph * m) * w;
    add(s0 + k, s * amp * env * pl, s * amp * env * pr);
  }
}
function noise({ t0, dur, amp = 0.05, attack = 0.002, lp = 0.25, hp = 0.05, p = 0, bell = false }) {
  const s0 = Math.floor(t0 * SR), len = Math.floor(dur * SR), [pl, pr] = pan(p);
  let lps = 0, hps = 0, prev = 0;
  for (let k = 0; k < len; k++) {
    const t = k / SR, u = t / dur;
    lps += lp * (rand() * 2 - 1 - lps);
    hps = hp * (hps + lps - prev);
    prev = lps;
    const env = bell ? Math.pow(Math.sin(Math.PI * u), 1.7) : Math.exp(-u * 6.5) * (1 - u);
    const v = hps * amp * (t < attack ? t / attack : 1) * env;
    add(s0 + k, v * pl, v * pr);
  }
}
const click = (t0, f = 1500, amp = 0.09, p = 0) => {
  tone({ t0, dur: 0.04, f0: f, f1: f * 0.45, amp, attack: 0.001, p, harm: [[1, 1], [2.4, 0.3]] });
  noise({ t0, dur: 0.016, amp: amp * 0.4, attack: 0.0008, lp: 0.65, hp: 0.55, p });
};
const tick = (t0, f, amp = 0.05, p = 0) => tone({ t0, dur: 0.5, f0: f, amp, attack: 0.002, p, harm: [[1, 1], [2.76, 0.22], [5.4, 0.06]], decay: 7 });
const thud = (t0, amp = 0.26, dur = 0.6) => {
  tone({ t0, dur, f0: 96, f1: 38, amp, attack: 0.004, harm: [[1, 1], [2, 0.14]] });
  noise({ t0, dur: 0.12, amp: amp * 0.1, attack: 0.003, lp: 0.1, hp: 0.02 });
};
const air = (t0, dur, amp = 0.035) => noise({ t0, dur, amp, attack: 0.02, lp: 0.16, hp: 0.05, bell: true });

// As três notas: uma por instância. No logo, viram acorde.
const NOTES = [293.66, 440.0, 554.37];

// Cama harmônica discreta, que abre depois do clique
for (let i = 0; i < N; i++) {
  const t = i / SR;
  const g = 0.034 * Math.min(1, Math.max(0, (t - 1.2) / 1.4)) * (t > M.ink ? Math.max(0, 1 - (t - M.ink) / 1.2) : 1);
  if (g <= 0) continue;
  let l = 0, r = 0;
  [146.83, 220.0, 329.63].forEach((f, k) => { const d = (k % 2 ? -1 : 1) * 0.3, w = k ? 0.26 : 0.46; l += Math.sin(2 * Math.PI * (f + d) * t) * w; r += Math.sin(2 * Math.PI * (f - d) * t) * w; });
  add(i, l * g, r * g);
}

// Pulso suave, que para antes da assinatura
for (let beat = 4; beat < 24; beat++) {
  const t = beat * 0.5;
  const calm = t >= M.namesOut && t < M.collapse ? 0.62 : 1;
  if (beat % 2 === 0) tone({ t0: t, dur: 0.24, f0: beat % 4 === 0 ? 74 : 62, f1: 36, amp: 0.12 * calm, attack: 0.003, harm: [[1, 1], [2, 0.08]] });
  noise({ t0: t + 0.25, dur: 0.02, amp: 0.016 * calm, attack: 0.001, lp: 0.85, hp: 0.82, p: beat % 2 ? 0.2 : -0.2 });
}

// Abertura: o cursor e a digitação
tick(M.caret, 1760, 0.022);
air(M.fieldDraw - 0.1, 0.55, 0.02);
const prompt = 41;
for (let k = 0; k < prompt; k += 3) click(M.typeStart + ((M.typeEnd - M.typeStart) * k) / prompt, 1250 + (k % 5) * 70, 0.022, ((k % 4) - 1.5) * 0.06);

// O clique divide o campo: impacto e as três notas
click(M.click - 0.02, 1700, 0.13);
thud(M.split, 0.3, 0.7);
NOTES.forEach((f, i) => tick(M.split + 0.06 + i * 0.09, f * 2, 0.06, -0.4 + i * 0.4));
air(M.split, 0.9, 0.04);

// Cada instância conclui com a própria nota
M.done.forEach((t, i) => tick(t, NOTES[i] * 2, 0.055, -0.4 + i * 0.4));

// Às cegas: nomes saem, troca de lugar, letras entram
[0, 1, 2].forEach((i) => click(M.namesOut + i * 0.09, 1100 - i * 90, 0.05, -0.3 + i * 0.3));
air(M.shuffle, 0.95, 0.055);
thud(M.shuffle + 0.85, 0.14, 0.4);
[0, 1, 2].forEach((i) => tick(M.lettersIn + i * 0.125, NOTES[i] * 2, 0.05, -0.4 + i * 0.4));
for (let k = 0; k < 8; k++) click(M.valuesIn + k * 0.11, 2100 + k * 40, 0.012 * (1 - k / 10), k % 2 ? 0.25 : -0.25);

// A medida: cards achatam nas linhas
air(M.collapse, 1.1, 0.05);
[0, 1, 2].forEach((i) => { click(M.collapse + 1.0 + i * 0.07, 1500, 0.07, -0.3 + i * 0.3); tick(M.collapse + 1.0 + i * 0.07, 1174.66, 0.03, -0.3 + i * 0.3); });

// Assinatura: tinta, giro, encaixe e acorde resolvido
[0, 1, 2].forEach((i) => noise({ t0: M.ink + i * 0.07, dur: 0.42, amp: 0.035, attack: 0.03, lp: 0.3, hp: 0.14, p: -0.3 + i * 0.3, bell: true }));
air(M.fold, M.foldEnd - M.fold, 0.075);
thud(M.foldEnd - 0.02, 0.36, 1.0);
click(M.foldEnd - 0.02, 1320, 0.1);
[[146.83, 0.12, 0], ...NOTES.map((f, i) => [f, 0.085 - i * 0.012, -0.3 + i * 0.3]), [880, 0.028, 0.1]].forEach(([f, a, p], i) =>
  tone({ t0: M.foldEnd + i * 0.035, dur: DUR - M.foldEnd, f0: f, amp: a, attack: 0.05 + i * 0.015, p, harm: [[1, 1], [2, 0.14]], decay: 1.7 }));

// Limitador suave e cauda
const pcm = Buffer.alloc(N * 4);
for (let i = 0; i < N; i++) {
  const t = i / SR, tail = t > DUR - 0.4 ? Math.max(0, (DUR - t) / 0.4) : 1;
  pcm.writeInt16LE(Math.round(Math.tanh(L[i] * 1.1) * tail * 32767), i * 4);
  pcm.writeInt16LE(Math.round(Math.tanh(R[i] * 1.1) * tail * 32767), i * 4 + 2);
}
const header = Buffer.alloc(44);
header.write('RIFF', 0); header.writeUInt32LE(36 + pcm.length, 4); header.write('WAVEfmt ', 8);
header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(2, 22);
header.writeUInt32LE(SR, 24); header.writeUInt32LE(SR * 4, 28); header.writeUInt16LE(4, 32); header.writeUInt16LE(16, 34);
header.write('data', 36); header.writeUInt32LE(pcm.length, 40);

const raw = path.join(ROOT, 'assets/audio/_raw.wav'), out = path.join(ROOT, 'assets/audio/trilha.wav');
fs.writeFileSync(raw, Buffer.concat([header, pcm]));
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', raw, '-af', 'loudnorm=I=-16:TP=-1.5:LRA=9', '-ar', '48000', '-ac', '2', out]);
fs.unlinkSync(raw);
console.log('ok', out);
