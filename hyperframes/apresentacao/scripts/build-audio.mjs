// Trilha da apresentação 9:16 (30 s): pulso a 120 BPM, cama harmônica e efeitos sincronizados com as cenas.
// Gera assets/audio/apresentacao.wav. Uso: node scripts/build-audio-apresentacao.mjs (precisa do ffmpeg no PATH).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SR = 48000;
const DUR = 30.0;
const N = Math.floor(SR * DUR);
const L = new Float32Array(N);
const R = new Float32Array(N);

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(20261121);
const add = (i, l, r = l) => { if (i >= 0 && i < N) { L[i] += l; R[i] += r; } };
const panLR = (pan) => [Math.cos(((pan + 1) * Math.PI) / 4), Math.sin(((pan + 1) * Math.PI) / 4)];

function tone({ t0, dur, f0, f1 = f0, amp = 0.2, attack = 0.004, pan = 0, harm = [[1, 1]], decay = 4.8 }) {
  const s0 = Math.floor(t0 * SR), len = Math.floor(dur * SR);
  const [pl, pr] = panLR(pan);
  let ph = 0;
  for (let k = 0; k < len; k++) {
    const t = k / SR, u = t / dur;
    ph += (2 * Math.PI * f0 * Math.pow(f1 / f0, Math.min(1, u * 1.4))) / SR;
    const env = (t < attack ? t / attack : 1) * Math.exp(-u * decay) * (1 - Math.pow(u, 6));
    let s = 0;
    for (const [m, w] of harm) s += Math.sin(ph * m) * w;
    const v = s * amp * env;
    add(s0 + k, v * pl, v * pr);
  }
}

function noise({ t0, dur, amp = 0.08, attack = 0.002, lp = 0.25, hp = 0.05, pan = 0, shape = 'exp' }) {
  const s0 = Math.floor(t0 * SR), len = Math.floor(dur * SR);
  const [pl, pr] = panLR(pan);
  let lps = 0, hps = 0, prev = 0;
  for (let k = 0; k < len; k++) {
    const t = k / SR, u = t / dur;
    lps += lp * (rand() * 2 - 1 - lps);
    hps = hp * (hps + lps - prev);
    prev = lps;
    let env = 1;
    if (shape === 'exp') env = Math.exp(-u * 6.5) * (1 - u);
    else if (shape === 'bell') env = Math.pow(Math.sin(Math.PI * u), 1.7);
    else if (shape === 'rise') env = Math.pow(u, 2.2) * (1 - Math.max(0, (u - 0.92) / 0.08));
    const v = hps * amp * (t < attack ? t / attack : 1) * env;
    add(s0 + k, v * pl, v * pr);
  }
}

const click = (t0, pitch = 1400, amp = 0.16, pan = 0) => {
  tone({ t0, dur: 0.045, f0: pitch, f1: pitch * 0.42, amp, attack: 0.001, pan, harm: [[1, 1], [2.4, 0.35]] });
  noise({ t0, dur: 0.018, amp: amp * 0.45, attack: 0.0008, lp: 0.65, hp: 0.55, pan });
};
const impact = (t0, amp = 0.36, dur = 0.65) => {
  tone({ t0, dur, f0: 118, f1: 36, amp, attack: 0.003, harm: [[1, 1], [2, 0.22]] });
  noise({ t0, dur: 0.18, amp: amp * 0.18, attack: 0.003, lp: 0.12, hp: 0.02 });
};
const whoosh = (tHit, amp = 0.09, len = 0.45) => noise({ t0: tHit - len + 0.05, dur: len, amp, attack: 0.02, lp: 0.3, hp: 0.09, shape: 'rise' });

// 1) Pulso a 120 BPM (para no fim para o acorde final respirar)
const bass = [73.42, 73.42, 55.0, 55.0, 87.31, 87.31, 65.41, 73.42];
for (let beat = 0; beat < 60; beat++) {
  const t = beat * 0.5;
  if (t >= 25.8) break;
  const down = beat % 4 === 0;
  const intro = t < 4 ? 0.6 : 1; // abertura mais contida
  if (beat % 2 === 0) tone({ t0: t, dur: 0.22, f0: down ? 92 : 76, f1: 38, amp: (down ? 0.22 : 0.13) * intro, attack: 0.002, harm: [[1, 1], [2, 0.12]] });
  noise({ t0: t + 0.25, dur: 0.025, amp: 0.03 * intro, attack: 0.001, lp: 0.85, hp: 0.82, pan: beat % 2 ? 0.22 : -0.22 });
  if (t >= 9.5 && t < 21 && beat % 2 === 1) noise({ t0: t, dur: 0.05, amp: 0.022, attack: 0.001, lp: 0.9, hp: 0.86, pan: 0 }); // energia extra na execução
  const root = bass[Math.floor(beat / 4) % bass.length];
  if (beat % 2 === 0 && t >= 4) tone({ t0: t, dur: 0.36, f0: root, amp: 0.11, attack: 0.008, harm: [[1, 1], [2, 0.32], [3, 0.08]] });
}

// 2) Cama harmônica (Dsus2)
{
  const fr = [146.83, 220.0, 293.66, 329.63];
  for (let i = 0; i < N; i++) {
    const t = i / SR;
    const g = 0.05 * Math.min(1, t / 0.8) * (t > 28.6 ? Math.max(0, (30 - t) / 1.4) : 1) * (0.6 + 0.4 * Math.sin((t / 30) * Math.PI)) * (t >= 26 ? 1.5 : 1);
    let l = 0, r = 0;
    fr.forEach((f, k) => { const d = (k % 2 ? -1 : 1) * 0.35, w = k ? 0.2 : 0.4; l += Math.sin(2 * Math.PI * (f + d) * t) * w; r += Math.sin(2 * Math.PI * (f - d) * t) * w; });
    add(i, l * g, r * g);
  }
}

// 3) Efeitos por cena
// Abertura
impact(0.0, 0.34, 0.8);
noise({ t0: 0.02, dur: 0.4, amp: 0.06, attack: 0.01, lp: 0.35, hp: 0.15, shape: 'bell' });
[0.9, 0.99, 1.08, 1.17, 1.26, 1.35].forEach((t, i) => click(t, 900 + i * 80, 0.05, (i - 2.5) * 0.12));
// Mergulho e placas (3,45 s)
whoosh(4.0, 0.11, 0.8);
impact(4.0, 0.3, 0.5);

// App (4 a 26 s): uma marca discreta em cada etapa e efeitos nos cliques que dá para localizar na gravação
[6.6, 8.8, 11.8, 16.2, 18.6, 21.4, 23.7].forEach((t, i) => {
  noise({ t0: t - 0.3, dur: 0.35, amp: 0.05, attack: 0.02, lp: 0.3, hp: 0.1, shape: 'rise' });
  tone({ t0: t, dur: 0.22, f0: [523.25, 587.33, 659.25, 698.46, 783.99, 880, 987.77][i], amp: 0.06, attack: 0.004, pan: i % 2 ? 0.2 : -0.2, harm: [[1, 1], [2, 0.15]] });
});
click(4.44, 1500, 0.14, -0.1);   // abre a biblioteca
click(5.76, 1700, 0.14, 0.1);    // escolhe o prompt
[6.89, 7.29, 7.71].forEach((t, i) => click(t, 1300 + i * 120, 0.12, -0.2 + i * 0.2));          // Adicionar instância
[8.97, 9.3, 9.62, 9.97, 10.27, 10.57].forEach((t, i) => click(t, 1500 + (i % 2) * 300, 0.1, i % 2 ? 0.15 : -0.15)); // modelos
click(11.15, 1650, 0.2, 0.1);    // Rodar benchmark
[440, 523.25, 587.33, 659.25].forEach((f, i) => tone({ t0: 12.15 + i * 0.1, dur: 0.24, f0: f, amp: 0.07, attack: 0.004, pan: -0.45 + i * 0.3, harm: [[1, 1], [2, 0.18]] }));
[14.51, 14.72, 14.94, 15.7].forEach((t, i) => tone({ t0: t, dur: 0.4, f0: [880, 987.77, 1174.66, 1318.51][i], amp: 0.055, attack: 0.004, pan: (i - 1.5) * 0.2, harm: [[1, 1]], decay: 6 })); // instâncias concluídas
tone({ t0: 16.25, dur: 0.8, f0: 587.33, amp: 0.1, attack: 0.006, pan: -0.15, harm: [[1, 1], [2, 0.2]] }); // resultados prontos
tone({ t0: 16.32, dur: 0.9, f0: 880, amp: 0.09, attack: 0.006, pan: 0.15, harm: [[1, 1], [2, 0.15]] });
click(19.8, 1900, 0.2, -0.2);    // liga a avaliação às cegas
noise({ t0: 23.75, dur: 0.5, amp: 0.05, attack: 0.02, lp: 0.35, hp: 0.12, shape: 'rise' }); // a lateral entra
tone({ t0: 24.75, dur: 0.9, f0: 659.25, f1: 783.99, amp: 0.08, attack: 0.01, harm: [[1, 1], [2, 0.12]] }); // medidores da cota
noise({ t0: 19.85, dur: 0.5, amp: 0.06, attack: 0.02, lp: 0.42, hp: 0.16, shape: 'bell' });

// Final: monólito, acorde, marca e comando
whoosh(26.0, 0.12, 0.7);
impact(26.0, 0.42, 1.2);
[[146.83, 0.14, 0], [220, 0.11, -0.25], [293.66, 0.09, 0.25], [369.99, 0.06, 0.1], [440, 0.05, -0.1]].forEach(([f, a, p], i) =>
  tone({ t0: 26.04 + i * 0.05, dur: 3.8, f0: f, amp: a, attack: 0.05 + i * 0.02, pan: p, harm: [[1, 1], [2, 0.18]], decay: 1.6 }));


// Limitador suave e cauda
const pcm = Buffer.alloc(N * 4);
for (let i = 0; i < N; i++) {
  const t = i / SR;
  const tail = t > 29.3 ? Math.max(0, (30 - t) / 0.7) : 1;
  pcm.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(Math.tanh(L[i] * 1.15) * tail * 32767))), i * 4);
  pcm.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(Math.tanh(R[i] * 1.15) * tail * 32767))), i * 4 + 2);
}
const hdr = Buffer.alloc(44);
hdr.write('RIFF', 0); hdr.writeUInt32LE(36 + pcm.length, 4); hdr.write('WAVE', 8); hdr.write('fmt ', 12);
hdr.writeUInt32LE(16, 16); hdr.writeUInt16LE(1, 20); hdr.writeUInt16LE(2, 22); hdr.writeUInt32LE(SR, 24);
hdr.writeUInt32LE(SR * 4, 28); hdr.writeUInt16LE(4, 32); hdr.writeUInt16LE(16, 34); hdr.write('data', 36); hdr.writeUInt32LE(pcm.length, 40);

const raw = path.join(ROOT, 'assets', 'audio', 'apresentacao-raw.wav');
const out = path.join(ROOT, 'assets', 'audio', 'apresentacao.wav');
fs.writeFileSync(raw, Buffer.concat([hdr, pcm]));
execFileSync('ffmpeg', ['-y', '-i', raw, '-af', 'highpass=f=28,loudnorm=I=-14:TP=-1.5:LRA=9,afade=t=out:st=29.3:d=0.7', '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le', out], { stdio: 'pipe' });
fs.unlinkSync(raw);
console.log('trilha gerada:', out, fs.statSync(out).size, 'bytes');
