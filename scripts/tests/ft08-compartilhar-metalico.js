// FT-08: botão Compartilhar da tela do benchmark. Enquanto alguma instância está na fila/rodando fica visível,
// cinza, desativado e sem o shader metálico; quando todas terminam vira o botão metálico (WebGL2) e abre o modal.
// A troca acontece ao vivo, ao navegar entre benchmarks e no caminho de volta das Configurações (reopenShare).
// Usa CLI falso numa cópia isolada do app (porta >= 4399). MM_SHOTS=<pasta> grava screenshots.
const { addFakeProvider, api, waitFor, cleanup, makeCopy, startServer, stopServer, checker, state, path } = require('./_helper');
const { openBrowser } = require('./_browser');

const inst = (model) => ({ provider: 'fake', model, effort: '', mode: 'pure', skills: [] });
const finished = (r) => r && r.instances.every((i) => !['queued', 'running'].includes(i.status));
const SETTINGS = { permissions: 'full', timeoutMin: 2, schedule: 'parallel', measureQuota: false, repeats: 1, maxParallel: 0 };

// Estado do botão lido na página.
const READ = `(() => {
  const b = document.querySelector('#shareBtn');
  const view = document.querySelector('#runView');
  const wrap = b.closest('.metallic-btn');
  const canvas = wrap?.querySelector('.metallic-canvas-host canvas');
  const cs = getComputedStyle(b), root = getComputedStyle(document.documentElement);
  const rgb = (v) => { const d = document.createElement('span'); d.style.color = v; document.body.appendChild(d); const c = getComputedStyle(d).color; d.remove(); return c; };
  return {
    disabled: b.disabled,
    ariaDisabled: b.getAttribute('aria-disabled'),
    title: b.getAttribute('title'),
    metallicClass: b.classList.contains('is-metallic'),
    wrapped: !!wrap,
    parentIsTopbar: b.parentElement?.classList.contains('run-topbar-right'),
    canvas: !!canvas, cw: canvas?.width || 0, ch: canvas?.height || 0,
    wrapsInView: view.querySelectorAll('.metallic-btn').length,
    canvasesInView: view.querySelectorAll('.metallic-canvas-host canvas').length,
    bgImage: cs.backgroundImage,
    bg: cs.backgroundColor, color: cs.color,
    fieldDisabled: rgb(root.getPropertyValue('--field-disabled').trim()),
    textMuted: rgb(root.getPropertyValue('--text-muted').trim()),
    height: Math.round(b.getBoundingClientRect().height),
    topbarH: parseInt(root.getPropertyValue('--topbar-h'), 10) || 44,
    modalOpen: !document.querySelector('#shareModal').classList.contains('hidden'),
  };
})()`;

(async () => {
  const t = checker('FT-08: Compartilhar desativado durante a execução e metálico ao terminar');
  const app = makeCopy();
  addFakeProvider(app);
  const s = await startServer(app);
  const base = `http://127.0.0.1:${state.port}`;
  const b = await openBrowser();
  const shots = process.env.MM_SHOTS;
  const shot = async (name) => { if (shots) await b.shot(path.join(shots, `ft08-${name}.png`)); };
  const read = () => b.ev(READ);
  // Clique real do mouse (CDP) no centro do botão.
  const mouseClick = async () => {
    const p = await b.ev(`(() => { const r = document.querySelector('#shareBtn').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    await b.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y });
    await b.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', clickCount: 1 });
    await b.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', clickCount: 1 });
    await b.sleep(400);
  };
  const closeModal = () => b.ev(`document.querySelector('#shareModal [data-dialog-close]').click()`);
  const checkDisabled = (tag, st) => {
    t.ok(`${tag}: Compartilhar visível e desativado (disabled + aria-disabled)`, st.disabled === true && st.ariaDisabled === 'true', JSON.stringify({ d: st.disabled, a: st.ariaDisabled }));
    t.ok(`${tag}: title explica quando fica disponível`, st.title === 'Disponível quando todas as instâncias terminarem', st.title);
    t.ok(`${tag}: sem efeito metálico (sem wrap, sem canvas WebGL)`, !st.metallicClass && !st.wrapped && st.parentIsTopbar && st.canvasesInView === 0 && st.wrapsInView === 0, JSON.stringify(st));
    t.ok(`${tag}: visual cinza do desativado (--field-disabled / --text-muted, sem gradiente)`, st.bg === st.fieldDisabled && st.color === st.textMuted && st.bgImage === 'none', `${st.bg} vs ${st.fieldDisabled}; ${st.color} vs ${st.textMuted}`);
  };
  const checkMetallic = (tag, st) => {
    t.ok(`${tag}: Compartilhar ativo (sem disabled, aria-disabled e title)`, st.disabled === false && st.ariaDisabled === null && st.title === null, JSON.stringify({ d: st.disabled, a: st.ariaDisabled, t: st.title }));
    t.ok(`${tag}: botão metálico com canvas WebGL2 desenhado`, st.metallicClass && st.wrapped && st.canvas && st.cw > 0 && st.ch > 0, JSON.stringify(st));
    t.ok(`${tag}: só um shader metálico na tela do benchmark`, st.wrapsInView === 1 && st.canvasesInView === 1, `wraps=${st.wrapsInView} canvases=${st.canvasesInView}`);
  };

  try {
    await b.go(`${base}/#/settings`); // origem carregada antes de gravar tema no localStorage

    // 1. Benchmark rodando: botão cinza nos dois temas.
    const live = (await api('POST', '/api/runs', { prompt: 'Página teste DORMIR=9000', instances: [inst('fake-1')], settings: SETTINGS })).data;
    await waitFor(async () => (await api('GET', `/api/runs/${live.id}`)).data.instances[0].status === 'running', 10000);
    for (const scheme of ['light', 'dark']) {
      await b.theme(scheme);
      await b.go(`${base}/#/run/${live.id}`);
      // A cor do botão tem transição de 140ms; espera assentar antes de medir.
      const st = (await waitFor(async () => { const x = await read(); return x.disabled && x.bg === x.fieldDisabled && x; }, 3000)) || (await read());
      checkDisabled(`${scheme}, rodando`, st);
      t.ok(`${scheme}, rodando: mesma altura do botão metálico (barra não pula)`, st.height === st.topbarH, `altura=${st.height} topbar=${st.topbarH}`);
      await shot(`rodando-${scheme}`);
      await mouseClick();
      await b.ev(`document.querySelector('#shareBtn').click()`);
      await b.sleep(200);
      t.ok(`${scheme}, rodando: clique (mouse e .click()) não abre o modal`, (await read()).modalOpen === false);
      t.ok(`${scheme}, rodando: sem erro de JS`, b.errs.length === 0, b.errs[0]);
    }

    // 2. Com a tela aberta (escuro), a última instância termina: vira metálico ao vivo, sem recarregar.
    await b.ev(`window.__marker = 1`);
    await waitFor(async () => finished((await api('GET', `/api/runs/${live.id}`)).data), 20000);
    const metal = await waitFor(async () => { const st = await read(); return st.metallicClass && st.canvas && st.cw > 0 && st; }, 5000);
    t.ok('dark: troca ao vivo sem recarregar a página', (await b.ev(`window.__marker`)) === 1);
    checkMetallic('dark, ao vivo', metal || (await read()));
    await b.sleep(300);
    await shot('concluido-dark');
    await mouseClick();
    t.ok('dark: clique do mouse no botão metálico abre o modal', (await read()).modalOpen === true);
    await shot('modal-dark');
    await closeModal();

    await b.theme('light');
    await b.go(`${base}/#/run/${live.id}`);
    await waitFor(async () => (await read()).cw > 0, 5000);
    const metalLight = await read();
    checkMetallic('light, concluído', metalLight);
    t.ok('light: altura do botão metálico', metalLight.height === metalLight.topbarH, `altura=${metalLight.height} topbar=${metalLight.topbarH}`);
    await b.sleep(300);
    await shot('concluido-light');
    await mouseClick();
    t.ok('light: clique do mouse abre o modal', (await read()).modalOpen === true);
    await closeModal();

    // 3. Navegar entre um benchmark terminado e um rodando: destrói e recria o shader, sem acumular contextos.
    const slow = (await api('POST', '/api/runs', { prompt: 'Página longa DORMIR=60000', instances: [inst('fake-2')], settings: SETTINGS })).data;
    await waitFor(async () => (await api('GET', `/api/runs/${slow.id}`)).data.instances[0].status === 'running', 10000);
    let okToggle = true, detail = '';
    for (let k = 0; k < 4; k++) {
      await b.ev(`location.hash = '#/run/${slow.id}'`);
      const off = await waitFor(async () => { const st = await read(); return st.disabled && !st.wrapped && st; }, 5000);
      await b.ev(`location.hash = '#/run/${live.id}'`);
      const on = await waitFor(async () => { const st = await read(); return st.metallicClass && st.cw > 0 && st; }, 5000);
      if (!off || off.canvasesInView !== 0 || !on || on.canvasesInView !== 1 || on.wrapsInView !== 1) { okToggle = false; detail = JSON.stringify({ k, off, on }); break; }
    }
    t.ok('alternar 4x entre rodando e concluído: cinza/metálico e um único canvas por vez', okToggle, detail);
    await b.ev(`location.hash = '#/run/${slow.id}'`);
    await waitFor(async () => (await read()).disabled, 5000);
    checkDisabled('navegando para um benchmark rodando', await read());
    await b.ev(`location.hash = '#/run/${live.id}'`);
    await waitFor(async () => (await read()).cw > 0, 5000);
    await mouseClick();
    t.ok('depois de destruir e recriar o shader, o onclick continua abrindo o modal', (await read()).modalOpen === true);
    await closeModal();

    // 4. Volta das Configurações (reopenShare): reabre o modal no benchmark terminado; no rodando, não abre.
    await b.ev(`location.hash = '#/settings'`);
    await b.sleep(500);
    await b.ev(`reopenShare = '${live.id}'; location.hash = '#/run/${live.id}'`);
    const reopened = await waitFor(async () => (await read()).modalOpen, 5000);
    t.ok('reopenShare reabre o modal do Compartilhar no botão metálico', !!reopened);
    await closeModal();
    await b.ev(`location.hash = '#/settings'`);
    await b.sleep(500);
    await b.ev(`reopenShare = '${slow.id}'; location.hash = '#/run/${slow.id}'`);
    await b.sleep(1200);
    t.ok('reopenShare num benchmark ainda rodando não abre o modal', (await read()).modalOpen === false);

    // 5. Benchmark na fila da suíte (held): continua desativado.
    await b.ev(`currentRun = { ...currentRun, held: true, instances: currentRun.instances.map((i) => ({ ...i, status: 'done' })) }; renderCards();`);
    checkDisabled('benchmark held', await read());
    t.ok('fluxo inteiro sem erro de JS', b.errs.length === 0, b.errs[0]);

    // Encerra o benchmark longo para não deixar processo do CLI falso pendurado.
    for (const i of (await api('GET', `/api/runs/${slow.id}`)).data.instances) {
      if (['running', 'queued'].includes(i.status)) await api('POST', `/api/runs/${slow.id}/${i.id}/cancel`);
    }
    await waitFor(async () => finished((await api('GET', `/api/runs/${slow.id}`)).data), 5000);
  } catch (e) {
    t.ok('execução sem erro', false, String((e && e.stack) || e));
  } finally {
    await b.close();
    await stopServer(s);
    await cleanup(app);
  }
  t.end();
  process.exit(process.exitCode || 0);
})();
