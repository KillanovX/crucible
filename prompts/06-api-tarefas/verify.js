// Verificação automática: sobe o server.js do workspace numa porta livre e testa a API por HTTP.
const { createKit, assert, eq, startNode, http } = require('../_lib/kit');

(async () => {
  const kit = createKit();
  const NAMES = [
    'Sobe com node server.js e responde GET /health', 'POST /tasks cria com 201, padrões e Location', 'Título é aparado (trim)',
    'Título vazio ou só espaços: 400 com {"error"}', 'Título com mais de 200 caracteres: 400', 'Prioridade inválida ou done não booleano: 400',
    'Corpo que não é JSON (ou não é objeto): 400', 'GET /tasks lista em ordem de id', 'Filtros done, priority e q (combináveis)',
    'GET /tasks/<id>: 200, 404 e /tasks/abc 404', 'PATCH atualiza parcialmente e valida sem alterar', 'DELETE 204 sem corpo, depois 404, ids não reaproveitados',
    'Método não suportado: 405 com Allow', 'Rota desconhecida: 404 em JSON', 'GET /stats com contagens corretas', 'Content-Type JSON em todas as respostas com corpo',
  ];
  if (!kit.exists('server.js')) { kit.failAll(NAMES, 'server.js não encontrado'); return kit.done(); }
  let api;
  try { api = await startNode(kit, 'server.js'); } catch (e) { kit.failAll(NAMES, e.message); return kit.done(); }
  const responses = [];
  const req = async (method, url, body, opts) => { const r = await http(api.base, method, url, body, opts); responses.push({ method, url, r }); return r; };
  const isErr = (r, code) => { eq(r.status, code, 'status'); assert(r.json && typeof r.json.error === 'string' && r.json.error.length, 'corpo sem {"error": "..."}'); };

  await kit.check(NAMES[0], async () => { const r = await req('GET', '/health'); eq(r.status, 200, 'status'); eq(r.json?.status, 'ok', 'status no corpo'); });
  let first;
  await kit.check(NAMES[1], async () => {
    const r = await req('POST', '/tasks', { title: 'Comprar café' });
    eq(r.status, 201, 'status'); first = r.json;
    eq(first?.id, 1, 'id'); eq(first.title, 'Comprar café', 'title'); eq(first.done, false, 'done'); eq(first.priority, 'medium', 'priority');
    assert(typeof first.createdAt === 'string' && new Date(first.createdAt).toISOString() === first.createdAt, `createdAt fora do formato ISO: ${first.createdAt}`);
    eq(r.headers.get('location'), '/tasks/1', 'Location');
  });
  await kit.check(NAMES[2], async () => { const r = await req('POST', '/tasks', { title: '   Revisar contrato  ', priority: 'high', extra: 1 }); eq(r.status, 201, 'status'); eq(r.json?.title, 'Revisar contrato', 'title'); eq(r.json.priority, 'high', 'priority'); eq(r.json.id, 2, 'id'); eq('extra' in r.json, false, 'campo extra ignorado'); });
  await kit.check(NAMES[3], async () => { isErr(await req('POST', '/tasks', { title: '   ' }), 400); isErr(await req('POST', '/tasks', {}), 400); isErr(await req('POST', '/tasks', { title: 42 }), 400); });
  await kit.check(NAMES[4], async () => { isErr(await req('POST', '/tasks', { title: 'x'.repeat(201) }), 400); const ok = await req('POST', '/tasks', { title: 'y'.repeat(200), done: true, priority: 'low' }); eq(ok.status, 201, 'título com 200 caracteres'); eq(ok.json?.id, 3, 'id'); });
  await kit.check(NAMES[5], async () => { isErr(await req('POST', '/tasks', { title: 'a', priority: 'urgent' }), 400); isErr(await req('POST', '/tasks', { title: 'a', done: 'yes' }), 400); });
  await kit.check(NAMES[6], async () => {
    isErr(await req('POST', '/tasks', '{"title": ', { raw: true }), 400);
    isErr(await req('POST', '/tasks', '[1,2]', { raw: true }), 400);
    isErr(await req('POST', '/tasks', '"texto"', { raw: true }), 400);
  });
  await kit.check(NAMES[7], async () => {
    await req('POST', '/tasks', { title: 'Ligar para o banco', priority: 'low' }); // id 4
    const r = await req('GET', '/tasks'); eq(r.status, 200, 'status');
    assert(Array.isArray(r.json), 'a resposta não é um array');
    eq(r.json.map((t) => t.id).join(','), '1,2,3,4', 'ids');
  });
  await kit.check(NAMES[8], async () => {
    const ids = async (q) => { const r = await req('GET', '/tasks' + q); eq(r.status, 200, `status de ${q}`); return r.json.map((t) => t.id).join(','); };
    eq(await ids('?done=true'), '3', 'done=true'); eq(await ids('?done=false'), '1,2,4', 'done=false');
    eq(await ids('?priority=low'), '3,4', 'priority=low'); eq(await ids('?q=CAF'), '1', 'q=CAF');
    eq(await ids('?priority=low&done=false'), '4', 'priority=low&done=false'); eq(await ids('?q=banco&priority=high'), '', 'q=banco&priority=high');
  });
  await kit.check(NAMES[9], async () => {
    const r = await req('GET', '/tasks/2'); eq(r.status, 200, 'status'); eq(r.json?.title, 'Revisar contrato', 'title');
    isErr(await req('GET', '/tasks/999'), 404); isErr(await req('GET', '/tasks/abc'), 404); isErr(await req('GET', '/tasks/0'), 404);
  });
  await kit.check(NAMES[10], async () => {
    const r = await req('PATCH', '/tasks/1', { done: true }); eq(r.status, 200, 'status'); eq(r.json?.done, true, 'done'); eq(r.json.title, 'Comprar café', 'title mantido'); eq(r.json.createdAt, first?.createdAt, 'createdAt mantido');
    isErr(await req('PATCH', '/tasks/1', { title: '  ', priority: 'low' }), 400);
    const after = await req('GET', '/tasks/1'); eq(after.json?.priority, 'medium', 'priority depois de PATCH inválido');
    const t = await req('PATCH', '/tasks/1', { title: ' Comprar café em grão ' }); eq(t.json?.title, 'Comprar café em grão', 'title aparado');
    isErr(await req('PATCH', '/tasks/999', { done: true }), 404);
  });
  await kit.check(NAMES[11], async () => {
    const d = await req('DELETE', '/tasks/4'); eq(d.status, 204, 'status'); eq(d.text, '', 'corpo do 204');
    isErr(await req('GET', '/tasks/4'), 404); isErr(await req('DELETE', '/tasks/4'), 404);
    const n = await req('POST', '/tasks', { title: 'Nova' }); eq(n.json?.id, 5, 'id depois de excluir');
  });
  await kit.check(NAMES[12], async () => {
    const r = await req('PUT', '/tasks', { title: 'x' }); eq(r.status, 405, 'status de PUT /tasks');
    const allow = (r.headers.get('allow') || '').toUpperCase(); assert(allow.includes('GET') && allow.includes('POST'), `Allow: "${allow}"`);
    const r2 = await req('POST', '/tasks/1', { title: 'x' }); eq(r2.status, 405, 'status de POST /tasks/1');
    const allow2 = (r2.headers.get('allow') || '').toUpperCase(); assert(['GET', 'PATCH', 'DELETE'].every((m) => allow2.includes(m)), `Allow: "${allow2}"`);
  });
  await kit.check(NAMES[13], async () => { isErr(await req('GET', '/nao-existe'), 404); isErr(await req('GET', '/tasks/1/extra'), 404); });
  await kit.check(NAMES[14], async () => {
    // Estado: 1 (done, medium), 2 (high), 3 (done, low), 5 (medium)
    const r = await req('GET', '/stats'); eq(r.status, 200, 'status');
    const s = r.json || {};
    eq(s.total, 4, 'total'); eq(s.done, 2, 'done'); eq(s.open, 2, 'open');
    eq(JSON.stringify(s.byPriority), JSON.stringify({ low: 1, medium: 2, high: 1 }), 'byPriority');
  });
  await kit.check(NAMES[15], async () => {
    const bad = responses.filter(({ r }) => r.status !== 204 && !/^application\/json/i.test(r.headers.get('content-type') || ''));
    assert(!bad.length, `${bad.length} respostas sem JSON, ex.: ${bad.slice(0, 2).map((b) => `${b.method} ${b.url} (${b.r.headers.get('content-type') || 'sem Content-Type'})`).join('; ')}`);
    return `${responses.length} respostas conferidas`;
  });
  kit.done();
})();
