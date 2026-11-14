// Verificação automática: o gabarito é calculado aqui mesmo, com métodos independentes, e nunca vai ao modelo.
const { createKit, assert, eq, near } = require('../_lib/kit');

const modpow = (b, e, m) => { let r = 1n; b %= m; while (e > 0n) { if (e & 1n) r = (r * b) % m; b = (b * b) % m; e >>= 1n; } return r; };
const gcd = (a, b) => { while (b) [a, b] = [b, a % b]; return a; };
function answers() {
  const p1 = modpow(7n, 2026n ** 3n, 10n ** 12n).toString().padStart(12, '0');
  let a = 1n, b = 1n; for (let n = 2; n <= 30; n++) [a, b] = [b, b + 2n * a];
  const p2 = b.toString();
  const N = 5000000, sieve = new Uint8Array(N); let s = 0n;
  for (let i = 2; i < N; i++) { if (sieve[i]) continue; s += BigInt(i); for (let j = i * i; j < N; j += i) sieve[j] = 1; }
  const p3 = s.toString();
  // Simpson composto com 2 milhões de intervalos: erro ~1e-15.
  const f = (x) => Math.exp(-x * x) * Math.cos(3 * x); const n4 = 2000000, h = 2 / n4; let acc = f(0) + f(2);
  for (let i = 1; i < n4; i++) acc += (i % 2 ? 4 : 2) * f(i * h);
  const p4 = (acc * h) / 3;
  // Eliminação de Gauss em frações exatas (BigInt).
  const A = [[4, -2, 1, 3, 20], [3, 6, -4, 2, -5], [2, 1, 8, -5, 13], [1, -3, 2, 7, 4]].map((r) => r.map((v) => [BigInt(v), 1n]));
  const norm = ([p, q]) => { if (q < 0n) { p = -p; q = -q; } const g = gcd(p < 0n ? -p : p, q) || 1n; return [p / g, q / g]; };
  const sub = (x, y) => norm([x[0] * y[1] - y[0] * x[1], x[1] * y[1]]), mul = (x, y) => norm([x[0] * y[0], x[1] * y[1]]), div = (x, y) => norm([x[0] * y[1], x[1] * y[0]]);
  for (let c = 0; c < 4; c++) {
    const piv = A.findIndex((r, k) => k >= c && r[c][0] !== 0n); [A[c], A[piv]] = [A[piv], A[c]];
    for (let r = 0; r < 4; r++) if (r !== c) { const fct = div(A[r][c], A[c][c]); A[r] = A[r].map((v, k) => sub(v, mul(fct, A[c][k]))); }
  }
  const p5 = A.map((r, k) => { const [p, q] = div(r[4], r[k]); return Number(p) / Number(q); });
  let lo = 1, hi = 2; const g = (x) => x ** 5 - 3 * x + 1;
  for (let i = 0; i < 200; i++) { const mid = (lo + hi) / 2; if (g(lo) * g(mid) <= 0) hi = mid; else lo = mid; }
  const p6 = (lo + hi) / 2;
  let dist = [1n]; for (let d = 0; d < 10; d++) { const nx = Array(dist.length + 6).fill(0n); dist.forEach((v, k) => { for (let f2 = 1; f2 <= 6; f2++) nx[k + f2] += v; }); dist = nx; }
  const num = dist[35], den = 6n ** 10n, g7 = gcd(num, den);
  const p7 = `${num / g7}/${den / g7}`;
  const M = 1000000007n;
  const fib = (n) => { if (n === 0n) return [0n, 1n]; const [x, y] = fib(n >> 1n); const c = (x * ((2n * y - x + M) % M)) % M, d = (x * x + y * y) % M; return n & 1n ? [d, (c + d) % M] : [c, d]; };
  const p8 = fib(10n ** 18n)[0].toString();
  return { p1, p2, p3, p4, p5, p6, p7, p8 };
}

(async () => {
  const kit = createKit();
  const LABEL = { p1: 'p1 · últimos 12 dígitos de 7^(2026³)', p2: 'p2 · ladrilhamentos de 2×30', p3: 'p3 · soma dos primos abaixo de 5 milhões',
    p4: 'p4 · integral de e^(−x²)·cos(3x)', p5: 'p5 · sistema linear 4×4', p6: 'p6 · raiz de x⁵ − 3x + 1', p7: 'p7 · probabilidade de soma 35 com 10 dados', p8: 'p8 · F(10^18) mod 1e9+7' };
  let got;
  try { got = kit.json('answers.json'); } catch (e) { kit.failAll(Object.values(LABEL), kit.exists('answers.json') ? `answers.json inválido: ${e.message}` : 'answers.json não encontrado'); return kit.done(); }
  const want = answers();
  const intStr = (k) => kit.check(LABEL[k], () => { assert(typeof got[k] === 'string', `esperado texto, veio ${typeof got[k]}`); eq(got[k].trim(), want[k], k); });
  await intStr('p1'); await intStr('p2'); await intStr('p3');
  await kit.check(LABEL.p4, () => { assert(typeof got.p4 === 'number', 'não é número'); assert(near(got.p4, want.p4, 1e-9), `erro de ${Math.abs(got.p4 - want.p4).toExponential(2)}`); });
  await kit.check(LABEL.p5, () => {
    assert(Array.isArray(got.p5) && got.p5.length === 4 && got.p5.every((v) => typeof v === 'number'), 'esperado array de 4 números');
    const err = Math.max(...got.p5.map((v, k) => Math.abs(v - want.p5[k]) / Math.max(1, Math.abs(want.p5[k]))));
    assert(err < 1e-9, `erro relativo de ${err.toExponential(2)}`);
  });
  await kit.check(LABEL.p6, () => { assert(typeof got.p6 === 'number', 'não é número'); assert(near(got.p6, want.p6, 1e-11), `erro de ${Math.abs(got.p6 - want.p6).toExponential(2)}`); });
  await kit.check(LABEL.p7, () => { assert(typeof got.p7 === 'string', 'esperado texto "a/b"'); eq(got.p7.replace(/\s/g, ''), want.p7, 'fração'); });
  await intStr('p8');
  kit.done();
})();
