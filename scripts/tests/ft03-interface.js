// FT-03: interface das funções novas em navegador headless, claro e escuro: formulário (suíte, turnos, simultâneas, estimativa),
// benchmark (linha do tempo, comparar código, custo por teste, retomar), histórico (gráfico custo × qualidade) e página da suíte.
// Usa o CLI falso, numa cópia do app (porta >= 4399). MM_SHOTS=<pasta> grava screenshots.
const { addFakeProvider, api, waitFor, cleanup, makeCopy, startServer, stopServer, makeRun, checker, state, fs, path } = require('./_helper');
const { openBrowser } = require('./_browser');
const inst = (model) => ({ provider: 'fake', model, effort: '', mode: 'pure', skills: [] });
const settings = { permissions: 'full', timeoutMin: 2, schedule: 'parallel', measureQuota: false, repeats: 1, maxParallel: 2 };
const finished = (r) => r && r.instances.every((i) => !['queued', 'running'].includes(i.status));

(async () => {
  const t = checker('FT-03: interface das funções novas');
  const app = makeCopy();
  addFakeProvider(app);
  makeRun(app, 'run-int', { rules: 'r', settings: { permissions: 'full', timeoutMin: 2, schedule: 'parallel' },
    instances: [{ id: 'fake--fake-1', group: 'fake--fake-1', rep: 1, repTotal: 1, status: 'interrupted', provider: 'fake', providerLabel: 'Fake CLI', model: 'fake-1', modelLabel: 'Fake 1', effort: '', mode: 'pure', skills: [], blindOrder: 0, blindLabel: 'Modelo A', outputs: [] }] });
  const s = await startServer(app); const base = `http://127.0.0.1:${state.port}`;
  const b = await openBrowser();
  const shots = process.env.MM_SHOTS;
  try {
    // Dados: um benchmark com dois modelos e dois turnos, notas diferentes; uma suíte de dois prompts.
    const r = (await api('POST', '/api/runs', { prompt: 'Faça a página A', followUps: ['Agora mude o título'], instances: [inst('fake-1'), inst('fake-2')], settings })).data;
    const run = await waitFor(async () => { const x = (await api('GET', `/api/runs/${r.id}`)).data; return finished(x) && x; });
    // Conteúdo diferente entre as duas instâncias para o diff.
    fs.appendFileSync(path.join(app, 'runs', r.id, run.instances[1].id, 'index.html'), '<p>só na segunda</p>\n');
    await api('POST', `/api/runs/${r.id}/${run.instances[0].id}/rate`, { score: 8 });
    await api('POST', `/api/runs/${r.id}/${run.instances[1].id}/rate`, { score: 6 });
    const su = (await api('POST', '/api/suites', { promptIds: ['01-pricing-card', '02-landing-page'], instances: [inst('fake-1'), inst('fake-2')], settings, name: 'Suíte de interface' })).data;
    await waitFor(async () => { const d = (await api('GET', `/api/suites/${su.id}`)).data; return d.runs.every((x) => finished({ instances: x.instances })) && d; }, 40000);

    for (const scheme of ['light', 'dark']) {
      await b.theme(scheme);
      // Formulário.
      await b.go(`${base}/#/`);
      // O botão metálico (WebGL) fica visível no cabeçalho desde o carregamento; com renderização por software no headless
      // o init do app pode passar de 1,5s. Espera o formulário ficar pronto (instâncias desenhadas) em vez de um tempo fixo.
      for (let i = 0; i < 50 && !(await b.ev(`document.querySelectorAll('#instances > .inst-row').length > 0`)); i++) await b.sleep(200);
      // Pills de Novo benchmark: 3 abas no topo alinhadas ao botão Rodar benchmark, título abaixo.
      t.ok(`${scheme}: 3 pills no topo alinhadas ao botão Rodar benchmark e título abaixo`, await b.ev(`(() => {
        const brand = document.querySelector('.brand');
        const seg = document.querySelector('#newViewSeg');
        const btn = document.querySelector('#runBtn');
        const h1 = document.querySelector('#newView h1');
        if (!seg || !btn || !h1) return false;
        const labels = [...seg.querySelectorAll('button[data-new-tab]')].map((x) => x.textContent.trim());
        const lr = brand.getBoundingClientRect(), sr = seg.getBoundingClientRect(), br = btn.getBoundingClientRect(), hr = h1.getBoundingClientRect();
        const mid = (r) => r.top + r.height / 2;
        return labels.join('|') === 'Prompt e instâncias|Padronização|Neutralidade'
          && Math.abs(lr.height - sr.height) <= 2 && Math.abs(sr.height - br.height) <= 2
          && Math.abs(mid(lr) - mid(sr)) <= 2 && Math.abs(mid(sr) - mid(br)) <= 2
          && hr.top >= sr.bottom - 2
          && document.querySelector('#newTabMain').getClientRects().length > 0
          && document.querySelector('#newTabStd').getClientRects().length === 0
          && document.querySelector('#newTabNeutral').getClientRects().length === 0;
      })()`));
      await b.ev(`document.querySelector('#newViewSeg button[data-new-tab="std"]').click()`);
      t.ok(`${scheme}: pill Padronização mostra configurações e oculta Prompt`, await b.ev(`document.querySelector('#newTabStd').getClientRects().length > 0 && document.querySelector('#newTabMain').getClientRects().length === 0`));
      t.ok(`${scheme}: limite de simultâneas visível na execução paralela`, await b.ev(`document.querySelector('#maxParallel').getClientRects().length > 0`));
      await b.ev(`(() => { const s = document.querySelector('#schedule'); s.value = 'sequential'; s.dispatchEvent(new Event('change')); })()`);
      t.ok(`${scheme}: limite some na sequencial`, await b.ev(`document.querySelector('#maxParallel').getClientRects().length === 0`));
      await b.ev(`(() => { const s = document.querySelector('#schedule'); s.value = 'parallel'; s.dispatchEvent(new Event('change')); })()`);
      await b.ev(`document.querySelector('#newViewSeg button[data-new-tab="neutral"]').click()`);
      t.ok(`${scheme}: pill Neutralidade mostra painel de neutralidade`, await b.ev(`document.querySelector('#newTabNeutral').getClientRects().length > 0 && document.querySelector('#newTabStd').getClientRects().length === 0`));
      await b.ev(`document.querySelector('#newViewSeg button[data-new-tab="main"]').click()`);
      t.ok(`${scheme}: volta para pill Prompt e instâncias`, await b.ev(`document.querySelector('#newTabMain').getClientRects().length > 0 && document.querySelector('#newTabNeutral').getClientRects().length === 0`));
      await b.ev(`document.querySelector('#addTurnBtn').click()`);
      t.ok(`${scheme}: adicionar turno cria campo rotulado`, await b.ev(`document.querySelector('#followUps label')?.textContent === 'Turno 2'`));
      await b.ev(`(() => { const x = document.querySelector('#suiteToggle'); x.checked = true; x.dispatchEvent(new Event('change')); })()`);
      t.ok(`${scheme}: modo suíte mostra a lista de prompts`, await b.ev(`document.querySelectorAll('#suitePick input').length > 5 && document.querySelector('#prompt').getClientRects().length === 0`));
      t.ok(`${scheme}: botão vira Rodar suíte`, await b.ev(`document.querySelector('#runBtn').textContent === 'Rodar suíte'`));
      await b.ev(`document.querySelector('#suiteVerified').click()`);
      t.ok(`${scheme}: marcar com testes marca só prompts com verificador`, await b.ev(`document.querySelectorAll('#suitePick input:checked').length >= 5`));
      if (shots) await b.shot(path.join(shots, `ft03-form-${scheme}.png`));
      await b.ev(`(() => { const x = document.querySelector('#suiteToggle'); x.checked = false; x.dispatchEvent(new Event('change')); })()`);
      // Estimativa com instância fake e o prompt já rodado.
      await b.ev(`(() => { const r = document.querySelector('.inst-row'); const p = r.querySelector('.f-provider'); p.value = 'fake'; p.dispatchEvent(new Event('change')); document.querySelector('#prompt').value = 'Faça a página A'; document.querySelector('#prompt').dispatchEvent(new Event('input')); })()`);
      await b.sleep(1200);
      const est = await b.ev(`document.querySelector('#estimate').textContent`);
      t.ok(`${scheme}: estimativa de custo aparece`, /Custo estimado ~\$0,0/.test(est || ''), est);
      t.ok(`${scheme}: formulário sem erro de JavaScript`, b.errs.length === 0, b.errs[0]);

      // Benchmark.
      await b.go(`${base}/#/run/${r.id}`);
      t.ok(`${scheme}: cards com linha do tempo e conversa`, await b.ev(`document.querySelectorAll('[data-act="timeline"]').length === 2 && /2 turnos/.test(document.querySelector('#cards').textContent)`));
      t.ok(`${scheme}: turno 2 exibido no prompt enviado`, await b.ev(`/Turno 2/.test(document.querySelector('#runFollowUps').textContent)`));
      t.ok(`${scheme}: tabela com coluna Ferramentas`, await b.ev(`[...document.querySelectorAll('#compare th')].some((th) => th.textContent.trim() === 'Ferramentas')`));
      t.ok(`${scheme}: Rodar de novo vira nova repetição`, await b.ev(`document.querySelectorAll('[data-act="retry"]').length === 2`));
      await b.ev(`document.querySelector('[data-act="timeline"]').click()`);
      await b.sleep(600);
      t.ok(`${scheme}: linha do tempo abre com resumo e passos`, await b.ev(`!document.querySelector('#timelineModal').classList.contains('hidden') && document.querySelectorAll('#timelineBody .tl-ev').length >= 2 && /Turno 2/.test(document.querySelector('#timelineBody').textContent)`));
      if (shots) await b.shot(path.join(shots, `ft03-timeline-${scheme}.png`));
      await b.ev(`document.querySelector('#timelineModal [data-close]').click()`);
      await b.ev(`document.querySelector('#diffBtn').click()`);
      await b.sleep(1200);
      t.ok(`${scheme}: comparar código lista o arquivo diferente`, await b.ev(`/index\\.html/.test(document.querySelector('#diffFiles').textContent) && /\\+/.test(document.querySelector('#diffFiles').textContent)`));
      t.ok(`${scheme}: diff mostra a linha acrescentada`, await b.ev(`[...document.querySelectorAll('#diffView .dl.add')].some((x) => /só na segunda/.test(x.textContent))`));
      if (shots) await b.shot(path.join(shots, `ft03-diff-${scheme}.png`));
      await b.ev(`document.querySelector('#diffModal [data-close]').click()`);
      if (shots) await b.shot(path.join(shots, `ft03-run-${scheme}.png`));
      t.ok(`${scheme}: benchmark sem erro de JavaScript`, b.errs.length === 0, b.errs[0]);

      // Interrompida: aviso e Retomar.
      await b.go(`${base}/#/run/run-int`);
      t.ok(`${scheme}: aviso de interrompidas com botão`, await b.ev(`!document.querySelector('#runNotice').classList.contains('hidden') && !!document.querySelector('#resumeRunBtn') && !!document.querySelector('[data-act="rerun"]')`));

      // Histórico.
      await b.go(`${base}/#/history`);
      await b.ev(`(() => { const s = document.querySelector('#hQualityAxis'); s.value = 'score'; s.dispatchEvent(new Event('input')); })()`);
      await b.sleep(300);
      t.ok(`${scheme}: gráfico custo × nota desenhado`, await b.ev(`document.querySelectorAll('#hScatter circle.pt').length >= 2 && document.querySelectorAll('#hScatter circle.pt.front').length >= 1`));
      const box = await b.ev(`(() => { const c = document.querySelector('#hScatter .hit'); const r = c.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
      await b.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x, y: box.y });
      await b.sleep(200);
      t.ok(`${scheme}: dica ao passar o mouse`, await b.ev(`!!document.querySelector('#hScatter .scatter-tip') && /execuções/.test(document.querySelector('#hScatter .scatter-tip').textContent)`));
      if (shots) await b.shot(path.join(shots, `ft03-history-${scheme}.png`));
      t.ok(`${scheme}: histórico sem erro de JavaScript`, b.errs.length === 0, b.errs[0]);

      // Suíte.
      await b.go(`${base}/#/suite/${su.id}`);
      t.ok(`${scheme}: página da suíte com placar e matriz`, await b.ev(`document.querySelectorAll('#suiteBoard tbody tr').length === 2 && document.querySelectorAll('#suiteMatrix thead th').length === 3 && document.querySelector('#suiteTitle').textContent === 'Suíte de interface'`));
      t.ok(`${scheme}: suíte aparece na barra lateral`, await b.ev(`!!document.querySelector('#history a[data-suite]') && document.querySelector('#history a[data-suite]').classList.contains('active')`));
      if (shots) await b.shot(path.join(shots, `ft03-suite-${scheme}.png`));
      t.ok(`${scheme}: suíte sem erro de JavaScript`, b.errs.length === 0, b.errs[0]);
    }
  } catch (e) { t.ok('execução sem erro', false, String((e && e.stack) || e)); }
  finally { await b.close(); await stopServer(s); await cleanup(app); }
  t.end();
})();
