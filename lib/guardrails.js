// Detecção automática de regressões de qualidade/custo/tempo e aplicação de tetos de orçamento/cota.
const MMFmt = require('../public/format.js');

const DEFAULT_GUARDRAILS = {
  maxRunCostUsd: null,
  maxSuiteCostUsd: null,
  maxClaudeQuota5hPct: null,
  maxRunQuotaDeltaPp: null,
  warnAtRatio: 0.8,
  budgetAction: 'pause_queue', // 'warn' | 'pause_queue' | 'cancel_active'
  regression: {
    enabled: true,
    minBaselineRuns: 2,
    testDropPp: 10,
    costJumpPct: 35,
    timeJumpPct: 50,
    scoreDrop: 1.0,
  },
};

function cleanNullableLimit(v, max = 1e6) {
  if (v === '' || v == null) return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.min(max, n);
}

function normalizeGuardrailsConfig(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const reg = src.regression && typeof src.regression === 'object' ? src.regression : {};
  const warnRatio = Number(src.warnAtRatio);
  const action = ['warn', 'pause_queue', 'cancel_active'].includes(src.budgetAction)
    ? src.budgetAction
    : DEFAULT_GUARDRAILS.budgetAction;
  return {
    maxRunCostUsd: cleanNullableLimit(src.maxRunCostUsd, 10000),
    maxSuiteCostUsd: cleanNullableLimit(src.maxSuiteCostUsd, 50000),
    maxClaudeQuota5hPct: cleanNullableLimit(src.maxClaudeQuota5hPct, 100),
    maxRunQuotaDeltaPp: cleanNullableLimit(src.maxRunQuotaDeltaPp, 100),
    warnAtRatio: Number.isFinite(warnRatio) ? Math.max(0.1, Math.min(0.99, warnRatio)) : DEFAULT_GUARDRAILS.warnAtRatio,
    budgetAction: action,
    regression: {
      enabled: reg.enabled !== false,
      minBaselineRuns: Math.max(1, Math.min(10, Math.round(Number(reg.minBaselineRuns) || DEFAULT_GUARDRAILS.regression.minBaselineRuns))),
      testDropPp: Math.max(1, Math.min(100, Number(reg.testDropPp) || DEFAULT_GUARDRAILS.regression.testDropPp)),
      costJumpPct: Math.max(5, Math.min(1000, Number(reg.costJumpPct) || DEFAULT_GUARDRAILS.regression.costJumpPct)),
      timeJumpPct: Math.max(5, Math.min(1000, Number(reg.timeJumpPct) || DEFAULT_GUARDRAILS.regression.timeJumpPct)),
      scoreDrop: Math.max(0.1, Math.min(10, Number(reg.scoreDrop) || DEFAULT_GUARDRAILS.regression.scoreDrop)),
    },
  };
}

function configKeyOf(inst) {
  const skills = Array.isArray(inst?.skills) ? [...inst.skills].sort().join(',') : '';
  return `${inst?.provider || ''}|${inst?.model || ''}|${inst?.effort || ''}|${inst?.mode || 'pure'}|${skills}`;
}

function promptKeyOf(run) {
  if (run?.promptRef?.id) return `id:${run.promptRef.id}`;
  return `txt:${String(run?.prompt || '').trim().slice(0, 160)}`;
}

function runTotalCost(run) {
  const instCost = (run?.instances || []).reduce((a, i) => a + (Number(i.costUsd ?? i.costEstimate) || 0), 0);
  return instCost + (Number(run?.probe?.costUsd) || 0);
}

function evaluateBudget({ run, suiteRuns = null, latestQuota = null, config = DEFAULT_GUARDRAILS, nowMs = Date.now() }) {
  const cfg = normalizeGuardrailsConfig(config);
  const ov = run?.settings?.guardrails && typeof run.settings.guardrails === 'object' ? run.settings.guardrails : {};
  const maxRunCost = cleanNullableLimit('maxRunCostUsd' in ov ? ov.maxRunCostUsd : cfg.maxRunCostUsd, 10000);
  const maxSuiteCost = cleanNullableLimit('maxSuiteCostUsd' in ov ? ov.maxSuiteCostUsd : cfg.maxSuiteCostUsd, 50000);
  const maxQ5hPct = cleanNullableLimit('maxClaudeQuota5hPct' in ov ? ov.maxClaudeQuota5hPct : cfg.maxClaudeQuota5hPct, 100);
  const maxDeltaPp = cleanNullableLimit('maxRunQuotaDeltaPp' in ov ? ov.maxRunQuotaDeltaPp : cfg.maxRunQuotaDeltaPp, 100);

  const runCostUsd = runTotalCost(run);
  const suiteCostUsd = Array.isArray(suiteRuns) ? suiteRuns.reduce((s, r) => s + runTotalCost(r), 0) : null;

  const qWin = latestQuota?.claude?.windows?.five_hour || run?.quota?.end?.windows?.five_hour || run?.quota?.start?.windows?.five_hour || null;
  let claude5hPct = null;
  if (qWin && typeof qWin.utilization === 'number') {
    claude5hPct = (qWin.resetsAt && qWin.resetsAt * 1000 <= nowMs) ? 0 : Math.max(0, Math.min(100, qWin.utilization * 100));
  }

  let runQuotaDeltaPp = null;
  const qStart = run?.quota?.start?.windows?.five_hour;
  const qCur = latestQuota?.claude?.windows?.five_hour || run?.quota?.end?.windows?.five_hour;
  if (qStart && qCur && qStart.resetsAt === qCur.resetsAt && typeof qStart.utilization === 'number' && typeof qCur.utilization === 'number') {
    runQuotaDeltaPp = Math.max(0, (qCur.utilization - qStart.utilization) * 100);
  }

  const triggered = [];
  const check = (metric, current, limit, kindExceed, label, fmtFn) => {
    if (limit == null || current == null || !Number.isFinite(current)) return;
    if (current >= limit) {
      triggered.push({
        kind: kindExceed,
        severity: 'danger',
        metric,
        limit,
        current,
        message: `${label} atingiu ${fmtFn(current)} (teto ${fmtFn(limit)}).`,
      });
    } else if (current >= limit * cfg.warnAtRatio) {
      triggered.push({
        kind: 'budget_warn',
        severity: 'warning',
        metric,
        limit,
        current,
        message: `${label} em ${fmtFn(current)} (${Math.round((current / limit) * 100)}% do teto de ${fmtFn(limit)}).`,
      });
    }
  };

  check('run_cost', runCostUsd, maxRunCost, 'budget_limit', 'Custo do benchmark', (v) => MMFmt.fmtUsd(v));
  check('suite_cost', suiteCostUsd, maxSuiteCost, 'budget_limit', 'Custo da suíte', (v) => MMFmt.fmtUsd(v));
  check('claude_quota_5h', claude5hPct, maxQ5hPct, 'quota_limit', 'Cota Claude 5h utilizada', (v) => `${Math.round(v)}%`);
  check('run_quota_delta', runQuotaDeltaPp, maxDeltaPp, 'quota_limit', 'Consumo Claude 5h do benchmark', (v) => `${Math.round(v)} pp`);

  const hasExceeded = triggered.some((t) => t.kind !== 'budget_warn');
  const hasWarn = triggered.some((t) => t.kind === 'budget_warn');
  return {
    status: hasExceeded ? 'exceeded' : hasWarn ? 'warn' : 'ok',
    action: cfg.budgetAction,
    triggered,
    metrics: { runCostUsd, suiteCostUsd, claude5hPct, runQuotaDeltaPp },
  };
}

function median(vals) {
  const clean = vals.filter((v) => typeof v === 'number' && Number.isFinite(v)).sort((a, b) => a - b);
  if (!clean.length) return null;
  const mid = Math.floor(clean.length / 2);
  return clean.length % 2 === 1 ? clean[mid] : (clean[mid - 1] + clean[mid]) / 2;
}

function instanceMetrics(inst) {
  const testPct = inst?.verify?.status === 'done' && inst.verify.total > 0
    ? (inst.verify.passed / inst.verify.total) * 100
    : null;
  const cost = inst?.costUsd ?? inst?.costEstimate ?? null;
  const durationMs = inst?.durationMs ?? null;
  const score = typeof inst?.score === 'number' && Number.isFinite(inst.score) ? inst.score : null;
  return { testPct, cost, durationMs, score };
}

function detectRegressions({ run, historyRuns = [], pinnedBaselines = [], config = DEFAULT_GUARDRAILS }) {
  const cfg = normalizeGuardrailsConfig(config);
  if (!cfg.regression.enabled || !run) return [];

  const pKey = promptKeyOf(run);
  const pinnedMap = new Map((pinnedBaselines || []).map((b) => [`${b.promptKey}::${b.configKey}`, b]));
  const alerts = [];
  const seenInstConfig = new Set();

  for (const inst of run.instances || []) {
    if (inst.status !== 'done') continue;
    const cKey = configKeyOf(inst);
    const dedupKey = `${inst.id}::${cKey}`;
    if (seenInstConfig.has(dedupKey)) continue;
    seenInstConfig.add(dedupKey);

    const cur = instanceMetrics(inst);
    const pin = pinnedMap.get(`${pKey}::${cKey}`);
    let base = null;
    let sampleCount = 0;

    if (pin && pin.metrics && pin.runId !== run.id) {
      base = pin.metrics;
      sampleCount = 1;
    } else {
      const candidates = [];
      for (const hr of historyRuns) {
        if (!hr || hr.id === run.id || promptKeyOf(hr) !== pKey) continue;
        for (const hi of hr.instances || []) {
          if (hi.status === 'done' && configKeyOf(hi) === cKey) {
            candidates.push(instanceMetrics(hi));
          }
        }
        if (candidates.length >= 10) break;
      }
      if (candidates.length < cfg.regression.minBaselineRuns) continue;
      sampleCount = candidates.length;
      base = {
        testPct: median(candidates.map((c) => c.testPct)),
        cost: median(candidates.map((c) => c.cost)),
        durationMs: median(candidates.map((c) => c.durationMs)),
        score: median(candidates.map((c) => c.score)),
      };
    }

    if (!base) continue;
    const instLabel = inst.variantLabel || `${inst.modelLabel || inst.model}${inst.effort ? ` · ${inst.effort}` : ''}`;

    if (base.testPct != null && cur.testPct != null) {
      const drop = base.testPct - cur.testPct;
      if (drop >= cfg.regression.testDropPp) {
        alerts.push({
          runId: run.id,
          instanceId: inst.id,
          kind: 'regression',
          severity: 'danger',
          metric: 'tests',
          message: `${instLabel}: testes caíram de ${Math.round(base.testPct)} > ${Math.round(cur.testPct)}% (-${Math.round(drop)} pp).`,
          payload: { baseline: base.testPct, current: cur.testPct, delta: -Math.round(drop), configKey: cKey, promptKey: pKey, sampleCount },
        });
      }
    }

    if (base.cost != null && base.cost > 0 && cur.cost != null && (cur.cost - base.cost) >= 0.02) {
      const jumpPct = ((cur.cost - base.cost) / base.cost) * 100;
      if (jumpPct >= cfg.regression.costJumpPct) {
        alerts.push({
          runId: run.id,
          instanceId: inst.id,
          kind: 'regression',
          severity: jumpPct >= 100 ? 'danger' : 'warning',
          metric: 'cost',
          message: `${instLabel}: custo subiu de ${MMFmt.fmtUsd(base.cost)} > ${MMFmt.fmtUsd(cur.cost)} (+${Math.round(jumpPct)}%).`,
          payload: { baseline: base.cost, current: cur.cost, deltaPct: Math.round(jumpPct), configKey: cKey, promptKey: pKey, sampleCount },
        });
      }
    }

    if (base.durationMs != null && base.durationMs > 0 && cur.durationMs != null && (cur.durationMs - base.durationMs) >= 5000) {
      const jumpPct = ((cur.durationMs - base.durationMs) / base.durationMs) * 100;
      if (jumpPct >= cfg.regression.timeJumpPct) {
        alerts.push({
          runId: run.id,
          instanceId: inst.id,
          kind: 'regression',
          severity: 'warning',
          metric: 'duration',
          message: `${instLabel}: tempo subiu de ${MMFmt.fmtDur(base.durationMs)} > ${MMFmt.fmtDur(cur.durationMs)} (+${Math.round(jumpPct)}%).`,
          payload: { baseline: base.durationMs, current: cur.durationMs, deltaPct: Math.round(jumpPct), configKey: cKey, promptKey: pKey, sampleCount },
        });
      }
    }

    if (base.score != null && cur.score != null) {
      const drop = base.score - cur.score;
      if (drop >= cfg.regression.scoreDrop) {
        alerts.push({
          runId: run.id,
          instanceId: inst.id,
          kind: 'regression',
          severity: 'danger',
          metric: 'score',
          message: `${instLabel}: nota caiu de ${MMFmt.fmtScore(base.score)} > ${MMFmt.fmtScore(cur.score)} (-${MMFmt.fmtScore(drop)}).`,
          payload: { baseline: base.score, current: cur.score, delta: -Number(drop.toFixed(2)), configKey: cKey, promptKey: pKey, sampleCount },
        });
      }
    }
  }

  return alerts;
}

module.exports = {
  DEFAULT_GUARDRAILS,
  normalizeGuardrailsConfig,
  configKeyOf,
  promptKeyOf,
  instanceMetrics,
  evaluateBudget,
  detectRegressions,
};
