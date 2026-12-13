// FT-17: avaliação às cegas oculta custo, cota 5h, cache e ordenação/busca reveladoras por padrão;
// opções de modo cego estrito nas Configurações começam desativadas e ocultam elementos específicos quando ativadas.
const { cleanup, makeCopy, startServer, stopServer, makeRun, checker, state, fs, path } = require('./_helper');
const { openBrowser } = require('./_browser');

const RUN = 'run-cego-estrito';
const INSTS = [
  {
    id: 'claude--opus', group: 'claude--opus', rep: 1, repTotal: 1, status: 'done',
    provider: 'claude', providerLabel: 'Claude Code', model: 'claude-opus-4-6', modelLabel: 'Opus 4.6',
    effort: 'high', mode: 'pure', skills: [], plugins: [], blindOrder: 1, blindLabel: 'Modelo B',
    outputs: [], fileCount: 3, turns: 4, durationMs: 12000, tokensIn: 5000, tokensOut: 1200,
    usage: { cacheRead: 2000, cacheWrite5m: 500, cacheWrite1h: 0, calls: 4 },
    costUsd: 0.42, toolStats: { calls: 7 }, entry: 'index.html', preview: null,
    startedAt: '2026-01-01T10:00:00.000Z',
    quotaStart: { windows: { five_hour: { utilization: 0.1, resetsAt: '2026-01-01T15:00:00.000Z' } } },
    verify: { status: 'done', passed: 4, total: 5 },
    leaks: ['MCP github'],
  },
  {
    id: 'codex--gpt', group: 'codex--gpt', rep: 1, repTotal: 1, status: 'done',
    provider: 'codex', providerLabel: 'Codex CLI', model: 'gpt-5.4', modelLabel: 'GPT-5.4',
    effort: '', mode: 'pure', skills: [], plugins: [], blindOrder: 0, blindLabel: 'Modelo A',
    outputs: [], fileCount: 2, turns: 2, durationMs: 4000, tokensIn: 2000, tokensOut: 600,
    usage: { cacheRead: 0, calls: 2 },
    costEstimate: 0.05, toolStats: { calls: 3 }, entry: 'index.html', preview: null,
    startedAt: '2026-01-01T10:01:00.000Z',
    verify: { status: 'done', passed: 5, total: 5 },
  },
];

(async () => {
  const t = checker('FT-17: modo cego sem vazamento de custo + opções estritas');
  const app = makeCopy();
  makeRun(app, RUN, {
    rules: 'r',
    promptRef: { id: 'p1', title: 'Teste', type: 'web', verify: true },
    settings: { permissions: 'edits', timeoutMin: 1, schedule: 'sequential' },
    quota: { endSource: 'leitura final', end: { windows: { five_hour: { utilization: 0.15, resetsAt: '2026-01-01T15:00:00.000Z' } } } },
    instances: INSTS,
  });
  for (const i of INSTS) {
    const d = path.join(app, 'runs', RUN, i.id);
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, 'index.html'), `<p>${i.blindLabel}</p>\n`);
  }
  const s = await startServer(app);
  const base = `http://127.0.0.1:${state.port}`;
  const b = await openBrowser();
  try {
    // 1. Opções de modo cego estrito começam desativadas em Configurações.
    await b.go(`${base}/#/settings`);
    await b.sleep(300);
    const defs = await b.ev(`({
      time: document.querySelector('#prefBlindHideTime')?.checked,
      tokens: document.querySelector('#prefBlindHideTokens')?.checked,
      activity: document.querySelector('#prefBlindHideActivity')?.checked,
      inspect: document.querySelector('#prefBlindHideInspect')?.checked,
    })`);
    t.ok('opções de modo cego estrito começam desativadas', defs.time === false && defs.tokens === false && defs.activity === false && defs.inspect === false, JSON.stringify(defs));

    // 2. Benchmark identificado: custo, cota, cache e ordenação por custo aparecem normalmente.
    await b.go(`${base}/#/run/${RUN}`);
    await b.sleep(400);
    await b.ev(`(() => { const sel = document.querySelector('#runSort'); sel.value = 'custo'; sel.dispatchEvent(new Event('change')); })()`);
    await b.sleep(150);
    const openState = await b.ev(`({
      cardKeys: [...document.querySelectorAll('#cards .icard:first-child .stats .k')].map((x) => x.textContent),
      sortOpts: [...document.querySelectorAll('#runSort option')].map((o) => o.value),
      sortVal: document.querySelector('#runSort').value,
      costGo: !!document.querySelector('#runTotals [data-go-cost]'),
      tblHeads: [...document.querySelectorAll('#compare thead th')].map((x) => x.textContent.trim()),
    })`);
    t.ok('identificado: cards mostram Custo e sort aceita custo', openState.cardKeys.includes('Custo') && openState.sortOpts.includes('custo') && openState.sortVal === 'custo' && openState.costGo, JSON.stringify(openState));
    t.ok('identificado: tabela mostra Custo, Cache lido e Cota 5h', openState.tblHeads.includes('Custo') && openState.tblHeads.includes('Cache lido') && openState.tblHeads.includes('Cota 5h'), JSON.stringify(openState.tblHeads));

    // 3. Ligar modo às cegas (padrão): esconde custo, cota 5h, cache, sort por custo e bloqueia busca por modelo/harness.
    await b.ev(`document.querySelector('#blindBtn').click()`);
    await b.sleep(300);
    const blindDef = await b.ev(`({
      cardKeys: [...document.querySelectorAll('#cards .icard .stats .k')].map((x) => x.textContent),
      cacheTips: [...document.querySelectorAll('#cards .icard .stats [title*="Inclui cache"]')].length,
      sortOpts: [...document.querySelectorAll('#runSort option')].map((o) => o.value),
      sortVal: document.querySelector('#runSort').value,
      costGo: !!document.querySelector('#runTotals [data-go-cost]'),
      tblHeads: [...document.querySelectorAll('#compare thead th')].map((x) => x.textContent.trim()),
      leakTips: [...document.querySelectorAll('#compare tbody td[title*="MCP"]')].length,
      hasInspect: document.querySelectorAll('#cards [data-act="log"]').length,
    })`);
    t.ok('cego padrão: cards ocultam Custo, Cota 5h e tooltip de cache', !blindDef.cardKeys.includes('Custo') && !blindDef.cardKeys.includes('Cota 5h') && blindDef.cacheTips === 0, JSON.stringify(blindDef));
    t.ok('cego padrão: Tempo, Entrada, Saída, Turnos e Ver log continuam visíveis', blindDef.cardKeys.includes('Tempo') && blindDef.cardKeys.includes('Entrada') && blindDef.cardKeys.includes('Turnos') && blindDef.hasInspect === 2, JSON.stringify(blindDef));
    t.ok('cego padrão: ordenação remove custo e limpa sort ativo; botão data-go-cost some', !blindDef.sortOpts.includes('custo') && blindDef.sortVal === '' && !blindDef.costGo, JSON.stringify(blindDef));
    t.ok('cego padrão: tabela oculta Custo, Custo por teste, Cache lido, Cota 5h e tooltip de leaks', !blindDef.tblHeads.includes('Custo') && !blindDef.tblHeads.includes('Custo por teste') && !blindDef.tblHeads.includes('Cache lido') && !blindDef.tblHeads.includes('Cota 5h') && blindDef.leakTips === 0, JSON.stringify(blindDef));

    // Aba Comparar no modo cego padrão
    await b.ev(`document.querySelector('#runViewSeg button[data-run-view="compare"]').click()`);
    await b.sleep(150);
    const cmpDef = await b.ev(`[...document.querySelectorAll('#compareSide .cmp-kv .k')].map((x) => x.textContent)`);
    t.ok('cego padrão: comparar lado a lado oculta Custo e mantém Tempo/Entrada', !cmpDef.includes('Custo') && cmpDef.includes('Tempo') && cmpDef.includes('Entrada'), JSON.stringify(cmpDef));
    await b.ev(`document.querySelector('#runViewSeg button[data-run-view="cards"]').click()`);

    // Busca no modo cego não pode dar match em nome de modelo ou provider
    await b.ev(`(() => { const i = document.querySelector('#runSearch'); i.value = 'Opus'; i.dispatchEvent(new Event('input')); })()`);
    await b.sleep(150);
    const searchModel = await b.ev(`document.querySelectorAll('#cards .icard').length`);
    await b.ev(`(() => { const i = document.querySelector('#runSearch'); i.value = 'Modelo A'; i.dispatchEvent(new Event('input')); })()`);
    await b.sleep(150);
    const searchBlind = await b.ev(`document.querySelectorAll('#cards .icard').length`);
    await b.ev(`(() => { const i = document.querySelector('#runSearch'); i.value = ''; i.dispatchEvent(new Event('input')); })()`);
    t.ok('cego padrão: busca não vaza nome real do modelo mas encontra Modelo A', searchModel === 0 && searchBlind === 1, `model=${searchModel} blind=${searchBlind}`);

    // 4. Ativar todas as opções de modo cego estrito nas Configurações
    await b.go(`${base}/#/settings`);
    await b.sleep(250);
    await b.ev(`for (const id of ['#prefBlindHideTime', '#prefBlindHideTokens', '#prefBlindHideActivity', '#prefBlindHideInspect']) { const el = document.querySelector(id); el.checked = true; el.dispatchEvent(new Event('change')); }`);
    await b.sleep(150);
    await b.go(`${base}/#/run/${RUN}`);
    await b.sleep(350);
    const strict = await b.ev(`({
      cardKeys: [...document.querySelectorAll('#cards .icard .stats .k')].map((x) => x.textContent),
      sortOpts: [...document.querySelectorAll('#runSort option')].map((o) => o.value),
      tblHeads: [...document.querySelectorAll('#compare thead th')].map((x) => x.textContent.trim()),
      inspectBtns: document.querySelectorAll('#cards [data-act="log"], #cards [data-act="timeline"], #cards [data-act="files"], #cards [data-act="open"]').length,
    })`);
    t.ok('cego estrito: oculta Tempo, Entrada, Saída, Turnos, Arquivos, Ferramentas nos cards',
      ['Tempo', 'Entrada', 'Saída', 'Custo', 'Turnos', 'Arquivos', 'Ferramentas'].every((k) => !strict.cardKeys.includes(k)) && strict.cardKeys.includes('Testes'),
      JSON.stringify(strict.cardKeys));
    t.ok('cego estrito: oculta botões de inspeção (log, linha do tempo, arquivos, pasta)', strict.inspectBtns === 0, JSON.stringify(strict.inspectBtns));
    t.ok('cego estrito: remove tempo, entrada e saída da ordenação', ['tempo', 'custo', 'entrada', 'saida'].every((k) => !strict.sortOpts.includes(k)), JSON.stringify(strict.sortOpts));
    t.ok('cego estrito: oculta colunas extras na tabela', ['Tempo', 'Entrada', 'Saída', 'Custo', 'Turnos', 'Ferramentas', 'Arquivos'].every((k) => !strict.tblHeads.includes(k)), JSON.stringify(strict.tblHeads));

    // 5. Desligar modo às cegas restaura tudo mesmo com opções estritas ligadas
    await b.ev(`document.querySelector('#blindBtn').click()`);
    await b.sleep(250);
    const restored = await b.ev(`({
      cardKeys: [...document.querySelectorAll('#cards .icard:first-child .stats .k')].map((x) => x.textContent),
      inspectBtns: document.querySelectorAll('#cards [data-act="log"]').length,
      sortOpts: [...document.querySelectorAll('#runSort option')].map((o) => o.value),
    })`);
    t.ok('desligar modo às cegas devolve todas as métricas e botões',
      restored.cardKeys.includes('Custo') && restored.cardKeys.includes('Tempo') && restored.cardKeys.includes('Entrada') && restored.inspectBtns === 2 && restored.sortOpts.includes('custo'),
      JSON.stringify(restored));
    t.ok('sem erros de JavaScript', b.errs.length === 0, b.errs[0]);
  } catch (e) {
    t.ok('teste sem exceção', false, e.stack);
  } finally {
    await b.close();
    await stopServer(s);
    await cleanup(app);
  }
  t.end();
})();
