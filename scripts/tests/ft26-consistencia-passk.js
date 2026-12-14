// FT-26: Matemática estatística de consistência (pass@k, pass^k, IC Wilson, flakiness) e integração E2E com repetições.
const http = require('http');
const statsLib = require('../../lib/stats');
const { addFakeProvider, api, checker, cleanup, makeCopy, startServer, stopServer, waitFor } = require('./_helper');

const t = checker('FT-26: consistência pass@k, pass^k, IC 95% Wilson e flakiness');

function fetchText(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => resolve({ status: res.statusCode, body }));
    }).on('error', reject);
  });
}

(async () => {
  // 1. Checagens matemáticas exatas em lib/stats.js
  t.ok('passAtK(5, 0, 1) === 0', statsLib.passAtK(5, 0, 1) === 0);
  t.ok('passAtK(5, 5, 1) === 1', statsLib.passAtK(5, 5, 1) === 1);
  const p522 = statsLib.passAtK(5, 2, 2);
  t.ok('passAtK(5, 2, 2) === 0.7', Math.abs(p522 - 0.7) < 1e-9, `got=${p522}`);
  t.ok('passAtK(5, 2, 4) === 1', statsLib.passAtK(5, 2, 4) === 1);
  const pw423 = statsLib.passPowK(4, 2, 3);
  t.ok('passPowK(4, 2, 3) === 0.125', Math.abs(pw423 - 0.125) < 1e-9, `got=${pw423}`);

  const ci = statsLib.wilsonCI(10, 8);
  t.ok('wilsonCI(10, 8) retorna intervalo válido em torno de 0.8', ci.low > 0.45 && ci.low < 0.55 && ci.high > 0.9 && ci.high < 0.98, JSON.stringify(ci));

  const flk = statsLib.analyzeCheckFlakiness([
    { verify: { status: 'done', checks: [{ name: 'Estável', ok: true }, { name: 'Instável', ok: true }] } },
    { verify: { status: 'done', checks: [{ name: 'Estável', ok: true }, { name: 'Instável', ok: false }] } },
    { verify: { status: 'done', checks: [{ name: 'Estável', ok: true }, { name: 'Instável', ok: true }] } },
  ]);
  t.ok(
    'detecta check flaky e ordena checks instáveis no topo',
    flk.length === 2 && flk[0].name === 'Instável' && flk[0].flaky === true && flk[1].name === 'Estável' && flk[1].flaky === false,
    JSON.stringify(flk)
  );

  // 2. Integração E2E com repeats: 3 e /stats.js servido
  const app = makeCopy();
  addFakeProvider(app);
  const srv = await startServer(app);
  try {
    const port = require('./_helper').state.port;
    const statsRes = await fetchText(`http://127.0.0.1:${port}/stats.js`);
    t.ok('GET /stats.js serve o módulo UMD diretamente de lib/stats.js', statsRes.status === 200 && statsRes.body.includes('analyzeRunConsistency'));

    const runRes = await api('POST', '/api/runs', {
      prompt: 'Crie uma calculadora minimalista.',
      instances: [{ provider: 'fake', model: 'fake-1', effort: '', mode: 'pure', skills: [] }],
      settings: { permissions: 'edits', timeoutMin: 2, repeats: 3, schedule: 'parallel', measureQuota: false },
    });
    t.ok('run com repeats=3 criado', runRes.status === 200 && runRes.data?.instances?.length === 3);

    const finished = await waitFor(async () => {
      const r = await api('GET', `/api/runs/${runRes.data.id}`);
      return r.data?.finishedAt && r.data.instances.every((i) => i.status === 'done') ? r.data : null;
    }, 15000);

    const grp = finished?.consistency?.groups?.[0];
    t.ok(
      'GET /api/runs/:id retorna consistency com n=3 e passAt["1"] === 1',
      !!finished?.consistency?.hasRepeats && grp?.n === 3 && grp?.passAt?.['1'] === 1 && grp?.passPow?.['3'] === 1,
      JSON.stringify(finished?.consistency)
    );

    // Suporte ampliado para até 20 repetições
    const run15 = await api('POST', '/api/runs', {
      prompt: 'Teste limite 20',
      instances: [{ provider: 'fake', model: 'fake-1', effort: '', mode: 'pure', skills: [] }],
      settings: { permissions: 'edits', timeoutMin: 2, repeats: 15, schedule: 'sequential', measureQuota: false },
    });
    t.ok('clamp de repeats aceita 15 repetições (teto ampliado para 20)', run15.status === 200 && run15.data?.instances?.length === 15);
    await api('DELETE', `/api/runs/${run15.data.id}`);
  } finally {
    await stopServer(srv);
    await cleanup(app);
    t.end();
  }
})();
