// FT-01: fila com limite de simultâneas, conversa em vários turnos, linha do tempo, nova repetição, retomada de interrompidas,
// suíte de prompts e estimativa. Usa o CLI falso (scripts/tests/_fake-cli.js), numa cópia do app na porta >= 4399. Não gasta cota.
const { addFakeProvider, api, waitFor, cleanup, makeCopy, startServer, stopServer, makeRun, checker, fs, path } = require('./_helper');

const inst = (model = 'fake-1') => ({ provider: 'fake', model, effort: '', mode: 'pure', skills: [] });
const settings = (extra = {}) => ({ permissions: 'full', timeoutMin: 2, schedule: 'parallel', measureQuota: false, repeats: 1, ...extra });
const getRun = async (id) => (await api('GET', `/api/runs/${id}`)).data;
const finished = (r) => r && r.instances.every((i) => !['queued', 'running'].includes(i.status));

(async () => {
  const t = checker('FT-01: fila, turnos, linha do tempo, repetição, retomada, suíte e estimativa');
  const app = makeCopy();
  addFakeProvider(app);
  addFakeProvider(app); // idempotente
  // Benchmark "antigo" com uma instância interrompida (como depois de uma queda do servidor).
  makeRun(app, 'run-int', { rules: 'regras', settings: { permissions: 'full', timeoutMin: 2, schedule: 'parallel' },
    instances: [{ id: 'fake--fake-1', group: 'fake--fake-1', rep: 1, repTotal: 1, status: 'interrupted', provider: 'fake', providerLabel: 'Fake CLI', model: 'fake-1', modelLabel: 'Fake 1', effort: '', mode: 'pure', skills: [], blindOrder: 0, blindLabel: 'Modelo A' }] });
  const s = await startServer(app);
  try {
    // 1. Limite de simultâneas: 3 instâncias, máximo 1 rodando por vez.
    const r1 = await api('POST', '/api/runs', { prompt: 'Faça uma página. DORMIR=400', instances: [inst('fake-1'), inst('fake-2'), inst('fake-1')], settings: settings({ maxParallel: 1 }) });
    t.ok('cria benchmark com limite 1', r1.status === 200, JSON.stringify(r1.data).slice(0, 200));
    let maxRunning = 0;
    const done1 = await waitFor(async () => { const r = await getRun(r1.data.id); maxRunning = Math.max(maxRunning, r.instances.filter((i) => i.status === 'running').length); return finished(r) && r; }, 30000, 50);
    t.ok('limite de simultâneas respeitado', maxRunning === 1, `máximo rodando ao mesmo tempo: ${maxRunning}`);
    t.ok('todas concluídas', done1 && done1.instances.every((i) => i.status === 'done'), done1 && done1.instances.map((i) => i.status).join(','));

    // 2. Conversa em 3 turnos.
    const r2 = await api('POST', '/api/runs', { prompt: 'Turno um', followUps: ['Turno dois', '  ', 'Turno três'], instances: [inst()], settings: settings() });
    t.ok('cria benchmark com turnos seguintes', r2.status === 200 && r2.data.followUps?.length === 2, JSON.stringify(r2.data.followUps));
    const done2 = await waitFor(async () => { const r = await getRun(r2.data.id); return finished(r) && r; });
    const i2 = done2?.instances[0];
    t.ok('conversa concluída', i2?.status === 'done', i2?.status);
    const html = fs.readFileSync(path.join(app, 'runs', r2.data.id, i2.id, 'index.html'), 'utf8');
    t.ok('os três turnos chegaram ao CLI, na mesma sessão', /Turno um/.test(html) && /Turno dois/.test(html) && /Turno três/.test(html), html.replace(/\n/g, ' ').slice(0, 200));
    t.ok('custo somado entre os turnos', Math.abs((i2.costUsd || 0) - 0.03) < 1e-9, String(i2.costUsd));
    t.ok('turnos do agente somados', i2.turns === 6, String(i2.turns));
    t.ok('tokens somados entre os turnos', i2.tokensIn === 660, String(i2.tokensIn));
    t.ok('leitura de cota (rate_limit_event) registrada sem derrubar o parser', i2.quotaStart?.windows?.five_hour?.utilization === 0.2 && i2.quotaLatest, JSON.stringify(i2.quotaStart));
    const log2 = (await api('GET', `/api/runs/${r2.data.id}/${i2.id}/log`)).data;
    t.ok('log marca os turnos', /turno 2 de 3/.test(log2) && /turno 3 de 3/.test(log2) && /--resume/.test(log2));
    const tl = (await api('GET', `/api/runs/${r2.data.id}/${i2.id}/timeline`)).data;
    t.ok('linha do tempo registrada', tl.events?.filter((e) => e.ev === 'start').length === 3 && tl.summary?.byCat?.escrita?.n === 3, JSON.stringify(tl.summary));
    t.ok('resumo da linha do tempo na instância', i2.toolStats?.calls === 3, JSON.stringify(i2.toolStats));

    // 3. Falha no turno 2 encerra a conversa com erro.
    const r3 = await api('POST', '/api/runs', { prompt: 'Começo', followUps: ['FALHAR agora', 'Nunca chega'], instances: [inst()], settings: settings() });
    const done3 = await waitFor(async () => { const r = await getRun(r3.data.id); return finished(r) && r; });
    const h3 = fs.readFileSync(path.join(app, 'runs', r3.data.id, done3.instances[0].id, 'index.html'), 'utf8');
    t.ok('turno que falha encerra com erro e não roda o seguinte', done3.instances[0].status === 'error' && !/Nunca chega/.test(h3), done3.instances[0].status);

    // 4. Ferramenta sem continuação + turnos seguintes: recusado antes de criar.
    const cfgBefore = fs.readdirSync(path.join(app, 'runs')).length;
    const r4 = await api('POST', '/api/runs', { prompt: 'x', followUps: ['y'], instances: [{ provider: 'antigravity-x', model: '', mode: 'pure', skills: [] }], settings: settings() });
    t.ok('ferramenta desconhecida recusada com 400', r4.status === 400, `${r4.status} ${r4.data.error}`);
    t.ok('nenhuma pasta órfã criada', fs.readdirSync(path.join(app, 'runs')).length === cfgBefore);

    // 5. Rodar de novo = nova repetição; a anterior fica.
    const src = done1.instances[0];
    const rr = await api('POST', `/api/runs/${r1.data.id}/${src.id}/retry`);
    t.ok('retry aceito', rr.status === 200 && /-r2$/.test(rr.data.id), JSON.stringify(rr.data));
    const done5 = await waitFor(async () => { const r = await getRun(r1.data.id); return finished(r) && r.instances.length === 4 && r; });
    const g = done5.instances.filter((i) => (i.group || i.id) === (src.group || src.id));
    t.ok('execução anterior preservada e nova concluída', g.length === 2 && g.every((i) => i.status === 'done') && g.every((i) => i.repTotal === 2), g.map((i) => `${i.id}:${i.status}:${i.repTotal}`).join(' '));
    t.ok('pasta da execução anterior intacta', fs.existsSync(path.join(app, 'runs', r1.data.id, src.id, 'index.html')));
    t.ok('nova repetição logo depois da original', done5.instances.findIndex((i) => i.id === rr.data.id) === done5.instances.findIndex((i) => i.id === src.id) + 1);

    // 5b. Pacote cego em zip: chaves por letra, sem votação (o zip abre offline).
    const sh = await api('POST', `/api/runs/${r1.data.id}/share`, { blind: true, publish: false, voting: true });
    t.ok('pacote zip gerado', sh.status === 200 && !!sh.data.file && fs.existsSync(path.join(app, 'shares', sh.data.file)), JSON.stringify(sh.data).slice(0, 200));
    if (sh.status === 200) {
      const dataJs = fs.readFileSync(path.join(app, 'shares', sh.data.folder, 'data.js'), 'utf8');
      const pkg = JSON.parse(dataJs.replace(/^window\.MM_SHARE = /, '').replace(/;\s*$/, ''));
      t.ok('zip sem votação e com chaves modelo-a..d', pkg.voting === false && pkg.items.map((i) => i.key).sort().join() === 'modelo-a,modelo-b,modelo-c,modelo-d', pkg.items.map((i) => i.key).join());
    }

    // 6. Retomar interrompidas (benchmark criado antes de o servidor subir).
    const res6 = await api('POST', '/api/runs/run-int/resume');
    t.ok('retomar aceito', res6.status === 200 && res6.data.count === 1, JSON.stringify(res6.data));
    const done6 = await waitFor(async () => { const r = await getRun('run-int'); return finished(r) && r; });
    t.ok('interrompida retomada e concluída', done6?.instances[0].status === 'done', done6?.instances[0].status);

    // 7. Suíte: dois prompts da biblioteca (sem verificador), um benchmark depois do outro.
    const su = await api('POST', '/api/suites', { promptIds: ['01-pricing-card', '02-landing-page'], instances: [inst('fake-1'), inst('fake-2')], settings: settings(), name: 'Suíte teste' });
    t.ok('suíte criada', su.status === 200 && su.data.runIds?.length === 2, JSON.stringify(su.data).slice(0, 200));
    const sd = await waitFor(async () => { const d = (await api('GET', `/api/suites/${su.data.id}`)).data; return d.runs.every((r) => r.instances.every((i) => i.status === 'done')) && d; }, 40000);
    t.ok('todos os benchmarks da suíte concluídos', !!sd);
    if (sd) {
      const [a, b] = sd.runs.map((r) => r.id);
      const ra = await getRun(a), rb = await getRun(b);
      const endA = Math.max(...ra.instances.map((i) => Date.parse(i.endedAt)));
      const startB = Math.min(...rb.instances.map((i) => Date.parse(i.startedAt)));
      t.ok('o segundo prompt só começou depois do primeiro', startB >= endA, `${startB - endA} ms`);
      t.ok('slot da configuração igual nos dois benchmarks', JSON.stringify(ra.instances.map((i) => i.slot).sort()) === JSON.stringify(rb.instances.map((i) => i.slot).sort()));
    }
    const sl = (await api('GET', '/api/suites')).data;
    t.ok('lista de suítes', sl.length === 1 && sl[0].finished === 2, JSON.stringify(sl));

    // 8. Estimativa: custo médio do histórico da mesma configuração.
    const est = (await api('POST', '/api/estimate', { promptId: '01-pricing-card', instances: [inst('fake-1')], repeats: 2 })).data;
    t.ok('estimativa usa o histórico do mesmo prompt', est.instances[0].basis === 'prompt' && Math.abs(est.totalCost - 0.02) < 1e-9, JSON.stringify(est));
    const est2 = (await api('POST', '/api/estimate', { prompt: 'nunca rodado', instances: [{ provider: 'claude', model: 'claude-opus-5-5', effort: 'high', mode: 'pure' }] })).data;
    t.ok('sem histórico: custo desconhecido', est2.missing === 1 && est2.totalCost === null, JSON.stringify(est2));
  } catch (e) { t.ok('execução sem erro', false, String((e && e.stack) || e)); }
  finally { await stopServer(s); await cleanup(app); }
  t.end();
})();
