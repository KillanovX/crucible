// CR-02: CSRF e DNS rebinding. Uso: node scripts/tests/cr02-csrf.js   (MM_SRC=<cópia da main> para o "antes")
const { cleanup, state, origin, makeCopy, request, startServer, stopServer, makeRun, checker, fs, path } = require('./_helper');
const { openDb } = require('../../lib/db');
const { createStore } = require('../../lib/store');
(async () => {
  const t = checker('CR-02 CSRF / DNS rebinding');
  const app = makeCopy(); makeRun(app, 'fake-run');
  const s = await startServer(app);
  const name = () => {
    const db = openDb(path.join(app, 'data', 'crucible.db'));
    try { return createStore({ db }).getRun('fake-run')?.name; } finally { db.close(); }
  };
  const J = { 'Content-Type': 'application/json' };
  try {
    let r = await request('POST', '/api/runs/fake-run/rename', { headers: { 'Content-Type': 'text/plain', Origin: 'http://evil.example' }, body: '{"name":"csrf1"}' });
    t.ok('POST text/plain de outra origem é recusado (403/415)', [403, 415].includes(r.status) && name() !== 'csrf1', `status ${r.status}`);
    r = await request('POST', '/api/runs/fake-run/rename', { headers: { ...J, Origin: 'http://evil.example' }, body: '{"name":"csrf2"}' });
    t.ok('POST json com Origin de outro site é recusado (403)', r.status === 403 && name() !== 'csrf2', `status ${r.status}`);
    r = await request('POST', '/api/runs/fake-run/rename', { headers: J, body: '{"name":"csrf3"}' });
    t.ok('POST sem Origin é recusado (403)', r.status === 403 && name() !== 'csrf3', `status ${r.status}`);
    r = await request('POST', '/api/runs/fake-run/rename', { headers: { 'Content-Type': 'text/plain', Origin: origin().replace('127.0.0.1', 'localhost') }, body: '{"name":"csrf4"}' });
    t.ok('POST text/plain mesmo com Origin local é recusado (415)', r.status === 415 && name() !== 'csrf4', `status ${r.status}`);
    r = await request('GET', '/api/cloud/status', { headers: { Host: `evil.example:${state.port}` } });
    t.ok('Host de outro domínio (DNS rebinding) é recusado (403)', r.status === 403, `status ${r.status}`);
    r = await request('GET', '/api/cloud/status', { headers: { Host: `localhost:${state.port}` } });
    t.ok('GET com Host localhost continua funcionando', r.status === 200, `status ${r.status}`);
    r = await request('GET', '/api/cloud/status');
    t.ok('GET com Host 127.0.0.1:4399 continua funcionando', r.status === 200, `status ${r.status}`);
    r = await request('POST', '/api/runs/fake-run/rename', { headers: { ...J, Origin: origin().replace('127.0.0.1', 'localhost'), Host: `localhost:${state.port}` }, body: '{"name":"legit"}' });
    t.ok('POST json da própria origem funciona (200) e grava', r.status === 200 && name() === 'legit', `status ${r.status}`);
    r = await request('POST', '/api/runs/fake-run/rename', { headers: { ...J, Origin: origin() }, body: '{"name":"legit2"}' });
    t.ok('POST json com Origin 127.0.0.1 funciona (200)', r.status === 200 && name() === 'legit2', `status ${r.status}`);
  } finally { await stopServer(s); await cleanup(app); }
  t.end();
})();
