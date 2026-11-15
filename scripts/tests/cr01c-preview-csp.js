// CR-01 (revisão R2-03): a origem de preview deve responder com Content-Security-Policy de sandbox
// (sem allow-same-origin) para isolar instâncias e benchmarks também ao abrir em nova aba.
const http = require('http');
const { cleanup, makeCopy, startServer, stopServer, makeRun, checker, fs, path, freePortNumber } = require('./_helper');

const rawGet = (port, p) => new Promise((resolve) => {
  const r = http.request({ host: '127.0.0.1', port, method: 'GET', path: p }, (res) => {
    let b = '';
    res.on('data', (c) => (b += c));
    res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: b }));
  });
  r.on('error', (e) => resolve({ error: e.code }));
  r.end();
});

const EXPECTED_CSP = 'sandbox allow-scripts allow-forms allow-popups allow-modals';

(async () => {
  const t = checker('CR-01 R2-03: origem de preview envia CSP sandbox');
  const app = makeCopy();
  makeRun(app, 'run-a', { instances: [{ id: 'i1', status: 'done', provider: 'fake', mode: 'pure', skills: [] }] });
  const dir = path.join(app, 'runs', 'run-a', 'i1');
  fs.mkdirSync(path.join(dir, 'sub'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.html'), '<p>preview</p>');
  fs.writeFileSync(path.join(dir, 'sub', 'a.txt'), 'sub-ok');

  const preview = await freePortNumber(4480);
  const s = await startServer(app, { PREVIEW_PORT: String(preview) });
  try {
    let r = await rawGet(preview, '/runs/run-a/i1/index.html');
    let csp = String(r.headers['content-security-policy'] || '');
    t.ok('HTML na origem de preview retorna 200', r.status === 200 && /preview/.test(r.body), `status ${r.status ?? r.error}`);
    t.ok('HTML na origem de preview envia CSP sandbox esperado', csp === EXPECTED_CSP && !/allow-same-origin/.test(csp), `CSP: ${csp || '(ausente)'}`);
    t.ok('HTML na origem de preview mantém X-Content-Type-Options: nosniff', r.headers['x-content-type-options'] === 'nosniff', `nosniff: ${r.headers['x-content-type-options'] || '(ausente)'}`);

    r = await rawGet(preview, '/runs/run-a/i1/sub/a.txt');
    csp = String(r.headers['content-security-policy'] || '');
    t.ok('subarquivo na origem de preview também envia CSP sandbox esperado', r.status === 200 && csp === EXPECTED_CSP, `status ${r.status ?? r.error}, CSP: ${csp || '(ausente)'}`);
  } finally {
    await stopServer(s);
    await cleanup(app);
  }
  t.end();
})();