// QA-01: o bloco do ranking estava dentro de renderPromptLib() e usava `rows` inexistente (ReferenceError no init):
// Novo benchmark ficava sem instâncias e o ranking do Histórico nunca era desenhado.
// Cópia do app (porta >= 4399, nunca 4317) + navegador headless, em claro e escuro. MM_SRC testa outra versão; MM_SHOTS grava screenshots.
const { cleanup, makeCopy, startServer, stopServer, makeRun, checker, state, fs, path } = require('./_helper');
const { openBrowser } = require('./_browser');
(async () => {
  const t = checker('QA-01: init sem ReferenceError e ranking do Histórico');
  const app = makeCopy();
  const mk = (id, extra) => ({ id, status: 'done', provider: 'claude', mode: 'pure', skills: [], model: 'm1', effort: 'medium', modelLabel: 'Modelo X', providerLabel: 'Claude Code', fileCount: 0, outputs: [], durationMs: 60000, ...extra });
  makeRun(app, 'run-q', { instances: [mk('inst-1', { score: 8 }), mk('inst-2', { score: 6 }), mk('inst-3', { model: 'm2', modelLabel: 'Modelo Y', score: 9 })] });
  const s = await startServer(app); const base = `http://127.0.0.1:${state.port}`;
  const b = await openBrowser();
  try {
    for (const scheme of ['light', 'dark']) {
      await b.theme(scheme);
      await b.go(`${base}/#/`);
      t.ok(`${scheme}: init sem "rows is not defined"`, !b.errs.some((e) => /rows is not defined/.test(e)), (b.errs.find((e) => /rows/.test(e)) || '').split('\n')[0]);
      const lib = await b.ev(`document.querySelectorAll('#promptLib option').length`);
      t.ok(`${scheme}: biblioteca de prompts preenchida`, lib > 1, `opções: ${lib}`);
      await b.ev('showHistory()'); await b.sleep(800);
      const rank = await b.ev(`[...document.querySelectorAll('#hRank tbody tr')].map((r) => r.innerText.replace(/\\s+/g, ' ').trim())`);
      t.ok(`${scheme}: ranking do Histórico desenha uma linha por configuração (2)`, Array.isArray(rank) && rank.length === 2 && !/Nenhuma instância/.test(rank.join('')), JSON.stringify(rank));
      t.ok(`${scheme}: ranking em ordem de nota (Modelo Y 9 antes de Modelo X 7)`, Array.isArray(rank) && /Modelo Y/.test(rank[0] || '') && /Modelo X/.test(rank[1] || ''));
      t.ok(`${scheme}: Histórico sem erro de JavaScript (closeModals é o QA-02, outro teste)`, !b.errs.some((e) => !/closeModals/.test(e)), (b.errs.find((e) => !/closeModals/.test(e)) || '').split('\n')[0]);
      if (process.env.MM_SHOTS) await b.shot(path.join(process.env.MM_SHOTS, `qa01-historico-${scheme}.png`));
    }
  } catch (e) { t.ok('execução sem erro', false, String((e && e.message) || e)); }
  finally { await b.close(); await stopServer(s); await cleanup(app); }
  t.end();
})();
