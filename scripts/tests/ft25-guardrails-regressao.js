// FT-25: Guardrails de teto de custo/cota em tempo real e detecção automática de regressão vs baseline/histórico.
const fs = require('fs');
const path = require('path');
const { addFakeProvider, api, checker, cleanup, makeCopy, startServer, stopServer, waitFor } = require('./_helper');

const t = checker('FT-25: guardrails de orçamento/cota e regressões');

(async () => {
  const app = makeCopy();
  addFakeProvider(app);

  // Provider auxiliar no app isolado que respeita `CUSTO=<valor>` no prompt (mantendo isolamento CR-05/sem API externa).
  const customCliPath = path.join(app, 'ft25-cost-cli.js');
  fs.writeFileSync(
    customCliPath,
    `const fs = require('fs');
const crypto = require('crypto');
let prompt = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c) => (prompt += c));
process.stdin.on('end', () => {
  const cost = Number((prompt.match(/CUSTO=([0-9.]+)/) || [])[1] || 0.05);
  const sid = crypto.randomBytes(6).toString('hex');
  const out = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
  out({ type: 'system', subtype: 'init', session_id: sid, model: 'fakecost-1', mcp_servers: [], skills: [], plugins: [], tools: ['Write'] });
  fs.writeFileSync('index.html', '<!doctype html><pre>' + prompt + '</pre>');
  setTimeout(() => {
    out({ type: 'assistant', message: { id: 'm1', content: [{ type: 'text', text: 'Ok.' }], usage: { input_tokens: 100, output_tokens: 50 } } });
    out({ type: 'result', subtype: 'success', total_cost_usd: cost, num_turns: 1, duration_api_ms: 5, usage: { input_tokens: 100, output_tokens: 50 }, result: 'Ok.' });
    process.exit(0);
  }, 40);
});
`
  );
  const provPath = path.join(app, 'providers.json');
  const provJson = JSON.parse(fs.readFileSync(provPath, 'utf8'));
  provJson.fakecost = {
    ...provJson.fake,
    label: 'FakeCost',
    models: [{ id: 'fakecost-1', label: 'FakeCost 1' }],
    command: process.execPath,
    args: [customCliPath, '-p', '--output-format', 'stream-json', '--verbose'],
  };
  fs.writeFileSync(provPath, JSON.stringify(provJson, null, 2));

  const srv = await startServer(app);
  try {
    // 1. Configurar teto maxRunCostUsd = 0.015 com ação pause_queue
    const cfgRes = await api('POST', '/api/settings/guardrails', {
      maxRunCostUsd: 0.015,
      warnAtRatio: 0.8,
      budgetAction: 'pause_queue',
      regression: { enabled: true, minBaselineRuns: 2, testDropPp: 10, costJumpPct: 35, timeJumpPct: 50, scoreDrop: 1.0 },
    });
    t.ok('POST /api/settings/guardrails salva limites', cfgRes.status === 200 && cfgRes.data?.maxRunCostUsd === 0.015);

    // 2. Rodar benchmark sequencial com 3 instâncias ($0.01 cada) -> 2 concluem ($0.02 >= $0.015), 3ª pausa na fila
    const runRes = await api('POST', '/api/runs', {
      prompt: 'Teste orçamento DORMIR=50',
      instances: [
        { provider: 'fake', model: 'fake-1', effort: '', mode: 'pure', skills: [] },
        { provider: 'fake', model: 'fake-2', effort: '', mode: 'pure', skills: [] },
        { provider: 'fake', model: 'fake-3', effort: '', mode: 'pure', skills: [] },
      ],
      settings: { permissions: 'edits', timeoutMin: 2, repeats: 1, schedule: 'sequential', measureQuota: false },
    });
    t.ok('benchmark sequencial de orçamento criado', runRes.status === 200 && !!runRes.data?.id);
    const runId = runRes.data.id;

    const paused = await waitFor(async () => {
      const r = await api('GET', `/api/runs/${runId}`);
      const d = r.data;
      if (!d || !d.held) return null;
      const doneCnt = (d.instances || []).filter((i) => i.status === 'done').length;
      const queuedCnt = (d.instances || []).filter((i) => i.status === 'queued').length;
      return doneCnt === 2 && queuedCnt === 1 ? d : null;
    }, 15000);
    t.ok(
      'pausa fila após atingir $0,02 >= $0,015 mantendo 3ª instância queued',
      !!paused && paused.held === true && paused.settings?.holdReason === 'budget_exceeded',
      paused ? `held=${paused.held} reason=${paused.settings?.holdReason}` : 'timeout'
    );

    const alertsRes = await api('GET', `/api/alerts?runId=${encodeURIComponent(runId)}`);
    const budgetAlerts = (alertsRes.data?.alerts || []).filter((a) => a.kind === 'budget_limit' && a.metric === 'run_cost');
    t.ok('alerta de teto gravado em alerts_log', budgetAlerts.length >= 1, JSON.stringify(alertsRes.data));

    // 3. Retomar ignorando teto -> 3ª instância conclui
    const resIgnore = await api('POST', `/api/runs/${runId}/resume`, { ignoreBudget: true });
    t.ok('POST /api/runs/:id/resume { ignoreBudget: true } aceito', resIgnore.status === 200 && resIgnore.data?.ok === true);

    const completed = await waitFor(async () => {
      const r = await api('GET', `/api/runs/${runId}`);
      return r.data?.finishedAt && r.data.instances.every((i) => i.status === 'done') ? r.data : null;
    }, 15000);
    t.ok('3ª instância conclui após retomar ignorando teto', !!completed && !completed.held);

    // 4. Remover teto de custo para testar detecção automática de regressão (tests -30 pp e cost +140%)
    await api('POST', '/api/settings/guardrails', { maxRunCostUsd: null });
    const steps = [];
    for (let k = 1; k <= 7; k++) {
      steps.push({ name: `Check fixo ${k}`, kind: 'command', command: 'node -e "process.exit(0)"', expectedExitCode: 0, timeoutSec: 15 });
    }
    for (let k = 8; k <= 10; k++) {
      steps.push({
        name: `Check regressão ${k}`,
        kind: 'command',
        command: `node -e "process.exit(require('fs').readFileSync('index.html','utf8').includes('DEGRADED') ? 1 : 0)"`,
        expectedExitCode: 0,
        timeoutSec: 15,
      });
    }
    const cp = await api('POST', '/api/custom-prompts', {
      title: 'Prompt Regressão FT25',
      body: 'Gerar módulo padrão.',
      verifierKind: 'command',
      verifierConfig: { steps },
    });
    t.ok('prompt de regressão com 10 checks criado', cp.status === 201 && !!cp.data?.id);
    const cpId = cp.data.id;

    async function runCostSample(suffix) {
      const rr = await api('POST', '/api/runs', {
        promptId: cpId,
        prompt: `Gerar módulo ${suffix}`,
        instances: [{ provider: 'fakecost', model: 'fakecost-1', effort: '', mode: 'pure', skills: [] }],
        settings: { permissions: 'edits', timeoutMin: 2, repeats: 1, schedule: 'parallel', measureQuota: false },
      });
      return waitFor(async () => {
        const g = await api('GET', `/api/runs/${rr.data.id}`);
        const inst = g.data?.instances?.[0];
        return g.data?.finishedAt && inst?.verify?.status === 'done' ? g.data : null;
      }, 15000);
    }

    const base1 = await runCostSample('OK CUSTO=0.05');
    const base2 = await runCostSample('OK CUSTO=0.05');
    t.ok(
      '2 runs baseline concluíram com 10/10 checks e $0,05',
      base1?.instances[0].verify.passed === 10 && base2?.instances[0].verify.passed === 10 && base1.instances[0].costUsd === 0.05
    );

    const degraded = await runCostSample('DEGRADED CUSTO=0.12');
    t.ok(
      '3ª run degradada concluiu com 7/10 checks e $0,12',
      degraded?.instances[0].verify.passed === 7 && degraded.instances[0].costUsd === 0.12,
      JSON.stringify(degraded?.instances?.[0]?.verify)
    );

    const regs = await waitFor(async () => {
      const rg = await api('GET', `/api/runs/${degraded.id}/regressions`);
      const list = rg.data?.regressions || [];
      return list.some((a) => a.metric === 'tests') && list.some((a) => a.metric === 'cost') ? list : null;
    }, 10000);
    t.ok(
      'detecta regressão automática em testes (-30 pp) e custo (+140%)',
      !!regs && regs.some((a) => a.metric === 'tests' && a.payload?.delta === -30) && regs.some((a) => a.metric === 'cost' && a.payload?.deltaPct === 140),
      JSON.stringify(regs)
    );

    // 5. Fixar baseline e reconhecer alerta via API
    const pin = await api('POST', '/api/baselines', { runId: base1.id, instanceId: base1.instances[0].id });
    t.ok('POST /api/baselines fixa baseline corretamente', pin.status === 200 && !!pin.data?.baseline?.id);
    const listB = await api('GET', '/api/baselines');
    t.ok('GET /api/baselines lista baseline fixada', (listB.data?.baselines || []).some((b) => b.id === pin.data.baseline.id));
    const ackRes = await api('POST', `/api/alerts/${regs[0].id}/ack`, {});
    t.ok('POST /api/alerts/:id/ack reconhece alerta', ackRes.status === 200 && ackRes.data?.alert?.acknowledged === true);
  } finally {
    await stopServer(srv);
    await cleanup(app);
    t.end();
  }
})();
