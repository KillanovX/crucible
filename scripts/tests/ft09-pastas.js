// FT-09: pastas da lista lateral (data/folders.json). Criar, renomear, mover, apagar a pasta preservando os benchmarks,
// limpeza ao excluir benchmark/suíte, ids órfãos ao listar, CSRF/Host e nomes ou ids inválidos.
// Cópia do app na porta >= 4399, nunca a 4317. Uso: node scripts/tests/ft09-pastas.js
const { api, cleanup, makeCopy, request, origin, startServer, stopServer, makeRun, checker, state, sleep, fs, path } = require('./_helper');
(async () => {
  const t = checker('FT-09 pastas na lista lateral');
  const app = makeCopy();
  makeRun(app, 'run-a', { createdAt: '2026-11-01T10:00:00.000Z' });
  makeRun(app, 'run-b', { createdAt: '2026-11-02T10:00:00.000Z' });
  makeRun(app, 'run-c', { createdAt: '2026-11-03T10:00:00.000Z' });
  fs.mkdirSync(path.join(app, 'suites'), { recursive: true });
  fs.writeFileSync(path.join(app, 'suites', 'suite-s.json'), JSON.stringify({ id: 'suite-s', name: 'Suíte S', createdAt: '2026-11-04T10:00:00.000Z', runIds: [] }));
  const file = path.join(app, 'data', 'folders.json');
  const onDisk = () => { try { return JSON.parse(fs.readFileSync(file, 'utf8')).folders; } catch { return null; } };
  let s = await startServer(app);
  const J = { 'Content-Type': 'application/json' };
  try {
    let r = await api('GET', '/api/folders');
    t.ok('lista começa vazia', r.status === 200 && Array.isArray(r.data.folders) && r.data.folders.length === 0, JSON.stringify(r.data));

    // ----- criar -----
    r = await api('POST', '/api/folders', { name: '  Clientes   grandes ' });
    const f1 = r.data;
    t.ok('cria pasta (200) com id de 8 hex e nome normalizado', r.status === 200 && /^[a-f0-9]{8}$/.test(f1.id) && f1.name === 'Clientes grandes', JSON.stringify(r.data));
    t.ok('grava em data/folders.json', onDisk()?.some((f) => f.id === f1.id && f.name === 'Clientes grandes'));
    t.ok('nenhum temporário sobra em data/', !fs.readdirSync(path.join(app, 'data')).some((f) => f.endsWith('.tmp')));
    r = await api('POST', '/api/folders', { name: 'Testes' });
    const f2 = r.data;
    t.ok('cria a segunda pasta com ordem maior', r.status === 200 && f2.order > f1.order, JSON.stringify(r.data));
    r = await api('POST', '/api/folders', { name: 'clientes GRANDES' });
    t.ok('nome repetido (sem diferenciar maiúsculas) é recusado (409)', r.status === 409, `status ${r.status}`);

    // ----- nomes e corpos inválidos -----
    for (const [label, body] of [['vazio', { name: '' }], ['só espaços', { name: '   ' }], ['61 caracteres', { name: 'x'.repeat(61) }],
      ['número', { name: 5 }], ['sem nome', {}], ['caractere de controle', { name: 'a\u0000b' }], ['override bidi', { name: 'abc‮def' }], ['corpo em lista', [1, 2]]]) {
      r = await api('POST', '/api/folders', body);
      t.ok(`nome inválido (${label}) é recusado (400)`, r.status === 400 && typeof r.data.error === 'string', `status ${r.status} ${JSON.stringify(r.data)}`);
    }
    r = await request('POST', '/api/folders', { headers: { ...J, Origin: origin() }, body: '{nome: sem aspas' });
    t.ok('JSON malformado é recusado (400)', r.status === 400, `status ${r.status}`);
    r = await api('POST', '/api/folders', { name: 'y'.repeat(60) });
    t.ok('nome com 60 caracteres é aceito', r.status === 200, `status ${r.status}`);
    const f3 = r.data;
    t.ok('só as 3 pastas válidas foram criadas', onDisk()?.length === 3, `${onDisk()?.length}`);

    // ----- renomear -----
    r = await api('POST', `/api/folders/${f2.id}/rename`, { name: 'Testes A/B' });
    t.ok('renomeia (200)', r.status === 200 && r.data.name === 'Testes A/B' && onDisk().find((f) => f.id === f2.id).name === 'Testes A/B', JSON.stringify(r.data));
    r = await api('POST', `/api/folders/${f2.id}/rename`, { name: 'Testes a/b' });
    t.ok('renomear para o próprio nome com outra caixa é aceito', r.status === 200, `status ${r.status}`);
    r = await api('POST', `/api/folders/${f2.id}/rename`, { name: 'Clientes grandes' });
    t.ok('renomear para o nome de outra pasta é recusado (409)', r.status === 409, `status ${r.status}`);
    r = await api('POST', `/api/folders/${f2.id}/rename`, { name: '' });
    t.ok('renomear para vazio é recusado (400) e o nome fica', r.status === 400 && onDisk().find((f) => f.id === f2.id).name === 'Testes a/b', `status ${r.status}`);
    r = await api('POST', '/api/folders/deadbeef/rename', { name: 'X' });
    t.ok('renomear pasta inexistente dá 404', r.status === 404, `status ${r.status}`);
    for (const bad of ['..', '..%2F..%2Fdata', 'ABCDEF12', 'x'.repeat(200)]) {
      r = await api('POST', `/api/folders/${bad}/rename`, { name: 'X' });
      t.ok(`id de pasta inválido (${bad.slice(0, 20)}) é recusado (400/404)`, [400, 404].includes(r.status), `status ${r.status}`);
    }
    r = await api('GET', `/api/folders/${f2.id}/rename`);
    t.ok('GET em /rename é recusado (405)', r.status === 405, `status ${r.status}`);

    // ----- mover -----
    r = await api('POST', '/api/folders/move', { type: 'run', id: 'run-a', folderId: f1.id });
    t.ok('move benchmark para a pasta (200)', r.status === 200 && onDisk().find((f) => f.id === f1.id).items.some((it) => it.type === 'run' && it.id === 'run-a'), JSON.stringify(r.data));
    await api('POST', '/api/folders/move', { type: 'run', id: 'run-b', folderId: f1.id });
    r = await api('POST', '/api/folders/move', { type: 'suite', id: 'suite-s', folderId: f2.id });
    t.ok('move suíte para outra pasta (200)', r.status === 200, `status ${r.status}`);
    r = await api('POST', '/api/folders/move', { type: 'run', id: 'run-a', folderId: f2.id });
    const where = (type, id) => onDisk().filter((f) => f.items.some((it) => it.type === type && it.id === id)).map((f) => f.id);
    t.ok('mover para outra pasta tira da anterior (um item, uma pasta)', r.status === 200 && JSON.stringify(where('run', 'run-a')) === JSON.stringify([f2.id]), JSON.stringify(where('run', 'run-a')));
    r = await api('POST', '/api/folders/move', { type: 'run', id: 'run-a', folderId: null });
    t.ok('mover para a raiz (folderId null) tira de todas as pastas', r.status === 200 && where('run', 'run-a').length === 0, JSON.stringify(where('run', 'run-a')));
    await api('POST', '/api/folders/move', { type: 'run', id: 'run-a', folderId: f2.id });
    for (const [label, body, codes] of [
      ['tipo desconhecido', { type: 'share', id: 'run-a', folderId: f1.id }, [400]],
      ['id com ../', { type: 'run', id: '../../data', folderId: f1.id }, [400]],
      ['id com barra invertida', { type: 'run', id: '..\\..\\x', folderId: f1.id }, [400]],
      ['id ..', { type: 'run', id: '..', folderId: f1.id }, [400]],
      ['id longo', { type: 'run', id: 'a'.repeat(200), folderId: f1.id }, [400]],
      ['id não texto', { type: 'run', id: { x: 1 }, folderId: f1.id }, [400]],
      ['benchmark inexistente', { type: 'run', id: 'nao-existe', folderId: f1.id }, [404]],
      ['suíte com id de benchmark', { type: 'suite', id: 'run-c', folderId: f1.id }, [404]],
      ['pasta com id inválido', { type: 'run', id: 'run-c', folderId: '../x' }, [400]],
      ['pasta inexistente', { type: 'run', id: 'run-c', folderId: 'deadbeef' }, [404]],
    ]) {
      r = await api('POST', '/api/folders/move', body);
      t.ok(`mover com ${label} é recusado (${codes.join('/')})`, codes.includes(r.status), `status ${r.status} ${JSON.stringify(r.data)}`);
    }
    t.ok('nenhum mover inválido alterou o arquivo', where('run', 'run-c').length === 0 && JSON.stringify(where('run', 'run-a')) === JSON.stringify([f2.id]));
    r = await api('GET', '/api/folders/move');
    t.ok('GET em /move é recusado (405)', r.status === 405, `status ${r.status}`);

    // ----- CSRF / Host (mesma proteção das outras rotas POST) -----
    const count = () => onDisk().length;
    const before = count();
    r = await request('POST', '/api/folders', { headers: J, body: '{"name":"csrf1"}' });
    t.ok('POST sem Origin é recusado (403)', r.status === 403 && count() === before, `status ${r.status}`);
    r = await request('POST', '/api/folders', { headers: { ...J, Origin: 'http://evil.example' }, body: '{"name":"csrf2"}' });
    t.ok('POST com Origin de outro site é recusado (403)', r.status === 403 && count() === before, `status ${r.status}`);
    r = await request('POST', '/api/folders', { headers: { 'Content-Type': 'text/plain', Origin: origin() }, body: '{"name":"csrf3"}' });
    t.ok('POST text/plain mesmo com Origin local é recusado (415)', r.status === 415 && count() === before, `status ${r.status}`);
    r = await request('POST', '/api/folders', { headers: { ...J, Origin: origin(), 'Sec-Fetch-Site': 'cross-site' }, body: '{"name":"csrf4"}' });
    t.ok('POST com Sec-Fetch-Site cross-site é recusado (403)', r.status === 403 && count() === before, `status ${r.status}`);
    r = await request('POST', '/api/folders/move', { headers: { ...J, Origin: origin(), 'Sec-Fetch-Site': 'same-site' }, body: JSON.stringify({ type: 'run', id: 'run-c', folderId: f1.id }) });
    t.ok('mover vindo da origem de preview (same-site) é recusado (403)', r.status === 403 && where('run', 'run-c').length === 0, `status ${r.status}`);
    r = await request('DELETE', `/api/folders/${f1.id}`, { headers: J });
    t.ok('DELETE sem Origin é recusado (403) e a pasta fica', r.status === 403 && onDisk().some((f) => f.id === f1.id), `status ${r.status}`);
    r = await request('GET', '/api/folders', { headers: { Host: `evil.example:${state.port}` } });
    t.ok('Host de outro domínio (DNS rebinding) é recusado (403)', r.status === 403, `status ${r.status}`);
    r = await request('POST', `/api/folders/${f2.id}/rename`, { headers: { ...J, Origin: origin().replace('127.0.0.1', 'localhost'), Host: `localhost:${state.port}` }, body: '{"name":"Testes"}' });
    t.ok('POST json da própria origem (localhost) funciona', r.status === 200, `status ${r.status}`);

    // ----- listar ignora órfãos; excluir benchmark/suíte tira da pasta -----
    r = await api('GET', '/api/folders');
    const listed = (id) => r.data.folders.find((f) => f.id === id);
    t.ok('listagem traz as pastas na ordem de criação', r.status === 200 && r.data.folders.map((f) => f.id).join() === [f1.id, f2.id, f3.id].join(), r.data.folders.map((f) => f.name).join(' | '));
    t.ok('listagem traz os itens de cada pasta', listed(f1.id).items.length === 1 && listed(f2.id).items.length === 2, JSON.stringify(r.data.folders.map((f) => f.items)));
    r = await api('DELETE', '/api/runs/run-b');
    t.ok('excluir o benchmark tira o id da pasta', r.status === 200 && where('run', 'run-b').length === 0, JSON.stringify(where('run', 'run-b')));
    r = await api('DELETE', '/api/suites/suite-s');
    t.ok('excluir a suíte tira o id da pasta', r.status === 200 && where('suite', 'suite-s').length === 0, JSON.stringify(where('suite', 'suite-s')));

    // ----- apagar a pasta preserva os benchmarks -----
    await api('POST', '/api/folders/move', { type: 'run', id: 'run-c', folderId: f2.id });
    r = await api('DELETE', `/api/folders/${f2.id}`);
    t.ok('apaga a pasta (200)', r.status === 200 && !onDisk().some((f) => f.id === f2.id), JSON.stringify(r.data));
    const runs = (await api('GET', '/api/runs')).data.map((x) => x.id);
    t.ok('os benchmarks da pasta apagada continuam (API e disco)', runs.includes('run-a') && runs.includes('run-c') && fs.existsSync(path.join(app, 'runs', 'run-a', 'run.json')) && fs.existsSync(path.join(app, 'runs', 'run-c', 'run.json')), runs.join());
    t.ok('os itens da pasta apagada voltam para a raiz (em nenhuma pasta)', where('run', 'run-a').length === 0 && where('run', 'run-c').length === 0);
    r = await api('DELETE', `/api/folders/${f2.id}`);
    t.ok('apagar de novo dá 404', r.status === 404, `status ${r.status}`);

    // ----- reinício: persiste e ignora entradas órfãs ou inválidas do arquivo -----
    await stopServer(s);
    await sleep(1200); // o DELETE do benchmark apaga a pasta dele depois de 800 ms
    const disk = JSON.parse(fs.readFileSync(file, 'utf8'));
    disk.folders[0].items.push({ type: 'run', id: 'sumiu' }, { type: 'run', id: '../../x' }, { type: 'run', id: 'run-a' });
    disk.folders.push({ id: 'zz', name: 'id inválido', items: [] }, { id: 'abcdef01', name: 'Duplica', items: [{ type: 'run', id: 'run-a' }] });
    fs.writeFileSync(file, JSON.stringify(disk));
    s = await startServer(app);
    r = await api('GET', '/api/folders');
    const a = r.data.folders?.find((f) => f.id === f1.id);
    t.ok('pastas persistem depois de reiniciar', r.status === 200 && !!a && a.name === 'Clientes grandes', JSON.stringify(r.data));
    t.ok('ids órfãos e inválidos são ignorados ao listar', !!a && a.items.map((it) => it.id).join() === 'run-a', JSON.stringify(a?.items));
    t.ok('pasta com id inválido é descartada; item repetido fica só na primeira', !r.data.folders.some((f) => f.id === 'zz') && r.data.folders.find((f) => f.id === 'abcdef01')?.items.length === 0, JSON.stringify(r.data.folders));
    fs.writeFileSync(file, '{ quebrado');
    await stopServer(s); s = await startServer(app);
    r = await api('GET', '/api/folders');
    t.ok('arquivo corrompido não derruba o servidor e é guardado à parte', r.status === 200 && r.data.folders.length === 0 && fs.readdirSync(path.join(app, 'data')).some((f) => f.startsWith('folders.json.corrompido-')), JSON.stringify(r.data));
  } catch (e) { t.ok('execução sem erro', false, String((e && e.stack) || e)); }
  finally { await stopServer(s); await cleanup(app); }
  t.end();
})();
