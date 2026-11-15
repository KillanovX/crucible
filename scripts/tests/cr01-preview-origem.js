// CR-01 (parte do servidor): HTML gerado pelo modelo não pode rodar na mesma origem da API.
//  1) /runs/* na origem principal sai com Content-Security-Policy: sandbox (sem allow-same-origin);
//  2) existe uma origem separada (outra porta) que serve SÓ /runs/*, sem API, e o /api/config informa o endereço (previewOrigin).
const http = require('http');
const { cleanup, makeCopy, request, origin, startServer, stopServer, makeRun, checker, state, fs, path } = require('./_helper');
const net = require('net');
const freePort = (p) => new Promise((res) => { const s = net.createServer(); s.once('error', () => res(freePort(p + 1))); s.listen(p, '127.0.0.1', () => s.close(() => res(p))); });
const rawGet = (port, p, headers = {}) => new Promise((resolve) => {
  const r = http.request({ host: '127.0.0.1', port, method: 'GET', path: p, headers }, (res) => { let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: b })); });
  r.on('error', (e) => resolve({ error: e.code })); r.end();
});
(async () => {
  const t = checker('CR-01 servidor: sandbox e origem separada para previews');
  const app = makeCopy();
  makeRun(app, 'run-a', { instances: [{ id: 'inst-1', status: 'done', provider: 'fake', mode: 'pure', skills: [] }] });
  const dir = path.join(app, 'runs', 'run-a', 'inst-1'); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.html'), '<h1>gerado</h1><script>fetch("/api/runs",{method:"POST",body:"{}"})</script>');
  const preview = await freePort(4450);
  const s = await startServer(app, { PREVIEW_PORT: String(preview) });
  try {
    let r = await request('GET', '/runs/run-a/inst-1/index.html');
    const csp = String(r.headers['content-security-policy'] || '');
    t.ok('/runs/* na origem principal serve o arquivo (200)', r.status === 200 && /gerado/.test(r.body), `status ${r.status}`);
    t.ok('/runs/* traz CSP "sandbox" sem allow-same-origin', /(^|[\s;])sandbox(\s|;|$)/.test(csp) && !/allow-same-origin/.test(csp), `CSP: ${csp || '(ausente)'}`);
    r = await request('GET', '/');
    t.ok('a interface (/) NÃO recebe sandbox', r.status === 200 && !/sandbox/.test(String(r.headers['content-security-policy'] || '')), `status ${r.status}`);
    r = await request('GET', '/api/config');
    const cfg = r.status === 200 ? JSON.parse(r.body) : {};
    t.ok('/api/config informa previewOrigin em outra porta', cfg.previewOrigin === `http://127.0.0.1:${preview}` && cfg.previewOrigin !== origin(), `previewOrigin: ${cfg.previewOrigin}`);
    r = await rawGet(preview, '/runs/run-a/inst-1/index.html');
    t.ok('a origem de preview serve /runs/* (200)', r.status === 200 && /gerado/.test(r.body || ''), `status ${r.status ?? r.error}`);
    r = await rawGet(preview, '/api/config');
    t.ok('a origem de preview NÃO expõe a API (404)', r.status === 404, `status ${r.status ?? r.error}`);
    r = await rawGet(preview, '/');
    t.ok('a origem de preview NÃO serve a interface (404)', r.status === 404, `status ${r.status ?? r.error}`);
    r = await rawGet(preview, '/runs/run-a/inst-1/index.html', { Host: `evil.example:${preview}` });
    t.ok('a origem de preview recusa Host de outro domínio (403)', r.status === 403, `status ${r.status ?? r.error}`);
    r = await rawGet(preview, '/runs/..%5C..%5Cserver.js');
    t.ok('a origem de preview não sai de runs/ (não devolve server.js)', !/createServer/.test(r.body || '') && r.status !== 200, `status ${r.status ?? r.error}`);
    r = await rawGet(preview, '/%E0%A4%A');
    t.ok('URL malformada na origem de preview responde 400 sem cair', r.status === 400 && s.exited === null, `status ${r.status ?? r.error}`);
    // Uma página da origem de preview tentando mexer na API principal é barrada pelo CR-02 (Origin diferente).
    r = await request('POST', '/api/runs', { headers: { 'Content-Type': 'application/json', Origin: `http://127.0.0.1:${preview}` }, body: '{"prompt":"x","instances":[{}]}' });
    t.ok('a API principal recusa POST vindo da origem de preview (403)', r.status === 403, `status ${r.status}`);
  } finally { await stopServer(s); await cleanup(app); }
  t.end();
})();
