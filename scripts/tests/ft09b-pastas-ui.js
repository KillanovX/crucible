// FT-09b: pastas na lista lateral, pela interface (Edge headless via CDP). Cria pasta, mostra erro de nome repetido, move pelo
// menu "Mover" (teclado) e arrastando, recolhe e lembra o estado, mostra "Rodando" na pasta recolhida, tira da pasta,
// renomeia e exclui a pasta sem apagar benchmarks. Cópia do app na porta >= 4399, CLI falso. MM_SHOTS=<pasta> grava screenshots claro/escuro.
const { addFakeProvider, api, cleanup, makeCopy, startServer, stopServer, makeRun, checker, state, fs, path } = require('./_helper');
const { openBrowser, sleep } = require('./_browser');
(async () => {
  const t = checker('FT-09b: pastas na lista lateral (interface)');
  const app = makeCopy();
  addFakeProvider(app);
  makeRun(app, 'run-a', { createdAt: '2026-11-01T10:00:00.000Z', name: 'Landing de cafeteria' });
  makeRun(app, 'run-b', { createdAt: '2026-11-02T10:00:00.000Z', name: 'API de pedidos' });
  makeRun(app, 'run-c', { createdAt: '2026-11-03T10:00:00.000Z', name: 'Relatório de vendas' });
  const s = await startServer(app); const base = `http://127.0.0.1:${state.port}`;
  const b = await openBrowser();
  const shots = process.env.MM_SHOTS;
  const J = (x) => JSON.stringify(x);
  const until = async (expr, ms = 6000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const v = await b.ev(expr); if (v) return v; await sleep(100); } return null; };
  const key = async (k, code = k, vk = { Enter: 13, Escape: 27, ArrowDown: 40, ArrowUp: 38 }[k] || 0) => {
    await b.send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
    await b.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
  };
  const typeText = (text) => b.send('Input.insertText', { text });
  // Clique real do mouse no centro do elemento (passa pelos handlers de mousedown do ui.js).
  const click = async (sel) => {
    const r = await b.ev(`(() => { const e = document.querySelector(${J(sel)}); if (!e) return null; e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    if (!r) throw new Error(`elemento não encontrado: ${sel}`);
    await b.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: r.x, y: r.y });
    await b.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: r.x, y: r.y, button: 'left', clickCount: 1 });
    await b.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: r.x, y: r.y, button: 'left', clickCount: 1 });
    await sleep(150);
  };
  // Arrastar e soltar com DragEvent sintético (o headless não arrasta com o mouse do CDP sem interceptação).
  const drag = (fromSel, toSel) => b.ev(`(() => {
    const from = document.querySelector(${J(fromSel)}), to = document.querySelector(${J(toSel)});
    if (!from || !to) return 'sem elemento';
    const dt = new DataTransfer();
    const fire = (el, type) => el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt }));
    fire(from, 'dragstart');
    const rootShown = getComputedStyle(document.querySelector('.h-rootdrop')).display !== 'none';
    fire(to, 'dragenter'); fire(to, 'dragover');
    const highlighted = !!document.querySelector('.is-drop');
    fire(to, 'drop'); fire(from, 'dragend');
    return { rootShown, highlighted };
  })()`);
  const folderOf = async (runId) => (await api('GET', '/api/folders')).data.folders.find((f) => f.items.some((it) => it.type === 'run' && it.id === runId))?.name || null;
  const inFolderUi = (runId) => b.ev(`!!document.querySelector('#history .h-folder .h-item[data-key="run:${runId}"]')`);
  let live = null;
  try {
    await b.theme('light');
    await b.go(`${base}/#/history`);
    t.ok('botão "Criar pasta" ao lado do rótulo Benchmarks', (await b.ev(`(() => { const btn = document.querySelector('.side-head #newFolderBtn'); return btn && btn.textContent.trim() === 'Criar pasta' && btn.previousElementSibling.textContent.trim() === 'Benchmarks'; })()`)) === true);
    t.ok('sem pastas, os itens não mostram "Mover"', (await b.ev(`document.querySelectorAll('#history [data-move]').length`)) === 0);

    // ----- criar -----
    await click('#newFolderBtn');
    t.ok('abre o campo de nome com foco', (await b.ev(`document.activeElement?.matches('#history .h-fedit input')`)) === true);
    await typeText('Clientes'); await key('Enter');
    t.ok('cria a pasta e mostra na lista', !!(await until(`[...document.querySelectorAll('#history .h-fname')].some((e) => e.textContent === 'Clientes')`)));
    t.ok('a pasta vem antes dos itens soltos', (await b.ev(`document.querySelector('#history').firstElementChild?.classList.contains('h-folder')`)) === true);
    t.ok('pasta nova vazia mostra o próximo passo', /Arraste um benchmark/.test(await b.ev(`document.querySelector('#history .h-folder .h-empty')?.textContent || ''`)));
    await click('#newFolderBtn');
    await typeText('clientes'); await key('Enter');
    t.ok('nome repetido mostra o erro abaixo do campo (aria-invalid)', !!(await until(`(() => { const i = document.querySelector('#history .h-fedit input'); const e = document.querySelector('#hfeditErr'); return i?.getAttribute('aria-invalid') === 'true' && !e.hidden && /Já existe/.test(e.textContent); })()`)));
    await key('Escape');
    t.ok('Esc cancela e o campo some', !!(await until(`!document.querySelector('#history .h-fedit')`)) && (await api('GET', '/api/folders')).data.folders.length === 1);

    // ----- mover pelo menu (teclado) -----
    await click('#history .h-item[data-key="run:run-a"] [data-move]');
    const menu = await b.ev(`(() => { const m = document.querySelector('.menu-float[role=listbox]'); return m && { focused: document.activeElement === m, opts: [...m.querySelectorAll('[role=option]')].map((o) => o.textContent.trim() + (o.getAttribute('aria-selected') === 'true' ? '*' : '')) }; })()`);
    t.ok('o botão Mover abre um listbox próprio com Sem pasta e as pastas', !!menu && menu.focused && J(menu.opts) === J(['Sem pasta*', 'Clientes']), J(menu));
    t.ok('nenhum <select> nativo na lista lateral', (await b.ev(`document.querySelectorAll('.sidebar select').length`)) === 0);
    if (shots) await b.shot(path.join(shots, 'ft09b-menu-mover-light.png'));
    await key('ArrowDown'); await key('Enter');
    t.ok('ArrowDown + Enter move o benchmark para a pasta', !!(await until(`!!document.querySelector('#history .h-folder .h-item[data-key="run:run-a"]')`)) && (await folderOf('run-a')) === 'Clientes');
    t.ok('o menu fecha depois de escolher', (await b.ev(`!document.querySelector('.menu-float')`)) === true);

    // ----- arrastar e soltar -----
    const d1 = await drag('#history .h-item[data-key="run:run-b"] a', '#history .h-folder .h-frow');
    t.ok('arrastar sobre a pasta destaca o destino', d1?.highlighted === true, J(d1));
    t.ok('arrastar e soltar na pasta move o benchmark', !!(await until(`!!document.querySelector('#history .h-folder .h-item[data-key="run:run-b"]')`)) && (await folderOf('run-b')) === 'Clientes');
    const order = await b.ev(`[...document.querySelectorAll('#history .h-folder .h-item')].map((e) => e.dataset.key).join()`);
    t.ok('dentro da pasta, mais recente primeiro', order === 'run:run-b,run:run-a', order);

    // ----- recolher, lembrar, "Rodando" na pasta recolhida -----
    await click('#history .h-ftoggle');
    t.ok('recolhe a pasta (aria-expanded=false, itens escondidos)', (await b.ev(`(() => { const t = document.querySelector('#history .h-ftoggle'); return t.getAttribute('aria-expanded') === 'false' && document.querySelector('#history .h-fitems').hidden; })()`)) === true);
    t.ok('a contagem aparece na linha da pasta', (await b.ev(`document.querySelector('#history .h-fcount').textContent.trim()`)) === '2');
    const r = (await api('POST', '/api/runs', { prompt: 'Página lenta DORMIR=30000', instances: [{ provider: 'fake', model: 'fake-1', effort: '', mode: 'pure', skills: [] }], settings: { permissions: 'full', timeoutMin: 2, schedule: 'parallel', measureQuota: false, repeats: 1 } })).data;
    live = r;
    await api('POST', '/api/folders/move', { type: 'run', id: r.id, folderId: (await api('GET', '/api/folders')).data.folders[0].id });
    t.ok('benchmark rodando dentro da pasta recolhida: "Rodando" em texto na linha da pasta', !!(await until(`(() => { const e = document.querySelector('#history .h-folder.is-collapsed .h-frun'); return e && getComputedStyle(e).display !== 'none' && e.textContent.trim() === 'Rodando'; })()`, 10000)));
    t.ok('o indicador é só texto (sem bolinha, fundo ou borda)', (await b.ev(`(() => { const e = document.querySelector('#history .h-frun'); const cs = getComputedStyle(e), be = getComputedStyle(e, '::before'); return cs.backgroundColor === 'rgba(0, 0, 0, 0)' && cs.borderStyle === 'none' && (be.content === 'none' || be.content === 'normal'); })()`)) === true);
    if (shots) { await b.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 700, y: 400 }); await sleep(200); await b.shot(path.join(shots, 'ft09b-recolhida-light.png')); await b.theme('dark'); }
    await b.go(`${base}/#/history`);
    t.ok('estado recolhido sobrevive ao recarregar (store)', (await until(`document.querySelector('#history .h-ftoggle')?.getAttribute('aria-expanded') === 'false'`)) === true);
    if (shots) {
      await b.shot(path.join(shots, 'ft09b-recolhida-dark.png'));
      await click('#history .h-frow .h-fname'); await click('#history .h-ftoggle'); // hover na linha recolhida: botão de ações cobre só a contagem
      await b.shot(path.join(shots, 'ft09b-recolhida-hover-dark.png'));
      await b.theme('light'); await b.go(`${base}/#/history`);
    }
    await click('#history .h-ftoggle');
    t.ok('expande de novo', (await b.ev(`document.querySelector('#history .h-ftoggle').getAttribute('aria-expanded')`)) === 'true');

    // ----- DNA: ícones de traço, sem caixa alta, sem sombra fora do overlay -----
    const dna = await b.ev(`(() => {
      const icos = [...document.querySelectorAll('#history .h-fico, #history .h-more svg')];
      const okIco = icos.length > 0 && icos.every((s) => { const cs = getComputedStyle(s); return s.getAttribute('viewBox') === '0 0 16 16' && cs.fill === 'none' && cs.strokeWidth === '1.5px' && s.getBoundingClientRect().width === 16; });
      const els = [...document.querySelectorAll('#history .h-frow, #history .h-ftoggle, #history .h-fname, #history .h-fmeta, #newFolderBtn, #history .h-item')];
      const noCaps = els.every((e) => getComputedStyle(e).textTransform === 'none');
      const noShadow = els.every((e) => getComputedStyle(e).boxShadow === 'none');
      const emoji = /\\p{Extended_Pictographic}/u.test(document.querySelector('.sidebar').textContent);
      return { okIco, noCaps, noShadow, emoji };
    })()`);
    t.ok('ícones de pasta: svg 16x16, traço 1,5px, sem preenchimento', dna?.okIco === true, J(dna));
    t.ok('sem caixa alta e sem sombra nos elementos da pasta', dna?.noCaps === true && dna?.noShadow === true, J(dna));
    t.ok('sem emoji na lateral', dna?.emoji === false);

    // ----- tirar da pasta arrastando para a raiz -----
    const d2 = await drag('#history .h-folder .h-item[data-key="run:run-b"] a', '#history .h-rootdrop');
    t.ok('arrastar um item da pasta mostra a área "Solte aqui"', d2?.rootShown === true, J(d2));
    t.ok('soltar na raiz tira o benchmark da pasta', !!(await until(`!!document.querySelector('#history > .h-item[data-key="run:run-b"]')`)) && (await folderOf('run-b')) === null);

    // ----- renomear pelo menu da pasta -----
    await click('#history [data-folder-menu]');
    const fmenu = await b.ev(`(() => { const m = document.querySelector('.menu-float[role=menu]'); return m && [...m.querySelectorAll('[role=menuitem]')].map((o) => o.textContent.trim()); })()`);
    t.ok('menu da pasta: Renomear e Excluir pasta', J(fmenu) === J(['Renomear', 'Excluir pasta']), J(fmenu));
    t.ok('o menu flutuante fica junto do botão, com largura de menu', (await b.ev(`(() => { const m = document.querySelector('.menu-float').getBoundingClientRect(), a = document.querySelector('#history [data-folder-menu]').getBoundingClientRect(); return getComputedStyle(document.querySelector('.menu-float')).position === 'fixed' && m.width <= 240 && Math.abs(m.top - a.bottom) <= 8 && Math.abs(m.right - a.right) <= 1; })()`)) === true);
    await click('.menu-float [role=menuitem]:first-child');
    t.ok('Renomear abre o campo com o nome atual', (await until(`document.activeElement?.matches('#history .h-fedit input') && document.activeElement.value === 'Clientes'`)) === true);
    await b.ev(`document.activeElement.setSelectionRange(99, 99)`); await typeText(' antigos'); await key('Enter');
    t.ok('renomeia a pasta', !!(await until(`document.querySelector('#history .h-fname')?.textContent === 'Clientes antigos'`)) && (await api('GET', '/api/folders')).data.folders[0].name === 'Clientes antigos');
    t.ok('o foco volta para a pasta', (await b.ev(`document.activeElement?.classList.contains('h-ftoggle')`)) === true);

    if (shots) {
      for (const scheme of ['light', 'dark']) {
        await b.theme(scheme); await b.go(`${base}/#/run/run-a`); await sleep(400);
        await b.shot(path.join(shots, `ft09b-pastas-${scheme}.png`));
        await click('#history .h-item[data-key="run:run-c"] [data-move]');
        await b.shot(path.join(shots, `ft09b-mover-${scheme}.png`));
        await key('Escape');
      }
      await b.theme('light');
    }
    await b.go(`${base}/#/history`);
    await click('#history .h-item[data-key="run:run-c"] [data-move]');
    const opened = await b.ev(`!!document.querySelector('.menu-float')`);
    await key('Escape');
    t.ok('Esc fecha o menu e devolve o foco ao botão', opened && (await b.ev(`!document.querySelector('.menu-float') && document.activeElement?.matches('[data-move="run:run-c"]')`)) === true);

    // ----- excluir a pasta -----
    await b.go(`${base}/#/history`);
    await click('#history [data-folder-menu]');
    await key('ArrowDown'); await key('Enter');
    t.ok('excluir a pasta tira a pasta da lista', !!(await until(`!document.querySelector('#history .h-folder')`)));
    const loose = await b.ev(`[...document.querySelectorAll('#history > .h-item')].map((e) => e.dataset.key)`);
    t.ok('os benchmarks da pasta excluída continuam na lista', ['run:run-a', 'run:run-b', 'run:run-c', `run:${live.id}`].every((k) => loose.includes(k)), J(loose));
    t.ok('nenhum erro de JavaScript', b.errs.length === 0, b.errs[0] ? b.errs[0].split('\n')[0] : '');
  } catch (e) { t.ok('execução sem erro', false, String((e && e.stack) || e)); }
  finally {
    if (live) { for (const i of live.instances || []) await api('POST', `/api/runs/${live.id}/${i.id}/cancel`); await sleep(500); }
    await b.close(); await stopServer(s); await cleanup(app);
  }
  t.end();
})();
