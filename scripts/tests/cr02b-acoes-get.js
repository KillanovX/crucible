// CR-02 (revisão R1): as ações que alteram estado por instância (cancel, rate, rerun, open) só aceitam POST,
// e a API recusa Sec-Fetch-Site cross-site/same-site (um <img> de qualquer site não envia Origin em GET).
// A ação "open" não é exercitada aqui porque abriria o Explorer; ela passa pela mesma checagem de método.
const { cleanup, makeCopy, request, origin, startServer, stopServer, makeRun, checker, state, fs, path } = require('./_helper');
const { openDb } = require('../../lib/db');
const { createStore } = require('../../lib/store');
(async () => {
  const t = checker('CR-02 R1: ações só por POST e Sec-Fetch-Site');
  const app = makeCopy();
  makeRun(app, 'run-a', { instances: [{ id: 'i1', status: 'done', provider: 'fake', mode: 'pure', skills: [], score: 3 }] });
  const dir = path.join(app, 'runs', 'run-a', 'i1'); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'marcador.txt'), 'vivo'); fs.writeFileSync(path.join(dir, 'index.html'), '<p>ok</p>');
  // Provider falso: se a ação rodasse, nada de CLI real seria usado.
  const pf = path.join(app, 'providers.json'); const prov = JSON.parse(fs.readFileSync(pf, 'utf8'));
  fs.writeFileSync(path.join(app, 'fake-cli.js'), 'process.exit(0);');
  prov.fake = { label: 'Fake', command: process.execPath, shell: false, promptVia: 'stdin', args: [path.join(app, 'fake-cli.js')], models: [], efforts: [] };
  fs.writeFileSync(pf, JSON.stringify(prov));
  const s = await startServer(app);
  const score = () => {
    const db = openDb(path.join(app, 'data', 'crucible.db'));
    try { return createStore({ db }).getRun('run-a')?.instances?.[0]?.score; } finally { db.close(); }
  };
  try {
    let r = await request('GET', '/api/runs/run-a/i1/rerun');
    await new Promise((x) => setTimeout(x, 400));
    t.ok('GET /rerun sem Origin é recusado (405) e o workspace continua intacto', r.status === 405 && fs.existsSync(path.join(dir, 'marcador.txt')), `status ${r.status}, marcador ${fs.existsSync(path.join(dir, 'marcador.txt')) ? 'existe' : 'APAGADO'}`);
    r = await request('GET', '/api/runs/run-a/i1/rate');
    t.ok('GET /rate é recusado (405)', r.status === 405, `status ${r.status}`);
    r = await request('GET', '/api/runs/run-a/i1/cancel');
    t.ok('GET /cancel é recusado (405)', r.status === 405, `status ${r.status}`);
    r = await request('GET', '/api/runs/run-a/i1/cancel', { headers: { 'Sec-Fetch-Site': 'cross-site' } });
    t.ok('GET /cancel com Sec-Fetch-Site cross-site é recusado (403 ou 405)', [403, 405].includes(r.status), `status ${r.status}`);
    r = await request('GET', '/api/config', { headers: { 'Sec-Fetch-Site': 'cross-site' } });
    t.ok('GET /api/config com Sec-Fetch-Site cross-site é recusado (403)', r.status === 403, `status ${r.status}`);
    r = await request('GET', '/api/config', { headers: { 'Sec-Fetch-Site': 'same-site' } });
    t.ok('GET /api/config com Sec-Fetch-Site same-site (outra porta) é recusado (403)', r.status === 403, `status ${r.status}`);
    r = await request('GET', '/api/config', { headers: { 'Sec-Fetch-Site': 'same-origin' } });
    t.ok('GET /api/config same-origin continua funcionando (200)', r.status === 200, `status ${r.status}`);
    r = await request('GET', '/api/config', { headers: { 'Sec-Fetch-Site': 'none' } });
    t.ok('GET /api/config digitado na barra (none) continua funcionando (200)', r.status === 200, `status ${r.status}`);
    r = await request('GET', '/runs/run-a/i1/index.html', { headers: { 'Sec-Fetch-Site': 'cross-site' } });
    t.ok('arquivos de /runs/ (assets de página sandboxada, cross-site) continuam servidos (200)', r.status === 200, `status ${r.status}`);
    const J = { 'Content-Type': 'application/json', Origin: origin() };
    r = await request('POST', '/api/runs/run-a/i1/rate', { headers: { ...J, 'Sec-Fetch-Site': 'same-site' }, body: '{"score":9}' });
    t.ok('POST /rate vindo de outra origem do mesmo site (same-site) é recusado (403)', r.status === 403 && score() === 3, `status ${r.status}`);
    r = await request('POST', '/api/runs/run-a/i1/rate', { headers: { ...J, 'Sec-Fetch-Site': 'same-origin' }, body: '{"score":8}' });
    t.ok('POST /rate legítimo continua funcionando (200)', r.status === 200 && score() === 8, `status ${r.status}, nota ${score()}`);
  } finally { await stopServer(s); await cleanup(app); }
  t.end();
})();
