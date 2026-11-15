// CR-04: URL com escape inválido não pode derrubar o servidor.
const { cleanup, makeCopy, request, sleep, startServer, stopServer, checker, fs } = require('./_helper');
(async () => {
  const t = checker('CR-04 URL malformada');
  const app = makeCopy();
  const s = await startServer(app);
  try {
    for (const bad of ['/%E0%A4%A', '/api/runs/%E0%A4%A', '/runs/%']) {
      const r = await request('GET', bad);
      await sleep(300);
      t.ok(`GET ${bad} responde 400 e o servidor continua vivo`, r.status === 400 && s.exited === null, `status ${r.status ?? r.error}, exited=${s.exited}`);
    }
    const r = await request('GET', '/api/cloud/status');
    t.ok('API continua respondendo depois', r.status === 200, `status ${r.status ?? r.error}`);
  } finally { await stopServer(s); await cleanup(app); }
  t.end();
})();
