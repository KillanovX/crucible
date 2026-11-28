// Trilha original sintetizada (sem samples), 120 BPM, sincronizada com os cortes de film.js.
// Uso: node audio.mjs <saida.wav>
import fs from 'node:fs';

const SR = 48000, DUR = 15, N = SR * DUR;
const L = new Float32Array(N), R = new Float32Array(N), SL = new Float32Array(N), SR_ = new Float32Array(N);
let seed = 20261122;
const rnd = () => { seed = (seed + 0x6D2B79F5) | 0; let x = Math.imul(seed ^ (seed >>> 15), 1 | seed); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);
function put(i, v, pan = 0, send = 0) {
  if (i < 0 || i >= N) return;
  const a = ((pan + 1) * Math.PI) / 4, l = v * Math.cos(a) * 1.414, r = v * Math.sin(a) * 1.414;
  L[i] += l; R[i] += r; SL[i] += l * send; SR_[i] += r * send;
}

function kick(t, amp = 0.9) {
  const s = Math.floor(t * SR), n = Math.floor(0.3 * SR); let ph = 0;
  for (let k = 0; k < n; k++) { const u = k / SR, f = 46 + 170 * Math.exp(-u * 42); ph += (2 * Math.PI * f) / SR; put(s + k, Math.tanh(Math.sin(ph) * 2) * Math.exp(-u * 11) * amp); }
}
function noise(t, dur, { amp = 0.1, hp = 0.6, pan = 0, send = 0, attack = 0.001, decay = 8, rise = false } = {}) {
  const s = Math.floor(t * SR), n = Math.floor(dur * SR); let last = 0, lp = 0;
  for (let k = 0; k < n; k++) {
    const u = k / n, w = rnd() * 2 - 1; lp += (w - lp) * (rise ? 0.04 + u * 0.8 : 0.9); const h = lp - last * hp; last = lp;
    const env = rise ? Math.pow(u, 3) : Math.min(1, k / SR / attack) * Math.exp(-(k / SR) * decay);
    put(s + k, h * env * amp, pan * (rise ? Math.sin(u * 9) : 1), send);
  }
}
function tone(t, dur, m, { amp = 0.1, type = 'saw', cut = 0.2, pan = 0, send = 0.2, decay = 6, glide = 0 } = {}) {
  const s = Math.floor(t * SR), n = Math.floor(dur * SR); let lp = 0;
  for (const det of [-0.07, 0.07]) {
    let ph = rnd(); lp = 0;
    for (let k = 0; k < n; k++) {
      const u = k / SR, f = hz(m + det + glide * (k / n)); ph = (ph + f / SR) % 1;
      const raw = type === 'saw' ? ph * 2 - 1 : type === 'square' ? (ph < 0.5 ? 1 : -1) : Math.sin(ph * 2 * Math.PI);
      lp += (raw - lp) * Math.min(0.9, cut * (0.25 + Math.exp(-u * 9)));
      const env = Math.min(1, u / 0.003) * Math.exp(-u * decay) * Math.min(1, (n - k) / 240);
      put(s + k, lp * env * amp * 0.5, pan, send);
    }
  }
}
function sub(t, dur, m, amp = 0.34, glide = 0) {
  const s = Math.floor(t * SR), n = Math.floor(dur * SR); let ph = 0;
  for (let k = 0; k < n; k++) { const f = hz(m + glide * (k / n)); ph += (2 * Math.PI * f) / SR; const env = Math.min(1, k / 200) * Math.min(1, (n - k) / 500); put(s + k, Math.tanh(Math.sin(ph) * 1.7) * env * amp); }
}
const chord = (t, d, notes, o) => notes.forEach((m, i) => tone(t, d, m, { pan: (i - (notes.length - 1) / 2) * 0.32, ...o }));
function impact(t, amp = 1) {
  kick(t, 1.0 * amp); sub(t, 0.9, 33, 0.42 * amp, -12);
  noise(t, 0.9, { amp: 0.34 * amp, hp: 0.55, send: 0.8, decay: 6 });
}
const whoosh = (t, d, pan = 0) => noise(t - d, d, { amp: 0.28, hp: 0.82, rise: true, pan, send: 0.5 });

// Digitação do prompt, nos mesmos instantes de film.js.
const LEN = 34;
for (let i = 0; i < LEN; i++) { const c = 0.2 + (i / LEN) * 1.15; noise(c, 0.03, { amp: 0.18, hp: 0.92, pan: -0.3 + (i % 5) * 0.14, decay: 170, send: 0.1 }); tone(c, 0.05, 88 + (i % 4) * 3, { amp: 0.018, type: 'sine', decay: 60, send: 0.2 }); }
sub(0, 1.95, 33, 0.07, 0); whoosh(2, 0.75);

impact(2); chord(2, 1.4, [57, 64, 69, 72], { amp: 0.075, cut: 0.28, decay: 2.6, send: 0.6 });

// Progressão Am F C G, um acorde por compasso de 2s.
const ROOT = (t) => [33, 29, 36, 31][Math.floor((t - 2) / 2) % 4];
const ARP = [[69, 72, 76, 81], [65, 69, 72, 77], [67, 72, 76, 79], [67, 71, 74, 79]];
for (let b = 2; b < 7; b += 0.5) if (b > 2) kick(b, 0.78);
for (let s = 2; s < 7; s += 0.125) {
  const step = Math.round((s - 2) * 8), bar = Math.floor((s - 2) / 2) % 4;
  if (step % 4 !== 0) sub(s, 0.105, ROOT(s) + (step % 8 === 6 ? 12 : 0), 0.2);
  noise(s, step % 4 === 2 ? 0.1 : 0.035, { amp: step % 4 === 2 ? 0.095 : 0.04, hp: 0.94, pan: step % 2 ? 0.25 : -0.25, decay: step % 4 === 2 ? 34 : 90 });
  if (s >= 2.5) tone(s, 0.17, ARP[bar][[0, 2, 1, 3, 2, 1, 3, 2][step % 8]] + (s > 5 ? 12 : 0), { amp: 0.042 + (s - 2) * 0.004, cut: 0.2 + (s - 2) * 0.05, pan: Math.sin(step * 0.8) * 0.6, decay: 16, send: 0.42 });
}
for (const b of [3, 5, 6.5]) noise(b, 0.2, { amp: 0.17, hp: 0.75, decay: 22, send: 0.35 });
whoosh(3.5, 0.34, 0.6); noise(3.5, 0.3, { amp: 0.14, hp: 0.8, send: 0.5, decay: 12 });
[5.9, 6.4, 6.85].forEach((c, i) => tone(c, 0.3, 93 + i * 4, { amp: 0.055, type: 'sine', decay: 13, send: 0.7, pan: -0.6 + i * 0.6 }));
whoosh(7, 0.5);

// Corte às cegas: só bumbo seco, embaralhar e tensão.
impact(7, 0.72); chord(7, 1.45, [57, 60, 64], { amp: 0.06, type: 'square', cut: 0.1, decay: 2.4, send: 0.7 });
for (let i = 0; i < 10; i++) noise(7.1 + i * 0.035, 0.025, { amp: 0.1, hp: 0.9, decay: 140, pan: i % 2 ? 0.5 : -0.5 });
for (const [b, p] of [[7.5, -0.7], [8, 0.7]]) { kick(b, 0.62); noise(b, 0.34, { amp: 0.2, hp: 0.86, pan: p, send: 0.4, decay: 9 }); tone(b, 0.3, b === 7.5 ? 76 : 79, { amp: 0.06, cut: 0.4, decay: 9, send: 0.6, pan: p }); }
for (let i = 0; i < 8; i++) noise(8.25 + i * 0.03125, 0.025, { amp: 0.05 + i * 0.012, hp: 0.86, decay: 120 });
whoosh(8.5, 0.5);

// Números: um golpe por tempo.
const STABS = [[57, 64, 69, 72], [53, 60, 65, 69], [60, 64, 67, 72], [55, 62, 67, 71]];
STABS.forEach((notes, i) => {
  const b = 8.5 + i * 0.5; impact(b, 0.8);
  chord(b, 0.42, notes, { amp: 0.11, cut: 0.52, decay: 6.5, send: 0.45 });
  sub(b + 0.25, 0.2, [33, 29, 36, 31][i] + 12, 0.17);
  for (let s = 0; s < 4; s++) noise(b + s * 0.125, 0.03, { amp: 0.06, hp: 0.94, pan: s % 2 ? 0.3 : -0.3, decay: 90 });
  tone(b, 0.12, 96 + i * 2, { amp: 0.04, type: 'sine', decay: 26, send: 0.6 });
});

// Respiro e queda no logo.
whoosh(11, 0.5); tone(10.5, 0.5, 45, { amp: 0.12, cut: 0.12, decay: 0.2, glide: 24, send: 0.5 });
impact(11, 1.15);
chord(11, 1.1, [45, 57, 64, 69, 76], { amp: 0.11, cut: 0.42, decay: 2.6, send: 0.8 });
for (const b of [11.5]) { kick(b, 0.55); noise(b, 0.12, { amp: 0.1, hp: 0.9, decay: 30, send: 0.4 }); }
whoosh(12, 0.26, -0.5); noise(12, 0.32, { amp: 0.14, hp: 0.82, decay: 12, send: 0.5 });

// Assinatura: Fmaj9 resolvendo em Am add9, com letras em staccato.
for (let i = 0; i < 9; i++) tone(12.2 + i * 0.024, 0.09, 84 + [0, 3, 7, 12, 7, 3, 7, 12, 15][i], { amp: 0.018, type: 'sine', decay: 30, send: 0.8, pan: -0.5 + i * 0.12 });
kick(12.5, 0.74); sub(12.5, 2.2, 33, 0.2);
chord(12.5, 2.4, [57, 64, 67, 71, 72, 76], { amp: 0.058, type: 'saw', cut: 0.16, decay: 1.25, send: 0.95 });
[0, 0.25, 0.5, 0.75].forEach((d, i) => tone(12.5 + d, 0.6, [81, 84, 88, 93][i], { amp: 0.04, type: 'sine', decay: 5, send: 0.9, pan: -0.45 + i * 0.3 }));
for (let i = 0; i < 14; i++) noise(13.14 + (i / 14) * 0.48, 0.025, { amp: 0.09, hp: 0.92, decay: 170, pan: 0.15 });

// Reverb simples (pentes + all-pass) e eco em colcheia pontuada.
function reverb(x) {
  const out = new Float32Array(N);
  for (const [ms, fb] of [[29.7, 0.78], [37.1, 0.76], [41.1, 0.74], [43.7, 0.72]]) { const d = Math.floor((ms / 1000) * SR), b = new Float32Array(N); for (let i = 0; i < N; i++) { b[i] = x[i] + (i >= d ? b[i - d] * fb : 0); out[i] += b[i] * 0.25; } }
  const d = Math.floor(0.005 * SR), y = new Float32Array(N); for (let i = 0; i < N; i++) y[i] = -0.6 * out[i] + (i >= d ? out[i - d] + 0.6 * y[i - d] : 0);
  return y;
}
const rl = reverb(SL), rr = reverb(SR_), echo = Math.floor(0.375 * SR);
const eL = new Float32Array(N), eR = new Float32Array(N);
for (let i = 0; i < N; i++) { eL[i] = SL[i] + (i >= echo ? eR[i - echo] * 0.36 : 0); eR[i] = SR_[i] + (i >= echo ? eL[i - echo] * 0.36 : 0); }

const pcm = Buffer.alloc(N * 4); let peak = 0;
for (let i = 0; i < N; i++) { L[i] += rl[i] * 0.22 + (i >= echo ? eL[i - echo] * 0.14 : 0); R[i] += rr[i] * 0.22 + (i >= echo ? eR[i - echo] * 0.14 : 0); }
for (let i = 0; i < N; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
const drive = 1.5 / peak, tail = (i) => Math.min(1, (N - i) / (0.14 * SR));
for (let i = 0; i < N; i++) {
  pcm.writeInt16LE(Math.round(Math.tanh(L[i] * drive) * 0.89 * tail(i) * 32767), i * 4);
  pcm.writeInt16LE(Math.round(Math.tanh(R[i] * drive) * 0.89 * tail(i) * 32767), i * 4 + 2);
}
const h = Buffer.alloc(44); h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(2, 22); h.writeUInt32LE(SR, 24); h.writeUInt32LE(SR * 4, 28); h.writeUInt16LE(4, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
fs.writeFileSync(process.argv[2] || 'soundtrack.wav', Buffer.concat([h, pcm]));
console.log('ok: trilha gerada');
