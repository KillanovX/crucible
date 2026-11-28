// FT-06: animação GlyphBackground nos previews dos cards enquanto a instância está rodando,
// e opção em Configurações para habilitar/desabilitar (ligada por padrão).
// Usa CLI falso numa cópia isolada do app (porta >= 4399). MM_SHOTS=<pasta> grava screenshots.
const { addFakeProvider, api, waitFor, cleanup, makeCopy, startServer, stopServer, checker, state, path } = require('./_helper');
const { openBrowser } = require('./_browser');

const inst = (model) => ({ provider: 'fake', model, effort: '', mode: 'pure', skills: [] });
const finished = (r) => r && r.instances.every((i) => !['queued', 'running'].includes(i.status));

(async () => {
  const t = checker('FT-06: animação de glifos nos previews dos cards em execução');
  const app = makeCopy();
  addFakeProvider(app);
  const s = await startServer(app);
  const base = `http://127.0.0.1:${state.port}`;
  const b = await openBrowser();
  const shots = process.env.MM_SHOTS;

  try {
    // Carrega a origem uma vez antes de salvar tema no localStorage (about:blank bloqueia localStorage)
    await b.go(`${base}/#/settings`);

    // 1. Configuração padrão (ligada) nos dois temas
    for (const scheme of ['light', 'dark']) {
      await b.theme(scheme);
      await b.go(`${base}/#/settings`);
      await waitFor(() => b.ev(`!document.querySelector('#settingsView')?.classList.contains('hidden')`), 5000);
      await b.sleep(150);
      const checked = await b.ev(`document.querySelector('#prefRunningGlyph')?.checked`);
      t.ok(`${scheme}: opção de animação de glifos existe e vem ligada por padrão`, checked === true, `checked=${checked}`);
      if (shots) await b.shot(path.join(shots, `ft06-settings-${scheme}.png`));
      t.ok(`${scheme}: configurações sem erro de JS`, b.errs.length === 0, b.errs[0]);
    }

    // 2. Benchmark rodando (1 rodando + 1 na fila) em claro e escuro
    const runRes = (await api('POST', '/api/runs', {
      prompt: 'Página teste DORMIR=12000',
      instances: [inst('fake-1'), inst('fake-2')],
      settings: { permissions: 'full', timeoutMin: 2, schedule: 'sequential', measureQuota: false, repeats: 1, maxParallel: 1 },
    })).data;

    await waitFor(async () => {
      const r = (await api('GET', `/api/runs/${runRes.id}`)).data;
      return r.instances.some((i) => i.status === 'running') && r.instances.some((i) => i.status === 'queued') && r;
    }, 10000);

    for (const scheme of ['light', 'dark']) {
      await b.theme(scheme);
      await b.go(`${base}/#/run/${runRes.id}`);
      await b.sleep(400);

      const state1 = await b.ev(`(() => {
        const cards = [...document.querySelectorAll('#cards .icard')];
        const info = cards.map((c) => {
          const st = c.querySelector('.st')?.textContent?.trim();
          const thumb = c.querySelector('.thumb');
          const host = c.querySelector('[data-glyph-bg]');
          const canvas = c.querySelector('canvas.glyph-bg-canvas');
          let nonZero = 0;
          if (canvas && canvas.width > 0 && canvas.height > 0) {
            const gl = canvas.getContext('webgl');
            if (gl) {
              const px = new Uint8Array(canvas.width * canvas.height * 4);
              gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, px);
              for (let i = 3; i < px.length; i += 4) if (px[i] > 0) nonZero++;
            }
          }
          return {
            st,
            glyphRunning: thumb?.dataset.glyphRunning || '',
            hasHost: !!host,
            hasCanvas: !!canvas,
            cw: canvas?.width || 0,
            ch: canvas?.height || 0,
            nonZero,
          };
        });
        window.__firstCanvas = document.querySelector('.thumb[data-glyph-running="1"] canvas.glyph-bg-canvas');
        return info;
      })()`);

      const runningCard = state1.find((c) => c.st === 'Rodando');
      const queuedCard = state1.find((c) => c.st === 'Na fila');
      t.ok(`${scheme}: card rodando monta GlyphBackground com canvas WebGL`, !!runningCard && runningCard.glyphRunning === '1' && runningCard.hasCanvas && runningCard.cw > 0 && runningCard.ch > 0, JSON.stringify(runningCard));
      t.ok(`${scheme}: card na fila não roda animação de glifos`, !!queuedCard && !queuedCard.hasHost && !queuedCard.hasCanvas, JSON.stringify(queuedCard));
      t.ok(`${scheme}: canvas WebGL desenha glifos visíveis em repouso`, !!runningCard && runningCard.nonZero > 0, `nonZero=${runningCard?.nonZero}`);
      if (shots) await b.shot(path.join(shots, `ft06-running-idle-${scheme}.png`));

      // Interação com mouse e clique no preview rodando
      const box = await b.ev(`(() => {
        const el = document.querySelector('.thumb[data-glyph-running="1"]');
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
      })()`);
      if (box) {
        await b.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x - 40, y: box.y - 10 });
        await b.sleep(60);
        await b.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x, y: box.y });
        await b.sleep(60);
        await b.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'left', clickCount: 1 });
        await b.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x, y: box.y, button: 'left', clickCount: 1 });
        await b.sleep(250);
      }

      const afterInteract = await b.ev(`(() => {
        const canvas = document.querySelector('.thumb[data-glyph-running="1"] canvas.glyph-bg-canvas');
        let sumAlpha = 0;
        if (canvas && canvas.width > 0 && canvas.height > 0) {
          const gl = canvas.getContext('webgl');
          if (gl) {
            const px = new Uint8Array(canvas.width * canvas.height * 4);
            gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, px);
            for (let i = 3; i < px.length; i += 4) sumAlpha += px[i];
          }
        }
        return {
          sameCanvas: canvas === window.__firstCanvas,
          sumAlpha,
          thumbFocused: document.activeElement?.classList?.contains('thumb') || false,
        };
      })()`);
      t.ok(`${scheme}: canvas é preservado sem recriar durante a execução`, afterInteract.sameCanvas === true);
      t.ok(`${scheme}: hover/clique gera trilha e onda no canvas`, afterInteract.sumAlpha > 5000, `sumAlpha=${afterInteract.sumAlpha}`);
      t.ok(`${scheme}: clique no preview rodando não prende foco no .thumb`, afterInteract.thumbFocused === false);
      if (shots) await b.shot(path.join(shots, `ft06-running-wave-${scheme}.png`));

      // Troca para Tabela desmonta canvas e volta para Cards remonta
      await b.ev(`document.querySelector('#runViewSeg button[data-run-view="table"]').click()`);
      await b.sleep(150);
      const inTable = await b.ev(`document.querySelectorAll('#cards canvas.glyph-bg-canvas').length`);
      await b.ev(`document.querySelector('#runViewSeg button[data-run-view="cards"]').click()`);
      await b.sleep(250);
      const backCards = await b.ev(`document.querySelectorAll('#cards canvas.glyph-bg-canvas').length`);
      t.ok(`${scheme}: trocar para Tabela libera WebGL e voltar para Cards remonta`, inTable === 0 && backCards === 1, `inTable=${inTable}, backCards=${backCards}`);
      t.ok(`${scheme}: tela do benchmark rodando sem erro de JS`, b.errs.length === 0, b.errs[0]);
    }

    // 3. Desabilitar nas Configurações e confirmar que o preview rodando não exibe animação
    await b.theme('dark');
    await b.go(`${base}/#/settings`);
    await b.ev(`document.querySelector('#prefRunningGlyph').click()`);
    await b.sleep(200);
    const savedOff = await b.ev(`JSON.parse(localStorage.getItem('mm.prefs') || '{}').runningGlyphAnim`);
    t.ok('desativar nas configurações persiste runningGlyphAnim=false', savedOff === false, `saved=${savedOff}`);

    await b.go(`${base}/#/run/${runRes.id}`);
    await b.sleep(300);
    const offState = await b.ev(`({
      runningCount: [...document.querySelectorAll('#cards .st')].filter((x) => x.textContent.trim() === 'Rodando').length,
      glyphHosts: document.querySelectorAll('#cards [data-glyph-bg]').length,
      canvases: document.querySelectorAll('#cards canvas.glyph-bg-canvas').length,
      tails: document.querySelectorAll('#cards .thumb .tail').length,
    })`);
    t.ok('com opção desligada, card rodando não monta GlyphBackground mas mantém o log', offState.runningCount >= 1 && offState.glyphHosts === 0 && offState.canvases === 0 && offState.tails >= 1, JSON.stringify(offState));
    if (shots) await b.shot(path.join(shots, 'ft06-running-disabled-dark.png'));

    // Reativa a opção e testa transição rodando -> concluído num benchmark curto
    await b.go(`${base}/#/settings`);
    await b.ev(`document.querySelector('#prefRunningGlyph').click()`);
    await b.sleep(150);

    // Garante que nenhuma instância do run longo fique pendente
    const longRun = (await api('GET', `/api/runs/${runRes.id}`)).data;
    for (const i of longRun.instances) {
      if (i.status === 'running' || i.status === 'queued') {
        await api('POST', `/api/runs/${runRes.id}/${i.id}/cancel`);
      }
    }
    await waitFor(async () => finished((await api('GET', `/api/runs/${runRes.id}`)).data), 5000);

    const fastRun = (await api('POST', '/api/runs', {
      prompt: 'Página rápida DORMIR=2500',
      instances: [inst('fake-1')],
      settings: { permissions: 'full', timeoutMin: 2, schedule: 'parallel', measureQuota: false, repeats: 1, maxParallel: 1 },
    })).data;

    await waitFor(async () => {
      const r = (await api('GET', `/api/runs/${fastRun.id}`)).data;
      return r.instances[0].status === 'running' && r;
    }, 10000);

    await b.go(`${base}/#/run/${fastRun.id}`);
    await b.sleep(300);
    const duringRun = await b.ev(`document.querySelectorAll('#cards canvas.glyph-bg-canvas').length`);
    t.ok('benchmark curto inicia com canvas de glifos rodando', duringRun === 1, `duringRun=${duringRun}`);

    await waitFor(async () => {
      const r = (await api('GET', `/api/runs/${fastRun.id}`)).data;
      return finished(r) && r;
    }, 15000);
    await b.sleep(500);

    const afterDone = await b.ev(`({
      status: document.querySelector('#cards .icard .st')?.textContent?.trim(),
      canvases: document.querySelectorAll('#cards canvas.glyph-bg-canvas').length,
      iframes: document.querySelectorAll('#cards .thumb iframe').length,
    })`);
    t.ok('ao concluir, animação de glifos some e entra o preview real', afterDone.status === 'Concluído' && afterDone.canvases === 0 && afterDone.iframes === 1, JSON.stringify(afterDone));
    t.ok('transição rodando -> concluído sem erro de JS', b.errs.length === 0, b.errs[0]);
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
