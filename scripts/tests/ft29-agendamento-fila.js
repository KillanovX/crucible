// FT-29: Agendamento, janela noturna com virada de meia-noite, pausa automática na cota 5h,
// retomada após reset + margem e política missed_policy: 'pause' ao reiniciar.
const fs = require('fs');
const http = require('http');
const path = require('path');
const { openDb } = require('../../lib/db');
const { createStore } = require('../../lib/store');
const { isInsideWindow } = require('../../lib/scheduler');
const { createServer } = require('../../server');
const { addFakeProvider, checker, cleanup, makeCopy, waitFor } = require('./_helper');

function httpJson(baseUrl, method, reqPath, body) {
  return new Promise((resolve, reject) => {
    const u = new URL(reqPath, baseUrl);
    const data = body !== undefined ? JSON.stringify(body) : null;
    const headers = { origin: baseUrl };
    if (data !== null) {
      headers['content-type'] = 'application/json';
      headers['content-length'] = Buffer.byteLength(data);
    }
    const req = http.request(
      { hostname: u.hostname, port: u.port, path: u.pathname + u.search, method, headers },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try { json = JSON.parse(text); } catch {}
          resolve({ status: res.statusCode, data: json, raw: text });
        });
      }
    );
    req.on('error', reject);
    if (data !== null) req.write(data);
    req.end();
  });
}

(async () => {
  const t = checker('FT-29: agendamento noturno e pausa/retomada no reset de cota 5h');

  // 1. Testes unitários de isInsideWindow com virada de meia-noite (23:00..07:00)
  t.ok('janela 23:00..07:00 inclui 23:30', isInsideWindow(new Date(2026, 0, 10, 23, 30), '23:00', '07:00') === true);
  t.ok('janela 23:00..07:00 inclui 02:00', isInsideWindow(new Date(2026, 0, 11, 2, 0), '23:00', '07:00') === true);
  t.ok('janela 23:00..07:00 inclui 06:59', isInsideWindow(new Date(2026, 0, 11, 6, 59), '23:00', '07:00') === true);
  t.ok('janela 23:00..07:00 exclui 07:01', isInsideWindow(new Date(2026, 0, 11, 7, 1), '23:00', '07:00') === false);

  const app = makeCopy();
  addFakeProvider(app);

  // CLI controlado pelo teste: pode emitir cota 0.90 ao concluir o 1º prompt sem sobrescrever com 0.2.
  const quotaTriggerFile = path.join(app, 'ft29-quota-trigger.json');
  const ft29Cli = path.join(app, 'ft29-cli.js');
  fs.writeFileSync(
    ft29Cli,
    `const fs = require('fs');
const crypto = require('crypto');
let prompt = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c) => (prompt += c));
process.stdin.on('end', () => {
  const out = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
  out({ type: 'system', subtype: 'init', session_id: crypto.randomBytes(6).toString('hex'), model: 'fake', mcp_servers: [], skills: [], plugins: [], tools: ['Write'] });
  fs.writeFileSync('index.html', '<!doctype html><pre>' + prompt.slice(0, 80) + '</pre>');
  setTimeout(() => {
    try {
      if (fs.existsSync(${JSON.stringify(quotaTriggerFile)})) {
        const cfg = JSON.parse(fs.readFileSync(${JSON.stringify(quotaTriggerFile)}, 'utf8'));
        if (!cfg.match || prompt.includes(cfg.match)) {
          out({
            type: 'rate_limit_event',
            rate_limit_info: {
              status: 'allowed',
              unifiedWindows: { five_hour: { utilization: cfg.utilization, resetsAt: cfg.resetsAt, status: 'allowed' } },
            },
          });
          fs.rmSync(${JSON.stringify(quotaTriggerFile)}, { force: true });
        }
      }
    } catch {}
    out({ type: 'assistant', message: { id: 'm1', content: [{ type: 'text', text: 'Ok.' }], usage: { input_tokens: 80, output_tokens: 40 } } });
    out({ type: 'result', subtype: 'success', total_cost_usd: 0.01, num_turns: 1, duration_api_ms: 5, usage: { input_tokens: 80, output_tokens: 40 }, result: 'Ok.' });
    process.exit(0);
  }, 30);
});
`
  );
  const provFile = path.join(app, 'providers.json');
  const prov = JSON.parse(fs.readFileSync(provFile, 'utf8'));
  prov.fake.args = [ft29Cli, '-p', '--output-format', 'stream-json', '--verbose'];
  prov.claude = {
    ...prov.fake,
    label: 'Claude',
    models: [{ id: 'fake-1', label: 'Fake Claude' }],
  };
  fs.writeFileSync(provFile, JSON.stringify(prov, null, 2));

  let fakeNow = Date.UTC(2026, 11, 14, 14, 0, 0);
  const dataDir = path.join(app, 'data');
  let srv = createServer({
    rootDir: app,
    resourcesDir: app,
    dataDir,
    port: 0,
    previewPort: 0,
    nowFn: () => fakeNow,
    schedulerIntervalMs: 5000,
    refreshProviderQuota: async () => null,
  });

  try {
    await srv.start();
    const baseUrl = `http://127.0.0.1:${srv.getPort()}`;

    // 2. Agendamento at_time com relógio injetável
    const dueMs = fakeNow + 30 * 60000;
    const createAtRes = await httpJson(baseUrl, 'POST', '/api/schedules', {
      title: 'Execução programada FT-29',
      kind: 'run',
      scheduleKind: 'at_time',
      scheduledAt: new Date(dueMs).toISOString(),
      missedPolicy: 'pause',
      payload: {
        prompt: 'Benchmark programado no horário',
        instances: [{ provider: 'fake', model: 'fake-1', effort: '', mode: 'pure', skills: [] }],
        settings: { permissions: 'edits', timeoutMin: 2, repeats: 1, schedule: 'parallel', measureQuota: false },
      },
    });
    t.ok('POST /api/schedules cria job at_time', createAtRes.status === 201 && createAtRes.data?.id);
    const jobAtId = createAtRes.data.id;

    await srv.tickScheduler();
    const beforeDue = (await httpJson(baseUrl, 'GET', '/api/schedules')).data?.jobs?.find((j) => j.id === jobAtId);
    t.ok('não dispara antes do horário agendado', beforeDue?.status === 'pending' && !beforeDue?.resultRunId, beforeDue?.status);

    // Avança para o instante exato e aguarda conclusão
    fakeNow = dueMs;
    await srv.tickScheduler();
    const doneAtJob = await waitFor(async () => {
      await srv.tickScheduler();
      const j = (await httpJson(baseUrl, 'GET', '/api/schedules')).data?.jobs?.find((x) => x.id === jobAtId);
      return j?.status === 'done' ? j : null;
    }, 15000);
    t.ok('dispara no horário exato e conclui como done', !!doneAtJob && !!doneAtJob.resultRunId);

    // 3. Agendamento on_quota_reset aguarda reset quando cota >= limiar e dispara em T + 1h03m
    const tStart = fakeNow + 60000;
    fakeNow = tStart;
    const resetsAtSec = Math.floor((tStart + 3600000) / 1000); // T + 1h
    const expectedNextMs = resetsAtSec * 1000 + 2 * 60000;

    srv.recordQuota('claude', {
      at: new Date(tStart).toISOString(),
      windows: { five_hour: { utilization: 0.90, resetsAt: resetsAtSec } },
    });
    const resetJobRes = await httpJson(baseUrl, 'POST', '/api/schedules', {
      title: 'Aguardar reset 5h',
      kind: 'run',
      scheduleKind: 'on_quota_reset',
      quotaPolicy: { enabled: true, pauseAtPct: 85, resumeMarginMin: 2 },
      missedPolicy: 'pause',
      payload: {
        prompt: 'Dispara somente após reset 5h',
        instances: [{ provider: 'claude', model: 'fake-1', effort: '', mode: 'pure', skills: [] }],
        settings: { permissions: 'edits', timeoutMin: 2, repeats: 1, schedule: 'parallel', measureQuota: false },
      },
    });
    const resetJobId = resetJobRes.data?.id;
    t.ok(
      'on_quota_reset aguarda em waiting_quota com nextCheckAt = resetsAt + 2m',
      resetJobRes.status === 201 &&
        resetJobRes.data?.status === 'waiting_quota' &&
        Math.abs(Date.parse(resetJobRes.data?.nextCheckAt) - expectedNextMs) < 1000,
      JSON.stringify(resetJobRes.data)
    );

    fakeNow = resetsAtSec * 1000 + 3 * 60000;
    await srv.tickScheduler();
    const doneResetJob = await waitFor(async () => {
      await srv.tickScheduler();
      const j = (await httpJson(baseUrl, 'GET', '/api/schedules')).data?.jobs?.find((x) => x.id === resetJobId);
      return j?.status === 'done' ? j : null;
    }, 15000);
    t.ok('on_quota_reset dispara e conclui automaticamente após reset + margem', !!doneResetJob);

    // 4. Pausa automática no meio de suíte de 2 prompts quando cota atinge 90% e retomada automática após reset
    const promptsRes = await httpJson(baseUrl, 'GET', '/api/prompts');
    const promptIds = (promptsRes.data || []).slice(0, 2).map((p) => p.id);
    t.ok('biblioteca tem ao menos 2 prompts para suíte', promptIds.length === 2);

    const tSuiteStart = fakeNow + 60000;
    fakeNow = tSuiteStart;
    const resetsSuiteSec = Math.floor((tSuiteStart + 3600000) / 1000); // T + 1h
    const expectedSuiteNextMs = resetsSuiteSec * 1000 + 2 * 60000;

    // Cota inicial livre (20%) com janela futura -> suíte inicia prompt 1
    srv.recordQuota('claude', {
      at: new Date(tSuiteStart).toISOString(),
      windows: { five_hour: { utilization: 0.20, resetsAt: resetsSuiteSec } },
    });
    // Quando o 1º prompt finalizar, o fake CLI emite utilization: 0.90 (resetsAt = T + 1h)
    fs.writeFileSync(
      quotaTriggerFile,
      JSON.stringify({ utilization: 0.90, resetsAt: resetsSuiteSec })
    );

    const createSuiteSched = await httpJson(baseUrl, 'POST', '/api/schedules', {
      title: 'Suíte noturna com pausa de cota',
      kind: 'suite',
      scheduleKind: 'at_time',
      scheduledAt: new Date(tSuiteStart).toISOString(),
      quotaPolicy: { enabled: true, pauseAtPct: 85, resumeMarginMin: 2 },
      missedPolicy: 'pause',
      payload: {
        name: 'Suíte FT-29',
        promptIds,
        instances: [{ provider: 'claude', model: 'fake-1', effort: '', mode: 'pure', skills: [] }],
        settings: { permissions: 'edits', timeoutMin: 2, repeats: 1, schedule: 'parallel', measureQuota: false },
      },
    });
    t.ok('suíte agendada criada', createSuiteSched.status === 201 && createSuiteSched.data?.id);
    const suiteJobId = createSuiteSched.data.id;

    // Aguarda prompt 1 terminar e prompt 2 pausar em waiting_quota com nextCheckAt = T + 1h02m
    const waitingJob = await waitFor(async () => {
      const j = (await httpJson(baseUrl, 'GET', '/api/schedules')).data?.jobs?.find((x) => x.id === suiteJobId);
      return j?.status === 'waiting_quota' ? j : null;
    }, 15000);
    t.ok(
      'suíte pausa após 1º prompt em waiting_quota com nextCheckAt = T + 1h02m',
      !!waitingJob &&
        waitingJob.status === 'waiting_quota' &&
        Math.abs(Date.parse(waitingJob.nextCheckAt) - expectedSuiteNextMs) < 1000 &&
        !!waitingJob.resultSuiteId,
      JSON.stringify(waitingJob)
    );

    const midSuite = (await httpJson(baseUrl, 'GET', `/api/suites/${waitingJob.resultSuiteId}`)).data;
    t.ok(
      '2º prompt ficou retido (held) antes do reset',
      midSuite?.runs?.length === 2 && midSuite.runs[1].held === true && midSuite.runs[1].holdReason === 'waiting_quota',
      JSON.stringify(midSuite?.runs?.map((r) => ({ id: r.id, held: r.held, reason: r.holdReason })))
    );

    // Avança o relógio para T + 1h03m -> cota expira / reseta + margem -> 2º prompt retoma e conclui!
    fakeNow = resetsSuiteSec * 1000 + 3 * 60000;
    await srv.tickScheduler();

    const finishedSuiteJob = await waitFor(async () => {
      await srv.tickScheduler();
      const j = (await httpJson(baseUrl, 'GET', '/api/schedules')).data?.jobs?.find((x) => x.id === suiteJobId);
      return j?.status === 'done' ? j : null;
    }, 15000);
    t.ok('retomada automática após reset+margem conclui 2º prompt e suíte', !!finishedSuiteJob);

    // 4. Testar missed_policy: 'pause' ao reiniciar o servidor com horário já vencido
    await srv.close();
    srv = null;

    const db = openDb(path.join(dataDir, 'crucible.db'));
    const store = createStore({ db });
    const overdueJob = store.createScheduledJob({
      title: 'Job perdido desligado',
      kind: 'run',
      scheduleKind: 'at_time',
      scheduledAt: new Date(fakeNow - 10 * 60000).toISOString(),
      missedPolicy: 'pause',
      status: 'pending',
      payload: {
        prompt: 'Não deve disparar sozinho no boot',
        instances: [{ provider: 'fake', model: 'fake-1', effort: '', mode: 'pure', skills: [] }],
      },
    });
    db.close();

    srv = createServer({
      rootDir: app,
      resourcesDir: app,
      dataDir,
      port: 0,
      previewPort: 0,
      nowFn: () => fakeNow,
      schedulerIntervalMs: 5000,
      refreshProviderQuota: async () => null,
    });
    await srv.start();
    const afterBootRes = await httpJson(`http://127.0.0.1:${srv.getPort()}`, 'GET', '/api/schedules');
    const recovered = afterBootRes.data?.jobs?.find((j) => j.id === overdueJob.id);
    t.ok(
      'missed_policy: "pause" recupera job vencido como paused sem disparar',
      recovered?.status === 'paused' && !recovered?.resultRunId,
      JSON.stringify(recovered)
    );
  } finally {
    if (srv) await srv.close();
    await cleanup(app);
    t.end();
  }
})();
