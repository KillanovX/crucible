// CR-03: ids de benchmark/instância com "\" ou ".." não podem sair de runs/ (leitura, DELETE e arquivos estáticos).
const { cleanup, state, origin, makeCopy, request, sleep, startServer, stopServer, makeRun, checker, fs, path } = require('./_helper');
const J = () => ({ 'Content-Type': 'application/json', Origin: origin() });
(async () => {
  const t = checker('CR-03 path traversal');
  const app = makeCopy();
  const victim = path.join(app, 'victim-dir');
  fs.mkdirSync(victim, { recursive: true }); fs.writeFileSync(path.join(victim, 'importante.txt'), 'nao apagar');
  // Run.json que um modelo poderia escrever dentro do próprio workspace, com id apontando para fora de runs/.
  const ws = path.join(app, 'runs', 'fake-run', 'inst-x'); fs.mkdirSync(ws, { recursive: true });
  fs.writeFileSync(path.join(ws, 'run.json'), JSON.stringify({ id: '..\\victim-dir', prompt: 'x', createdAt: '2026-01-01T00:00:00Z', instances: [] }));
  makeRun(app, 'fake-run');
  makeRun(app, 'legit-run');
  fs.mkdirSync(path.join(app, 'runs-evil'), { recursive: true }); fs.writeFileSync(path.join(app, 'runs-evil', 'secret.txt'), 'segredo');
  const s = await startServer(app);
  try {
    let r = await request('GET', '/api/runs/fake-run%5Cinst-x');
    t.ok('GET /api/runs/<run>\\<inst> não lê run.json de workspace (404)', r.status === 404, `status ${r.status}`);
    for (const bad of ['fake-run%5Cinst-x', '..%5Cvictim-dir', '%2e%2e', '.']) {
      r = await request('DELETE', `/api/runs/${bad}`, { headers: J() });
      t.ok(`DELETE /api/runs/${bad} é recusado (404)`, r.status === 404, `status ${r.status}`);
    }
    await sleep(1500);
    t.ok('pasta fora de runs/ continua existindo', fs.existsSync(path.join(victim, 'importante.txt')), fs.existsSync(victim) ? '' : 'APAGADA');
    r = await request('GET', '/runs/..%5Cruns-evil%5Csecret.txt');
    t.ok('/runs/..\\runs-evil\\secret.txt (prefixo irmão) não é servido', r.status !== 200 && !/segredo/.test(r.body || ''), `status ${r.status}`);
    r = await request('GET', '/api/runs/legit-run');
    t.ok('benchmark legítimo continua abrindo (200)', r.status === 200, `status ${r.status}`);
    r = await request('DELETE', '/api/runs/legit-run', { headers: J() });
    await sleep(1800);
    t.ok('DELETE legítimo continua funcionando e apaga runs/legit-run', r.status === 200 && !fs.existsSync(path.join(app, 'runs', 'legit-run')), `status ${r.status}`);
  } finally { await stopServer(s); await cleanup(app); }
  t.end();
})();
