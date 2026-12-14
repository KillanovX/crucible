// Arena cega em pares: solver Bradley-Terry MLE (algoritmo MM), escala Elo 1000, IC 95% via bootstrap determinístico e matriz H2H.
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    let t = (a += 0x6D2B79F5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function solveScoresMM(ids, matches, { maxIter = 200, tol = 1e-7, prior = 0.05 } = {}) {
  const m = ids.length;
  if (!m) return new Map();
  const idxOf = new Map(ids.map((id, idx) => [id, idx]));
  const wins = new Float64Array(m);
  const pairs = new Map();

  for (const mt of matches) {
    const ia = idxOf.get(mt.a);
    const ib = idxOf.get(mt.b);
    if (ia == null || ib == null || ia === ib) continue;
    if (mt.outcome === 'both_bad') continue;
    const key = ia < ib ? `${ia}:${ib}` : `${ib}:${ia}`;
    pairs.set(key, (pairs.get(key) || 0) + 1);
    if (mt.outcome === 'a') wins[ia] += 1;
    else if (mt.outcome === 'b') wins[ib] += 1;
    else if (mt.outcome === 'tie') { wins[ia] += 0.5; wins[ib] += 0.5; }
  }

  let p = new Float64Array(m).fill(1.0);
  const edgeList = [];
  for (const [k, n] of pairs.entries()) {
    const [ia, ib] = k.split(':').map(Number);
    edgeList.push([ia, ib, n]);
  }

  for (let iter = 0; iter < maxIter; iter++) {
    const next = new Float64Array(m);
    const den = new Float64Array(m).fill(prior);
    for (const [ia, ib, n] of edgeList) {
      const denom = p[ia] + p[ib];
      if (denom > 0) {
        const contrib = n / denom;
        den[ia] += contrib;
        den[ib] += contrib;
      }
    }
    for (let i = 0; i < m; i++) {
      next[i] = Math.max(1e-8, (wins[i] + prior) / Math.max(1e-8, den[i]));
    }
    let logSum = 0;
    for (let i = 0; i < m; i++) logSum += Math.log(next[i]);
    const gMean = Math.exp(logSum / m);
    let maxDelta = 0;
    for (let i = 0; i < m; i++) {
      next[i] /= gMean;
      const d = Math.abs(Math.log(next[i]) - Math.log(p[i]));
      if (d > maxDelta) maxDelta = d;
    }
    p = next;
    if (maxDelta < tol) break;
  }

  const out = new Map();
  for (let i = 0; i < m; i++) {
    const theta = Math.log(p[i]);
    out.set(ids[i], Math.round(1000 + (400 / Math.LN10) * theta));
  }
  return out;
}

function fitBradleyTerry(competitors, matches = [], { maxIter = 200, tol = 1e-7, prior = 0.05, bootstrapSamples = 200, seed = 42 } = {}) {
  const ids = [...new Set((competitors || []).map((c) => (typeof c === 'string' ? c : c.id)).filter(Boolean))];
  const metaMap = new Map((competitors || []).filter((c) => c && typeof c === 'object').map((c) => [c.id, c]));

  const stats = {};
  const headToHead = {};
  for (const id of ids) {
    stats[id] = { wins: 0, ties: 0, losses: 0, bothBad: 0, battles: 0 };
    headToHead[id] = {};
    for (const other of ids) {
      if (other !== id) headToHead[id][other] = { wins: 0, ties: 0, losses: 0, bothBad: 0 };
    }
  }

  const validMatches = [];
  for (const mt of matches || []) {
    if (!stats[mt?.a] || !stats[mt?.b] || mt.a === mt.b) continue;
    validMatches.push(mt);
    stats[mt.a].battles++;
    stats[mt.b].battles++;
    if (mt.outcome === 'a') {
      stats[mt.a].wins++; stats[mt.b].losses++;
      headToHead[mt.a][mt.b].wins++; headToHead[mt.b][mt.a].losses++;
    } else if (mt.outcome === 'b') {
      stats[mt.b].wins++; stats[mt.a].losses++;
      headToHead[mt.a][mt.b].losses++; headToHead[mt.b][mt.a].wins++;
    } else if (mt.outcome === 'tie') {
      stats[mt.a].ties++; stats[mt.b].ties++;
      headToHead[mt.a][mt.b].ties++; headToHead[mt.b][mt.a].ties++;
    } else if (mt.outcome === 'both_bad') {
      stats[mt.a].bothBad++; stats[mt.b].bothBad++;
      headToHead[mt.a][mt.b].bothBad++; headToHead[mt.b][mt.a].bothBad++;
    }
  }

  const pointElos = solveScoresMM(ids, validMatches, { maxIter, tol, prior });
  const boot = Object.fromEntries(ids.map((id) => [id, []]));

  if (bootstrapSamples > 0 && validMatches.length >= 3 && ids.length >= 2) {
    const rng = mulberry32(seed);
    for (let s = 0; s < bootstrapSamples; s++) {
      const sample = [];
      for (let k = 0; k < validMatches.length; k++) {
        sample.push(validMatches[Math.floor(rng() * validMatches.length)]);
      }
      const elos = solveScoresMM(ids, sample, { maxIter: 80, tol: 1e-5, prior });
      for (const id of ids) boot[id].push(elos.get(id) ?? 1000);
    }
  }

  const leaderboard = ids.map((id) => {
    const elo = pointElos.get(id) ?? 1000;
    const samples = boot[id].sort((a, b) => a - b);
    let eloLow = elo;
    let eloHigh = elo;
    if (samples.length) {
      const loIdx = Math.floor(0.025 * (samples.length - 1));
      const hiIdx = Math.ceil(0.975 * (samples.length - 1));
      eloLow = Math.min(elo, samples[loIdx]);
      eloHigh = Math.max(elo, samples[hiIdx]);
    }
    const ciHalf = Math.round((eloHigh - eloLow) / 2);
    const st = stats[id];
    const decisive = st.wins + st.losses + st.ties;
    const winRate = decisive > 0 ? (st.wins + 0.5 * st.ties) / decisive : null;
    return {
      ...(metaMap.get(id) || {}),
      id,
      elo,
      eloLow,
      eloHigh,
      ciHalf,
      battles: st.battles,
      wins: st.wins,
      ties: st.ties,
      losses: st.losses,
      bothBad: st.bothBad,
      winRate,
    };
  }).sort((a, b) => (b.elo - a.elo) || (b.wins - a.wins));

  return { leaderboard, headToHead };
}

function pickNextPair(instanceIds, votes = [], { eloMap = null, rng = Math.random } = {}) {
  const ids = [...new Set(instanceIds || [])];
  if (ids.length < 2) return null;

  const pairCount = new Map();
  const seenPairs = new Set();
  for (const v of votes || []) {
    if (!v?.instA || !v?.instB || v.instA === v.instB) continue;
    const key = v.instA < v.instB ? `${v.instA}::${v.instB}` : `${v.instB}::${v.instA}`;
    seenPairs.add(key);
    pairCount.set(key, (pairCount.get(key) || 0) + 1);
  }

  const candidates = [];
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      const a = ids[i];
      const b = ids[j];
      const key = a < b ? `${a}::${b}` : `${b}::${a}`;
      const count = pairCount.get(key) || 0;
      const eloA = eloMap?.get?.(a) ?? 1000;
      const eloB = eloMap?.get?.(b) ?? 1000;
      candidates.push({ a, b, count, eloDiff: Math.abs(eloA - eloB) });
    }
  }

  candidates.sort((x, y) => (x.count - y.count) || (x.eloDiff - y.eloDiff));
  const best = candidates[0];
  const flip = rng() >= 0.5;
  return {
    instA: flip ? best.b : best.a,
    instB: flip ? best.a : best.b,
    pairVotes: best.count,
    totalPairs: candidates.length,
    uniquePairsVoted: seenPairs.size,
  };
}

module.exports = { mulberry32, fitBradleyTerry, pickNextPair };
