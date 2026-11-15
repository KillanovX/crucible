// CR-03 (revisão R1): uma junction/symlink dentro do workspace não pode servir arquivos de fora de runs/ (origem principal e de preview).
const http = require('http');
const { cleanup, makeCopy, request, startServer, stopServer, makeRun, checker, state, fs, path, freePortNumber } = require('./_helper');
const rawGet = (port, p) => new Promise((resolve) => {
  const r = http.request({ host: '127.0.0.1', port, method: 'GET', path: p }, (res) => { let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => resolve({ status: res.statusCode, body: b })); });
  r.on('error', (e) => resolve({ error: e.code })); r.end();
});
(async () => {
  const t = checker('CR-03 R1: junction/symlink fora de runs/');
  const app = makeCopy();
  makeRun(app, 'run-a', { instances: [{ id: 'i1', status: 'done', provider: 'fake', mode: 'pure', skills: [] }] });
  const dir = path.join(app, 'runs', 'run-a', 'i1'); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.html'), '<p>legítimo</p>');
  const outside = path.join(app, 'fora-de-runs'); fs.mkdirSync(outside, { recursive: true }); fs.writeFileSync(path.join(outside, 'secret.txt'), 'TOKEN-SECRETO');
  let linked = true;
  try { fs.symlinkSync(outside, path.join(dir, 'junc'), 'junction'); } catch (e) { linked = false; console.log('não consegui criar a junction:', e.message); }
  t.ok('junction criada no workspace', linked);
  const preview = await freePortNumber(4460);
  const s = await startServer(app, { PREVIEW_PORT: String(preview) });
  try {
    let r = await request('GET', '/runs/run-a/i1/junc/secret.txt');
    t.ok('origem principal NÃO serve arquivo de fora de runs/ pela junction', r.status !== 200 && !/TOKEN-SECRETO/.test(r.body || ''), `status ${r.status}`);
    r = await rawGet(preview, '/runs/run-a/i1/junc/secret.txt');
    t.ok('origem de preview NÃO serve arquivo de fora de runs/ pela junction', r.status !== 200 && !/TOKEN-SECRETO/.test(r.body || ''), `status ${r.status ?? r.error}`);
    r = await request('GET', '/runs/run-a/i1/index.html');
    t.ok('arquivo legítimo do workspace continua servido (200)', r.status === 200 && /legítimo/.test(r.body), `status ${r.status}`);
    r = await request('GET', '/runs/run-a/i1/');
    t.ok('pasta com index.html continua servida (200)', r.status === 200, `status ${r.status}`);
  } finally { await stopServer(s); try { fs.rmSync(path.join(dir, 'junc'), { recursive: true, force: false }); } catch {} await cleanup(app); }
  t.end();
})();
