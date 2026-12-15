// FT-07: leitura de cota no início do servidor (sem rodar benchmark), botão "Atualizar" (POST /api/quota/refresh) e a sonda
// do fim do benchmark depois da extração para probeClaudeQuota. NUNCA chama um CLI real: claude, agy e codex são trocados por
// CLIs falsos (scripts/tests/_fake-quota-cli.js) colocados na frente do PATH (addFakeQuotaClis). Antes de subir o servidor o
// teste confere com `where`/`which` que os três nomes resolvem para os falsos; se não resolverem, para sem subir nada.
const { addFakeQuotaClis, api, waitFor, request, origin, sleep, cleanup, makeCopy, startServer, stopServer, checker, fs, path } = require('./_helper');
const { openDb } = require('../../lib/db');
const { createStore } = require('../../lib/store');

const readLines = (f) => { try { return fs.readFileSync(f, 'utf8').split('\n').filter(Boolean); } catch { return []; } };
const quotaLog = (app) => {
  const db = openDb(path.join(app, 'data', 'crucible.db'));
  try { return createStore({ db }).listQuotaLog(1000); } finally { db.close(); }
};
const calls = (logFile, what) => readLines(logFile).filter((l) => l === what).length;
const appendQuota = (app, entry) => {
  const db = openDb(path.join(app, 'data', 'crucible.db'));
  try { createStore({ db }).appendQuota(entry.provider, entry); } finally { db.close(); }
};
const claudeEntry = (atMs, resetsAtSec) => ({ provider: 'claude', at: new Date(atMs).toISOString(), status: 'allowed', windows: { five_hour: { utilization: 0.5, resetsAt: resetsAtSec, status: 'allowed' } } });

(async () => {
  const t = checker('FT-07: cota no início do servidor, botão Atualizar e sonda do fim do benchmark');
  const app = makeCopy();
  const { shimDir, callLog, env, safe, safeDetail } = addFakeQuotaClis(app);
  t.ok('claude, agy e codex resolvem para os CLIs falsos (nenhum CLI real será chamado)', safe, safeDetail);
  if (!safe) { await cleanup(app); await cleanup(shimDir); return t.end(); }

  let s;
  try {
    // 1. Sem leitura anterior: a sonda do Claude roda no início e grava a cota com startup:true. agy e Codex também.
    s = await startServer(app, env({ FAKE_QUOTA_SLEEP: '600' }));
    const q1 = await waitFor(async () => { const q = (await api('GET', '/api/quota')).data; return q.claude && q.antigravity && q.codex && q; }, 20000);
    t.ok('sonda do Claude rodou no início e gravou a cota', q1?.claude?.startup === true && q1.claude.probe === true && q1.claude.windows?.five_hour?.utilization === 0.2, JSON.stringify(q1?.claude));
    t.ok('cota do agy lida no início (startup:true)', q1?.antigravity?.startup === true && q1.antigravity.pools?.['gemini-5h']?.remaining_fraction === 0.7, JSON.stringify(q1?.antigravity)?.slice(0, 160));
    t.ok('cota do Codex lida no início pelo app-server (startup:true)', q1?.codex?.startup === true && q1.codex.windows?.['codex.primary']?.utilization === 0.12 && q1.codex.windows?.['codex.secondary']?.windowMins === 10080 && q1.codex.planType === 'plus', JSON.stringify(q1?.codex));
    const log1 = quotaLog(app);
    t.ok('leituras do início gravadas em data/quota-log.jsonl', ['claude', 'antigravity', 'codex'].every((p) => log1.some((e) => e.provider === p && e.startup === true)), log1.map((e) => e.provider).join(','));
    t.ok('uma única sonda do Claude no início', calls(callLog, 'claude') === 1, String(calls(callLog, 'claude')));
    await sleep(1500); // a cota chega no meio da saída; a sonda só termina quando o CLI falso sai

    // 2. Bot?o/rota manual removida (404) e polling cont?nuo em background (agy e Codex sem rodar benchmark).
    const mr = await request('POST', '/api/quota/refresh', { headers: { 'Content-Type': 'application/json', Origin: origin() } });
    t.ok('POST /api/quota/refresh foi removido (404)', mr.status === 404, `status ${mr.status}`);

    // 3. Sonda do fim do benchmark (onRunFinished > probeClaudeQuota): grava quota.end ("leitura final") e probe.costUsd.
    const beforeRun = calls(callLog, 'claude');
    const cr = await api('POST', '/api/runs', { prompt: 'Faça uma página simples', instances: [{ provider: 'claude', model: 'claude-haiku-5-5', effort: '', mode: 'pure', skills: [] }], settings: { permissions: 'edits', timeoutMin: 2, schedule: 'parallel', repeats: 1 } });
    t.ok('cria benchmark com o Claude falso', cr.status === 200, JSON.stringify(cr.data).slice(0, 200));
    const run = await waitFor(async () => { const x = (await api('GET', `/api/runs/${cr.data.id}`)).data; return x?.probe && x; }, 30000);
    t.ok('sonda do fim gravou quota.end com endSource "leitura final"', run?.quota?.endSource === 'leitura final' && run.quota.end?.windows?.five_hour?.utilization === 0.2, JSON.stringify(run?.quota));
    t.ok('sonda do fim gravou probe.costUsd', run?.probe?.costUsd === 0.01 && !!run.probe.at, JSON.stringify(run?.probe));
    const ri = run?.instances?.[0];
    t.ok('a instância rodou no Claude falso', ri?.status === 'done' && ri.quotaStart?.windows?.five_hour?.utilization === 0.2, `${ri?.status} ${(await api('GET', `/api/runs/${cr.data.id}/${ri?.id}/log`)).data}`.slice(0, 3000));
    t.ok('o benchmark chamou o CLI duas vezes (instância e sonda)', calls(callLog, 'claude') === beforeRun + 2, `${calls(callLog, 'claude') - beforeRun} chamadas`);
    t.ok('a leitura do fim fica no log com runId', quotaLog(app).some((e) => e.provider === 'claude' && e.runId === cr.data.id && e.probe === true));
    await stopServer(s); s = null;

    // 4. Leitura recente (a de cima, há segundos): no início a sonda NÃO roda; agy e Codex rodam (são grátis).
    let n = calls(callLog, 'claude'), nAgy = calls(callLog, 'agy quota'), nCodex = calls(callLog, 'codex app-server');
    s = await startServer(app, env());
    await waitFor(() => calls(callLog, 'agy quota') > nAgy && calls(callLog, 'codex app-server') > nCodex, 15000);
    await sleep(1500);
    t.ok('leitura recente: sem sonda do Claude no início', calls(callLog, 'claude') === n, `${calls(callLog, 'claude') - n} sondas`);
    t.ok('agy e Codex lidos no início mesmo assim', calls(callLog, 'agy quota') > nAgy && calls(callLog, 'codex app-server') > nCodex, readLines(callLog).join(' | '));
    await stopServer(s); s = null;

    // 5. Leitura recente, mas a janela já resetou: a sonda roda.
    appendQuota(app, claudeEntry(Date.now() - 60000, Math.floor(Date.now() / 1000) - 30));
    n = calls(callLog, 'claude');
    s = await startServer(app, env());
    await waitFor(() => calls(callLog, 'claude') > n, 15000);
    t.ok('janela resetada: a sonda roda no início', calls(callLog, 'claude') === n + 1, `${calls(callLog, 'claude') - n} sondas`);
    await waitFor(async () => (await api('GET', '/api/quota')).data.claude?.startup === true, 10000);
    await stopServer(s); s = null;

    // 6. Leitura velha (1 h), mas desligado em data/quota.json: sem sonda.
    appendQuota(app, claudeEntry(Date.now() - 3600000, Math.floor(Date.now() / 1000) + 3600));
    fs.writeFileSync(path.join(app, 'data', 'quota.json'), JSON.stringify({ claudeStartupProbe: false }));
    n = calls(callLog, 'claude'); nAgy = calls(callLog, 'agy quota');
    s = await startServer(app, env());
    await waitFor(() => calls(callLog, 'agy quota') > nAgy, 15000);
    await sleep(1500);
    t.ok('data/quota.json com claudeStartupProbe:false: sem sonda do Claude', calls(callLog, 'claude') === n, `${calls(callLog, 'claude') - n} sondas`);
    await stopServer(s); s = null;

    // 7. Leitura velha, sem data/quota.json, mas CRUCIBLE_STARTUP_QUOTA=0 (o que os testes usam): nenhuma leitura no início.
    fs.rmSync(path.join(app, 'data', 'quota.json'), { force: true });
    const notQuota = (l) => l !== 'agy models' && l !== 'codex models' && !/--version$/.test(l); // versão/modelos do CLI não é leitura de cota
    const total = readLines(callLog).filter(notQuota).length;
    s = await startServer(app, env({ CRUCIBLE_STARTUP_QUOTA: '0' }));
    const codexCfg = await waitFor(async () => {
      const c = (await api('GET', '/api/config')).data;
      const ms = c?.providers?.codex?.models || [];
      return ms.length === 2 && ms[0]?.id === 'gpt-6.3-astra' && c.providers.codex;
    }, 10000);
    t.ok('modelos do Codex descobertos dinamicamente via model/list (sem ocultos e com efforts)',
      codexCfg?.models?.length === 2
      && codexCfg.models[0].id === 'gpt-6.3-astra'
      && codexCfg.models[0].label === 'GPT-6.3-Astra'
      && codexCfg.models[0].efforts?.includes('xhigh')
      && !codexCfg.models.some((m) => m.id === 'gpt-hidden-internal')
      && codexCfg.efforts?.includes('max'),
      JSON.stringify(codexCfg?.models));
    const agyCfg = await waitFor(async () => {
      const c = (await api('GET', '/api/config')).data;
      const ms = c?.providers?.antigravity?.models || [];
      return ms.length === 2 && ms[0]?.id === 'gemini-4-neon' && c.providers.antigravity;
    }, 10000);
    t.ok('modelos do agy descobertos dinamicamente e agrupados sem sufixo de esforço',
      agyCfg?.models?.length === 2
      && agyCfg.models[0].id === 'gemini-4-neon'
      && agyCfg.models[0].label === 'Gemini 4 Neon'
      && JSON.stringify(agyCfg.models[0].efforts) === JSON.stringify(['low', 'medium', 'high', 'xhigh'])
      && agyCfg.models[0].effortInModel === true
      && agyCfg.models[1].id === 'gemini-pro-orchestrator-neon'
      && agyCfg.models[1].effortInModel === false
      && agyCfg.models[1].efforts?.length === 0,
      JSON.stringify(agyCfg?.models));
    await sleep(3000);
    const extra = readLines(callLog).filter(notQuota).slice(total);
    t.ok('CRUCIBLE_STARTUP_QUOTA=0: nenhuma leitura de cota no início', extra.length === 0, extra.join(', '));
  } finally {
    if (s) await stopServer(s);
    await cleanup(app); await cleanup(shimDir);
  }
  t.end();
})();
