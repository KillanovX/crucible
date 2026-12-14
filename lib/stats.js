/* Crucible — estatísticas de consistência em múltiplas repetições (pass@k, pass^k, IC Wilson, variância e flakiness).
   Módulo isomórfico UMD (Node require + navegador window.MMStats) com zero dependências. */
(function (root) {
  function passAtK(n, c, k) {
    if (!Number.isFinite(n) || !Number.isFinite(c) || !Number.isFinite(k)) return null;
    n = Math.round(n);
    c = Math.max(0, Math.min(n, Math.round(c)));
    k = Math.round(k);
    if (n <= 0 || k <= 0 || k > n) return null;
    if (n - c < k) return 1;
    let prod = 1;
    for (let i = 0; i < k; i++) {
      prod *= (n - c - i) / (n - i);
    }
    const res = 1 - prod;
    return Number(Math.max(0, Math.min(1, res)).toFixed(12));
  }

  function passPowK(n, c, k) {
    if (!Number.isFinite(n) || !Number.isFinite(c) || !Number.isFinite(k)) return null;
    n = Math.round(n);
    c = Math.max(0, Math.min(n, c));
    k = Math.round(k);
    if (n <= 0 || k <= 0) return null;
    return Number(Math.max(0, Math.min(1, Math.pow(c / n, k))).toFixed(12));
  }

  function wilsonCI(n, c, z = 1.96) {
    if (!Number.isFinite(n) || n <= 0) return { low: 0, high: 0 };
    c = Math.max(0, Math.min(n, Number(c) || 0));
    const p = c / n;
    const z2 = z * z;
    const denom = 1 + z2 / n;
    const center = (p + z2 / (2 * n)) / denom;
    const half = (z * Math.sqrt((p * (1 - p) + z2 / (4 * n)) / n)) / denom;
    return {
      low: Math.max(0, Number((center - half).toFixed(6))),
      high: Math.min(1, Number((center + half).toFixed(6))),
    };
  }

  function quantile(sorted, q) {
    if (!sorted.length) return null;
    if (sorted.length === 1) return sorted[0];
    const pos = (sorted.length - 1) * q;
    const lo = Math.floor(pos);
    const hi = Math.ceil(pos);
    const frac = pos - lo;
    return sorted[lo] + (sorted[hi] - sorted[lo]) * frac;
  }

  function summaryStats(vals) {
    const clean = (Array.isArray(vals) ? vals : []).filter((v) => typeof v === 'number' && Number.isFinite(v));
    if (!clean.length) {
      return { n: 0, mean: null, median: null, sd: null, cv: null, iqrLow: null, iqrHigh: null, min: null, max: null };
    }
    const sorted = [...clean].sort((a, b) => a - b);
    const n = sorted.length;
    const mean = sorted.reduce((a, b) => a + b, 0) / n;
    const sd = n > 1 ? Math.sqrt(sorted.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1)) : 0;
    const cv = mean > 0 ? sd / mean : null;
    return {
      n,
      mean,
      median: quantile(sorted, 0.5),
      sd,
      cv,
      iqrLow: quantile(sorted, 0.25),
      iqrHigh: quantile(sorted, 0.75),
      min: sorted[0],
      max: sorted[n - 1],
    };
  }

  function evalInstancePass(inst, { scoreThreshold = 7 } = {}) {
    if (inst?.verify?.status === 'done' && (inst.verify.total || 0) > 0) {
      return { pass: inst.verify.passed === inst.verify.total, basis: 'verify' };
    }
    if (typeof inst?.score === 'number' && Number.isFinite(inst.score)) {
      return { pass: inst.status === 'done' && inst.score >= scoreThreshold, basis: 'score' };
    }
    return { pass: inst?.status === 'done', basis: 'status' };
  }

  function isInstancePass(inst, opts) {
    return evalInstancePass(inst, opts).pass;
  }

  function analyzeCheckFlakiness(groupInstances) {
    const names = [];
    const seen = new Set();
    for (const inst of groupInstances) {
      for (const c of inst?.verify?.checks || []) {
        if (c?.name && !seen.has(c.name)) { seen.add(c.name); names.push(c.name); }
      }
    }
    const checks = names.map((name) => {
      let passed = 0;
      let failed = 0;
      const results = groupInstances.map((inst) => {
        if (inst?.verify?.status !== 'done') return 'missing';
        const c = (inst.verify.checks || []).find((x) => x.name === name);
        if (!c) return 'missing';
        if (c.ok) { passed++; return 'pass'; }
        failed++;
        return 'fail';
      });
      return {
        name,
        results,
        passed,
        total: passed + failed,
        flaky: passed > 0 && failed > 0,
      };
    });
    checks.sort((a, b) => (b.flaky - a.flaky));
    return checks;
  }

  function analyzeRunConsistency(run, { includeSingle = false, scoreThreshold = 7 } = {}) {
    const insts = run?.instances || [];
    const byGrp = new Map();
    for (const inst of insts) {
      const g = inst.group || inst.id;
      if (!byGrp.has(g)) byGrp.set(g, []);
      byGrp.get(g).push(inst);
    }
    const ckTotal = run?.promptRef?.checklist?.length || 0;
    const groups = [];
    let maxN = 1;

    for (const [group, list] of byGrp.entries()) {
      const n = list.length;
      if (n > maxN) maxN = n;
      if (!includeSingle && n <= 1) continue;
      const doneCount = list.filter((i) => i.status === 'done').length;
      const evals = list.map((i) => evalInstancePass(i, { scoreThreshold }));
      const passCount = evals.filter((e) => e.pass).length;
      const passBasis = evals.find((e) => e.basis === 'verify')?.basis || evals.find((e) => e.basis === 'score')?.basis || 'status';

      const kSet = [...new Set([1, 2, 3, 5, n].filter((k) => k >= 1 && k <= n))];
      const passAt = {};
      const passPow = {};
      for (const k of kSet) {
        passAt[String(k)] = passAtK(n, passCount, k);
        passPow[String(k)] = passPowK(n, passCount, k);
      }

      const durs = list.filter((i) => i.status === 'done').map((i) => i.durationMs).filter((x) => x != null);
      const costs = list.filter((i) => i.status === 'done').map((i) => i.costUsd ?? i.costEstimate).filter((x) => x != null);
      const scores = list.map((i) => i.score).filter((x) => typeof x === 'number' && Number.isFinite(x));
      const vRates = list.filter((i) => i.verify?.status === 'done' && i.verify.total > 0).map((i) => i.verify.passed / i.verify.total);
      const ckRates = ckTotal ? list.filter((i) => i.checkScore != null).map((i) => i.checkScore / ckTotal) : [];

      const i0 = list[0];
      groups.push({
        group,
        variantLabel: i0.variantLabel || null,
        provider: i0.provider,
        providerLabel: i0.providerLabel,
        model: i0.model,
        modelLabel: i0.modelLabel,
        effort: i0.effort || '',
        mode: i0.mode,
        n,
        doneCount,
        passCount,
        passBasis,
        passAt,
        passPow,
        ci95: wilsonCI(n, passCount),
        duration: summaryStats(durs),
        cost: summaryStats(costs),
        score: summaryStats(scores),
        verifyRate: summaryStats(vRates),
        checklistRate: summaryStats(ckRates),
        rawDurations: durs,
        rawCosts: costs,
        rawScores: scores,
        checks: analyzeCheckFlakiness(list),
      });
    }

    return { hasRepeats: groups.some((g) => g.n > 1), maxN, groups };
  }

  const S = {
    passAtK,
    passPowK,
    wilsonCI,
    summaryStats,
    isInstancePass,
    analyzeCheckFlakiness,
    analyzeRunConsistency,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = S;
  else root.MMStats = S;
})(typeof window !== 'undefined' ? window : globalThis);
