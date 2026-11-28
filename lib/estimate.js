// Estimativa de custo e de cota antes de rodar um benchmark.
// Custo: média das execuções concluídas da mesma configuração no mesmo prompt; sem histórico do prompt, a média da configuração em
// qualquer prompt. Cota: pontos percentuais da janela de 5 horas por dólar, medidos nos benchmarks com leitura de cota no início e no fim
// (sem reinício da janela no meio). É uma estimativa grosseira: serve para avisar antes de estourar a janela.
function estimateRun(runs, quotaClaude, { promptId, prompt, instances, repeats, followUps } = {}) {
  const reps = Math.max(1, Math.min(10, Math.round(Number(repeats)) || 1));
  const text = String(prompt || '').trim().slice(0, 200);
  const samePrompt = (r) => (promptId ? r.promptRef?.id === promptId : r.prompt.trim().slice(0, 200) === text);
  const costOfInst = (i) => (i.costUsd != null ? i.costUsd : i.costEstimate);
  const per = (Array.isArray(instances) ? instances : []).map((spec) => {
    const match = (i) => i.provider === spec.provider && (i.model || '') === (spec.model || '') && (i.effort || '') === (spec.effort || '') && i.mode === spec.mode && i.status === 'done' && costOfInst(i) != null;
    let pool = runs.filter(samePrompt).flatMap((r) => r.instances.filter(match)).map(costOfInst);
    let basis = 'prompt';
    if (!pool.length) { pool = runs.flatMap((r) => r.instances.filter(match)).map(costOfInst); basis = 'configuração'; }
    if (!pool.length) return { provider: spec.provider, cost: null, basis: null, n: 0 };
    return { provider: spec.provider, cost: (pool.reduce((a, b) => a + b, 0) / pool.length) * reps, basis, n: pool.length };
  });
  const ratios = [];
  for (const r of runs) {
    const a = r.quota?.start?.windows?.five_hour, b = r.quota?.end?.windows?.five_hour;
    if (!a || !b || a.resetsAt !== b.resetsAt) continue;
    const d = (b.utilization - a.utilization) * 100;
    const c = r.instances.filter((i) => i.provider === 'claude' && i.costUsd != null).reduce((s, i) => s + i.costUsd, 0) + (r.probe?.costUsd || 0);
    if (d > 0 && c > 0.01) ratios.push(d / c);
  }
  ratios.sort((x, y) => x - y);
  const ppPerUsd = ratios.length ? ratios[Math.floor(ratios.length / 2)] : null;
  const known = per.filter((x) => x.cost != null);
  const claudeCost = known.filter((x) => x.provider === 'claude').reduce((a, x) => a + x.cost, 0);
  const q = quotaClaude?.windows?.five_hour;
  const current = q ? (q.resetsAt && q.resetsAt * 1000 < Date.now() ? 0 : q.utilization) : null;
  return {
    instances: per, totalCost: known.length ? known.reduce((a, x) => a + x.cost, 0) : null, claudeCost, missing: per.length - known.length,
    hasClaude: per.some((x) => x.provider === 'claude'), ppPerUsd, ratioSamples: ratios.length,
    pp: ppPerUsd != null && claudeCost > 0 ? claudeCost * ppPerUsd : null, current, resetsAt: q?.resetsAt || null,
    multiTurn: (Array.isArray(followUps) ? followUps : []).some((t) => String(t ?? '').trim()),
  };
}

module.exports = { estimateRun };
