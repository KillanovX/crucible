// QA-02: closeModals() quebrava toda navegação (TypeError) e nenhuma tela renderizava.
// Abre o app (cópia, porta >= 4399, nunca 4317) em navegador headless, navega entre telas, em claro e escuro.
// MM_SRC=<pasta> testa outra versão; MM_SHOTS=<pasta> grava screenshots.
const { cleanup, makeCopy, startServer, stopServer, makeRun, checker, state, fs, path } = require('./_helper');
const { openBrowser } = require('./_browser');
(async () => {
  const t = checker('QA-02: navegação entre telas sem TypeError em closeModals');
  const app = makeCopy();
  makeRun(app, 'run-q', { instances: [{ id: 'inst-1', status: 'done', provider: 'claude', mode: 'pure', skills: [], model: 'm', modelLabel: 'Modelo X', providerLabel: 'Claude Code', fileCount: 0, outputs: [] }] });
  const s = await startServer(app); const base = `http://127.0.0.1:${state.port}`;
  const b = await openBrowser();
  try {
    for (const scheme of ['light', 'dark']) {
      await b.theme(scheme);
      for (const [name, hash, sel] of [['Benchmark aberto', '#/run/run-q', '#runTitle'], ['Histórico', '#/history', '#hRows'], ['Configurações', '#/settings', 'body']]) {
        await b.go(`${base}/${hash}`);
        const vis = await b.ev(`(() => { const e = document.querySelector('${sel}'); return !!e && e.getClientRects().length > 0 && (e.textContent || '').trim().length > 0; })()`);
        t.ok(`${scheme}: ${name} sem erro de JavaScript`, b.errs.length === 0, b.errs[0] ? b.errs[0].split('\n')[0] : '');
        t.ok(`${scheme}: ${name} desenhou conteúdo`, !!vis);
      }
      await b.go(`${base}/#/`);
      const inst = await b.ev(`document.querySelectorAll('#instances > *').length`);
      t.ok(`${scheme}: Novo benchmark mostra instâncias`, inst > 0, `instâncias: ${inst}`);
      t.ok(`${scheme}: Novo benchmark sem erro de JavaScript`, b.errs.length === 0, b.errs[0] ? b.errs[0].split('\n')[0] : '');
      if (process.env.MM_SHOTS) { await b.go(`${base}/#/run/run-q`); await b.shot(path.join(process.env.MM_SHOTS, `qa02-${scheme}.png`)); }
    }
  } catch (e) { t.ok('execução sem erro', false, String((e && e.message) || e)); }
  finally { await b.close(); await stopServer(s); await cleanup(app); }
  t.end();
})();
