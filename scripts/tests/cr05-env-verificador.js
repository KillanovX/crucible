// CR-05 (parte mínima): o verificador (que executa código gerado pelo modelo) não pode herdar segredos do ambiente do servidor.
// Usa um verify.js de teste que só relata as variáveis de ambiente que enxerga. Nenhum CLI real.
const { cleanup, makeCopy, request, origin, sleep, startServer, stopServer, makeRun, checker, fs, path } = require('./_helper');
(async () => {
  const t = checker('CR-05 ambiente do verificador');
  const app = makeCopy();
  const run = makeRun(app, 'run-v', {
    promptRef: { id: 'p1', verify: true },
    instances: [{ id: 'i1', provider: 'fake', mode: 'pure', status: 'done', skills: [] }],
  });
  fs.mkdirSync(path.join(app, 'runs', 'run-v', 'i1'), { recursive: true });
  const snap = path.join(app, 'data', 'verify', 'run-v', 'p1'); fs.mkdirSync(snap, { recursive: true });
  fs.writeFileSync(path.join(snap, 'verify.js'), [
    "const e = process.env;",
    "const leaked = Object.keys(e).filter((k) => /TOKEN|SECRET|API_KEY|PASSWORD/i.test(k) || k === 'MM_TEST_SEGREDO');",
    "const need = ['PATH', 'SystemRoot', 'TEMP'].filter((k) => !(k in e) && !(k.toUpperCase() in e) && process.platform === 'win32');",
    "console.log(JSON.stringify({ checks: [",
    "  { name: 'sem segredos no ambiente', ok: leaked.length === 0, detail: leaked.join(',') },",
    "  { name: 'variáveis necessárias presentes', ok: need.length === 0, detail: need.join(',') },",
    "  { name: 'PATH presente (para achar node/ffmpeg/browser)', ok: !!(e.PATH || e.Path) },",
    "] }));",
  ].join('\n'));
  const s = await startServer(app, { CLOUDFLARE_API_TOKEN: 'segredo-cf', ANTHROPIC_API_KEY: 'segredo-an', MM_TEST_SEGREDO: 'x', GITHUB_TOKEN: 'gh' });
  try {
    const J = { 'Content-Type': 'application/json', Origin: origin() };
    const r = await request('POST', '/api/runs/run-v/i1/verify', { headers: J });
    t.ok('verificação iniciada (200)', r.status === 200, `status ${r.status}`);
    let v = null;
    for (let i = 0; i < 60; i++) {
      await sleep(300);
      const g = JSON.parse((await request('GET', '/api/runs/run-v')).body);
      v = g.instances[0].verify;
      if (v && v.status !== 'running') break;
    }
    t.ok('verificador terminou com resultado', v && v.status === 'done', JSON.stringify(v).slice(0, 200));
    const byName = Object.fromEntries((v?.checks || []).map((c) => [c.name, c]));
    const c1 = byName['sem segredos no ambiente'];
    t.ok('o verificador NÃO enxerga CLOUDFLARE_API_TOKEN, ANTHROPIC_API_KEY, GITHUB_TOKEN nem variáveis de segredo', c1 && c1.ok, c1 ? `vazou: ${c1.detail || '(nada)'}` : 'sem resultado');
    t.ok('as variáveis necessárias continuam presentes', byName['variáveis necessárias presentes']?.ok && byName['PATH presente (para achar node/ffmpeg/browser)']?.ok);
  } finally { await stopServer(s); await cleanup(app); }
  t.end();
})();
