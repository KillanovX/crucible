// FT-10: ícone do harness (Claude Code, Antigravity, OpenCode) à esquerda do nome, em navegador headless, claro e escuro:
// seleção de instâncias (valor do listbox e cada opção), cards, tabela, comparar e página compartilhada identificada.
// Na avaliação às cegas (e no pacote cego) nenhum ícone pode aparecer. Providers sem ícone (Codex, Cursor, Aider) não mostram nada.
// Benchmark montado à mão numa cópia do app (porta >= 4399): nenhum CLI roda. MM_SHOTS=<pasta> grava screenshots.
const { api, cleanup, makeCopy, startServer, stopServer, makeRun, checker, state, fs, path } = require('./_helper');
const { openBrowser } = require('./_browser');
const { pathToFileURL } = require('url');

const WITH_ICON = ['claude', 'antigravity', 'codex', 'opencode'];
const RUN = 'run-ico';
const mk = (provider, providerLabel, modelLabel, k) => ({
  id: `${provider}--m${k}`, group: `${provider}--m${k}`, rep: 1, repTotal: 1, status: 'done', provider, providerLabel, model: `m${k}`, modelLabel,
  effort: '', mode: 'pure', skills: [], plugins: [], blindOrder: k, blindLabel: `Modelo ${String.fromCharCode(65 + k)}`, outputs: [], fileCount: 1,
  durationMs: 1000, tokensIn: 10, tokensOut: 5, entry: 'index.html', preview: null,
});
const INSTS = [mk('claude', 'Claude Code', 'Sonnet X', 0), mk('antigravity', 'Antigravity (agy)', 'Gemini X', 1), mk('codex', 'Codex CLI', 'GPT X', 2), mk('opencode', 'OpenCode', 'Open X', 3)];

(async () => {
  const t = checker('FT-10: ícone do harness ao lado do nome');
  const app = makeCopy();
  makeRun(app, RUN, { rules: 'r', settings: { permissions: 'edits', timeoutMin: 1, schedule: 'parallel' }, instances: INSTS });
  for (const i of INSTS) { const d = path.join(app, 'runs', RUN, i.id); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'index.html'), `<p>${i.provider}</p>\n`); }
  const s = await startServer(app); const base = `http://127.0.0.1:${state.port}`;
  const b = await openBrowser();
  const shots = process.env.MM_SHOTS;
  // Ícones com currentColor: a cor do path tem que ser a do texto do elemento onde está.
  const iconState = (sel) => `[...document.querySelectorAll(${JSON.stringify(sel)})].map((el) => {
      const ico = el.querySelector('.harness-ico'); const p = ico?.querySelector('path');
      const r = ico?.getBoundingClientRect();
      return { text: el.textContent.trim(), ico: !!ico, first: !!ico && ico.parentElement.firstChild === ico,
        fillOk: !p || getComputedStyle(p).fill === getComputedStyle(ico).color, colorOk: !ico || getComputedStyle(ico).color === getComputedStyle(ico.parentElement).color,
        w: r ? Math.round(r.width) : 0, h: r ? Math.round(r.height) : 0 };
    })`;
  try {
    await b.go(`${base}/#/`);
    for (const scheme of ['light', 'dark']) {
      await b.theme(scheme);
      await b.ev(`localStorage.setItem('mm.blindOn.${RUN}', 'false')`);

      // 1. Seleção de instâncias: valor do listbox e opções.
      await b.go(`${base}/#/`);
      await b.sleep(300);
      // O formulário lembra a última escolha: começa sempre do Claude.
      await b.ev(`(() => { const s = document.querySelector('.inst-row .f-provider'); s.value = 'claude'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
      await b.sleep(150);
      const provs = await b.ev(`[...document.querySelector('.inst-row .f-provider').options].map((o) => o.value)`);
      const trig = await b.ev(`(() => { const v = document.querySelector('.inst-row .select:has(.f-provider) .select-value'); const ico = v?.querySelector('.harness-ico');
        return { value: document.querySelector('.inst-row .f-provider').value, text: v?.textContent.trim(), ico: !!ico, first: v?.firstElementChild === ico, w: ico ? Math.round(ico.getBoundingClientRect().width) : 0 }; })()`);
      t.ok(`${scheme}: valor do select de ferramenta mostra o ícone à esquerda`, trig.value === 'claude' && trig.ico && trig.first && trig.w === 16, JSON.stringify(trig));
      await b.ev(`document.querySelector('.inst-row .select:has(.f-provider) .select-trigger').click()`);
      await b.sleep(250);
      const opts = await b.ev(`(() => { const sel = document.querySelector('.inst-row .f-provider'); const items = ${iconState('.inst-row .select:has(.f-provider) .menu [role=option]')};
        return items.map((x, k) => ({ ...x, key: sel.options[k].value })); })()`);
      const okIcons = opts.length === provs.length && opts.every((o) => o.ico === WITH_ICON.includes(o.key));
      t.ok(`${scheme}: lista aberta tem ícone só em Claude, Antigravity e OpenCode`, okIcons, JSON.stringify(opts.map((o) => `${o.key}:${o.ico}`)));
      t.ok(`${scheme}: ícones das opções em 16px e na cor do texto`, opts.filter((o) => o.ico).every((o) => o.w === 16 && o.h === 16 && o.fillOk && o.colorOk), JSON.stringify(opts.filter((o) => o.ico)));
      const lefts = await b.ev(`[...document.querySelectorAll('.inst-row .select:has(.f-provider) .menu [role=option] > span:first-child')].map((sp) => {
        const r = document.createRange(); r.selectNodeContents(sp.lastChild); return Math.round(r.getBoundingClientRect().left); })`);
      t.ok(`${scheme}: texto das opções alinhado com e sem ícone (sem ícone ganha espaço vazio)`, lefts.length === provs.length && lefts.every((x) => x === lefts[0])
        && await b.ev(`[...document.querySelectorAll('.inst-row .select:has(.f-provider) .menu [role=option]')].every((li) => !!li.querySelector('.harness-ico, .opt-ico-gap'))`), JSON.stringify(lefts));
      t.ok(`${scheme}: outros selects da linha seguem sem ícone`, await b.ev(`!document.querySelector('.inst-row .select:has(.f-effort) .harness-ico') && !document.querySelector('.inst-row .select:has(.f-mode) .harness-ico')`));
      if (shots) await b.shot(path.join(shots, `ft10-select-aberto-${scheme}.png`));
      // Escolher Antigravity pela lista: o valor troca de ícone; Codex: some o ícone.
      await b.ev(`(() => { const sel = document.querySelector('.inst-row .f-provider'); const k = [...sel.options].findIndex((o) => o.value === 'antigravity');
        document.querySelector('.inst-row .select:has(.f-provider) .menu [data-index="' + k + '"]').click(); })()`);
      await b.sleep(200);
      const agy = await b.ev(`(() => { const v = document.querySelector('.inst-row .select:has(.f-provider) .select-value'); return { value: document.querySelector('.inst-row .f-provider').value, ico: !!v.querySelector('.harness-ico'), text: v.textContent.trim() }; })()`);
      t.ok(`${scheme}: escolher Antigravity mostra o ícone no valor`, agy.value === 'antigravity' && agy.ico && /Antigravity/.test(agy.text), JSON.stringify(agy));
      const fit = await b.ev(`(() => { const sel = document.querySelector('.inst-row .f-provider'); const v = document.querySelector('.inst-row .select:has(.f-provider) .select-value'); const cur = sel.value;
        const out = ${JSON.stringify(WITH_ICON)}.map((k) => { sel.value = k; return { k, cabe: v.scrollWidth <= v.clientWidth }; });
        sel.value = cur; return out; })()`);
      t.ok(`${scheme}: nome do harness com ícone cabe sem reticências (1280px)`, fit.every((x) => x.cabe), JSON.stringify(fit));
      // A coluna de ferramenta ganhou 20px e a de modo cedeu 20px: os modos continuam cabendo inteiros.
      const modos = await b.ev(`(() => { const m = document.querySelector('.inst-row .select:has(.f-mode) .select-value'); const sel = document.querySelector('.inst-row .f-mode');
        const cur = sel.value; const out = [...sel.options].map((o) => { sel.value = o.value; return { modo: o.value, cabe: m.scrollWidth <= m.clientWidth }; }); sel.value = cur; return out; })()`);
      t.ok(`${scheme}: nomes dos modos cabem sem reticências`, modos.every((x) => x.cabe), JSON.stringify(modos));
      if (shots) await b.shot(path.join(shots, `ft10-select-agy-${scheme}.png`));
      await b.ev(`(() => { const s = document.querySelector('.inst-row .f-provider'); s.value = 'codex'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
      await b.sleep(150);
      t.ok(`${scheme}: escolher Codex mostra o ícone da OpenAI no valor`, await b.ev(`!!document.querySelector('.inst-row .select:has(.f-provider) .select-value .harness-ico') && /Codex/.test(document.querySelector('.inst-row .select:has(.f-provider) .select-value').textContent)`));
      await b.ev(`(() => { const sw = document.querySelector('#prefShowExperimental'); sw.checked = true; sw.dispatchEvent(new Event('change')); })()`);
      t.ok(`${scheme}: Cursor só aparece com "Mostrar CLIs experimentais"`, await b.ev(`[...document.querySelector('.inst-row .f-provider').options].some((o) => o.value === 'cursor')`));
      await b.ev(`(() => { const s = document.querySelector('.inst-row .f-provider'); s.value = 'cursor'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
      await b.sleep(150);
      t.ok(`${scheme}: provider sem ícone (Cursor) não mostra nada`, await b.ev(`!document.querySelector('.inst-row .select:has(.f-provider) .select-value .harness-ico') && /Cursor/.test(document.querySelector('.inst-row .select:has(.f-provider) .select-value').textContent)`));
      t.ok(`${scheme}: novo benchmark sem erro de JavaScript`, b.errs.length === 0, b.errs[0]);

      // 2. Benchmark identificado: cards, tabela e comparar.
      await b.go(`${base}/#/run/${RUN}`);
      await b.sleep(400);
      const cards = await b.ev(`(() => { const ids = [...document.querySelectorAll('#cards .icard')].map((c) => c.dataset.id); return ${iconState('#cards .icard-title')}.map((x, k) => ({ ...x, id: ids[k] })); })()`);
      const cardOk = cards.length === 4 && cards.every((c) => c.ico === WITH_ICON.includes(c.id.split('--')[0]));
      t.ok(`${scheme}: cards com ícone à esquerda do modelo (e sem ícone no Codex)`, cardOk && cards.filter((c) => c.ico).every((c) => c.first && c.w === 16 && c.fillOk && c.colorOk), JSON.stringify(cards));
      t.ok(`${scheme}: título do card continua o nome do modelo`, cards.some((c) => c.text === 'Sonnet X'), cards.map((c) => c.text).join(' | '));
      const tbl = await b.ev(`[...document.querySelectorAll('#compare tbody tr td:first-child')].map((td) => !!td.querySelector('.harness-ico'))`);
      t.ok(`${scheme}: tabela com ícone no nome do modelo`, tbl.filter(Boolean).length === 4, JSON.stringify(tbl));
      if (shots) await b.shot(path.join(shots, `ft10-cards-${scheme}.png`));
      await b.ev(`document.querySelector('#runViewSeg button[data-run-view="compare"]').click()`);
      await b.sleep(250);
      t.ok(`${scheme}: comparar lado a lado com ícone`, await b.ev(`document.querySelectorAll('#compareSide .icard-title .harness-ico').length === 4`));
      await b.ev(`document.querySelector('#runViewSeg button[data-run-view="cards"]').click()`);
      await b.ev(`document.querySelector('#diffBtn').click()`);
      await b.sleep(800);
      t.ok(`${scheme}: comparar código mostra o ícone na escolha das instâncias`, await b.ev(`!!document.querySelector('#diffModal .select:has(#diffA) .select-value .harness-ico')`));
      await b.ev(`document.querySelector('#diffModal [data-close]').click()`);

      // 3. Avaliação às cegas: nenhum ícone em lugar nenhum do benchmark.
      await b.ev(`document.querySelector('#blindBtn').click()`);
      await b.sleep(300);
      const blind = await b.ev(`({ on: document.querySelector('#blindBtn').getAttribute('aria-pressed'), icons: document.querySelectorAll('#runView .harness-ico').length,
        titles: [...document.querySelectorAll('#cards .icard-title')].map((x) => x.textContent.trim()) })`);
      t.ok(`${scheme}: às cegas os cards não mostram ícone`, blind.icons === 0 && blind.titles.length === 4 && blind.titles.every((x) => /^Modelo [A-D]$/.test(x)), JSON.stringify(blind));
      if (shots) await b.shot(path.join(shots, `ft10-cego-${scheme}.png`));
      await b.ev(`document.querySelector('#runViewSeg button[data-run-view="table"]').click()`);
      await b.sleep(150);
      t.ok(`${scheme}: às cegas a tabela não mostra ícone`, await b.ev(`document.querySelectorAll('#compare .harness-ico').length === 0 && document.querySelectorAll('#compare tbody tr').length === 4`));
      await b.ev(`document.querySelector('#runViewSeg button[data-run-view="compare"]').click()`);
      await b.sleep(150);
      t.ok(`${scheme}: às cegas o comparar não mostra ícone`, await b.ev(`document.querySelectorAll('#compareSide .harness-ico').length === 0 && document.querySelectorAll('#compareSide .cmp-col').length === 4`));
      await b.ev(`document.querySelector('#runViewSeg button[data-run-view="cards"]').click()`);
      await b.ev(`document.querySelector('#diffBtn').click()`);
      await b.sleep(800);
      t.ok(`${scheme}: às cegas o comparar código não mostra ícone`, await b.ev(`document.querySelectorAll('#diffModal .harness-ico').length === 0 && ![...document.querySelectorAll('#diffA option, #diffB option')].some((o) => o.dataset.icon)`));
      if (shots) await b.shot(path.join(shots, `ft10-cego-diff-${scheme}.png`));
      await b.ev(`document.querySelector('#diffModal [data-close]').click()`);
      await b.ev(`document.querySelector('#blindBtn').click()`);
      await b.sleep(200);
      t.ok(`${scheme}: desligar as cegas devolve os ícones`, await b.ev(`document.querySelectorAll('#cards .icard-title .harness-ico').length === 4`));
      t.ok(`${scheme}: benchmark sem erro de JavaScript`, b.errs.length === 0, b.errs[0]);
    }

    // 4. Página compartilhada: identificado com ícone; cego sem provider no pacote e sem ícone.
    const shares = {};
    for (const blind of [true, false]) {
      const sh = await api('POST', `/api/runs/${RUN}/share`, { blind, publish: false });
      shares[blind ? 'cego' : 'id'] = sh;
      t.ok(`pacote ${blind ? 'cego' : 'identificado'} gerado`, sh.status === 200 && !!sh.data.folder, JSON.stringify(sh.data).slice(0, 200));
    }
    const dataOf = (sh) => fs.readFileSync(path.join(app, 'shares', sh.data.folder, 'data.js'), 'utf8');
    const blindData = dataOf(shares.cego), idData = dataOf(shares.id);
    t.ok('pacote cego não traz o provider nem nomes de ferramenta', !/"provider"/.test(blindData) && !/claude|antigravity|opencode|codex/i.test(blindData), blindData.match(/.{0,40}(provider|claude|antigravity|opencode|codex).{0,40}/i)?.[0]);
    t.ok('pacote identificado traz o provider de cada item', (idData.match(/"provider":/g) || []).length === 4);
    for (const scheme of ['light', 'dark']) {
      await b.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
      for (const [kind, sh] of Object.entries(shares)) {
        await b.go(pathToFileURL(path.join(app, 'shares', sh.data.folder, 'index.html')).href);
        await b.sleep(300);
        const st = await b.ev(`({ cards: document.querySelectorAll('.icard').length, icons: document.querySelectorAll('.icard-title .harness-ico').length, all: document.querySelectorAll('.harness-ico').length })`);
        if (kind === 'cego') t.ok(`${scheme}: página compartilhada cega sem ícone`, st.cards === 4 && st.all === 0, JSON.stringify(st));
        else t.ok(`${scheme}: página compartilhada identificada com ícone nos 4 harnesses`, st.cards === 4 && st.icons === 4, JSON.stringify(st));
        if (shots) await b.shot(path.join(shots, `ft10-share-${kind}-${scheme}.png`));
        t.ok(`${scheme}: página compartilhada (${kind}) sem erro de JavaScript`, b.errs.length === 0, b.errs[0]);
      }
    }
  } catch (e) {
    t.ok('teste sem exceção', false, e.stack);
  } finally {
    await b.close(); await stopServer(s); await cleanup(app);
  }
  t.end();
})();
