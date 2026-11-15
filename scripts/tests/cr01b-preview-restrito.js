// CR-01 (revisão R1): a origem de preview serve só /runs/<run>/<inst>/<arquivo> de instâncias que existem,
// nunca run.json, logs nem arquivos de outros benchmarks fora desse formato.
const http = require('http');
const { cleanup, makeCopy, startServer, stopServer, makeRun, checker, fs, path, freePortNumber } = require('./_helper');
const rawGet = (port, p) => new Promise((resolve) => {
  const r = http.request({ host: '127.0.0.1', port, method: 'GET', path: p }, (res) => { let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => resolve({ status: res.statusCode, body: b })); });
  r.on('error', (e) => resolve({ error: e.code })); r.end();
});
(async () => {
  const t = checker('CR-01 R1: origem de preview restrita a /runs/<run>/<inst>/');
  const app = makeCopy();
  makeRun(app, 'run-a', { prompt: 'PROMPT-SECRETO', instances: [{ id: 'i1', status: 'done', provider: 'fake', mode: 'pure', skills: [] }] });
  const dir = path.join(app, 'runs', 'run-a', 'i1'); fs.mkdirSync(path.join(dir, 'sub'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.html'), '<p>preview</p>'); fs.writeFileSync(path.join(dir, 'sub', 'a.txt'), 'sub-ok');
  fs.writeFileSync(path.join(app, 'runs', 'run-a', 'logs', 'i1.log'), 'LOG-SECRETO $ claude --model x');
  const preview = await freePortNumber(4470);
  const s = await startServer(app, { PREVIEW_PORT: String(preview) });
  try {
    const get = (p) => rawGet(preview, p);
    let r = await get('/runs/run-a/i1/index.html'); t.ok('arquivo da instância é servido (200)', r.status === 200 && /preview/.test(r.body), `status ${r.status}`);
    r = await get('/runs/run-a/i1/'); t.ok('pasta da instância serve o index.html (200)', r.status === 200, `status ${r.status}`);
    r = await get('/runs/run-a/i1/sub/a.txt'); t.ok('subpasta da instância é servida (200)', r.status === 200 && r.body === 'sub-ok', `status ${r.status}`);
    r = await get('/runs/run-a/run.json'); t.ok('run.json do benchmark NÃO é servido', r.status !== 200 && !/PROMPT-SECRETO/.test(r.body || ''), `status ${r.status}`);
    r = await get('/runs/run-a/logs/i1.log'); t.ok('logs do benchmark NÃO são servidos', r.status !== 200 && !/LOG-SECRETO/.test(r.body || ''), `status ${r.status}`);
    r = await get('/runs/run-a/i1/..%2Frun.json'); t.ok('"..%2Frun.json" a partir da instância NÃO escapa', r.status !== 200 && !/PROMPT-SECRETO/.test(r.body || ''), `status ${r.status}`);
    r = await get('/runs/run-a/i1/%2e%2e/logs/i1.log'); t.ok('"%2e%2e/logs" a partir da instância NÃO escapa', r.status !== 200 && !/LOG-SECRETO/.test(r.body || ''), `status ${r.status}`);
    r = await get('/runs/run-a/nao-existe/index.html'); t.ok('instância que não existe no benchmark dá 404', r.status === 404, `status ${r.status}`);
    r = await get('/runs/nao-existe/i1/index.html'); t.ok('benchmark que não existe dá 404', r.status === 404, `status ${r.status}`);
    r = await get('/runs/'); t.ok('listagem /runs/ NÃO é servida', r.status !== 200, `status ${r.status}`);
    r = await get('/runs/run-a/'); t.ok('/runs/<run>/ NÃO é servido', r.status !== 200, `status ${r.status}`);
  } finally { await stopServer(s); await cleanup(app); }
  t.end();
})();
