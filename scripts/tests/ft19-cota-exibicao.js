// FT-19: exibição das bolhas de cota (% livre vs % usada), persistência em mm.prefs e cor por saúde restante.
const { checker, cleanup, makeCopy, origin, path, fs, startServer, stopServer, api } = require('./_helper');
const { openBrowser, sleep } = require('./_browser');

const t = checker('FT-19: exibição de cota (% livre vs % usada)');

(async () => {
  if (!process.env.MM_BROWSER && fs.existsSync('/usr/bin/google-chrome')) {
    process.env.MM_BROWSER = '/usr/bin/google-chrome';
  }
  const app = makeCopy();
  fs.mkdirSync(path.join(app, 'data'), { recursive: true });
  const { openDb } = require(path.join(app, 'lib', 'db'));
  const { createStore } = require(path.join(app, 'lib', 'store'));
  const db = openDb(path.join(app, 'data', 'crucible.db'));
  const st = createStore({ db });
  const nowSec = Math.floor(Date.now() / 1000);
  st.appendQuota('claude', {
    manual: true,
    at: new Date().toISOString(),
    windows: {
      five_hour: { utilization: 0.10, resetsAt: nowSec + 3600 },
      seven_day: { utilization: 0.95, resetsAt: nowSec + 86400 },
    },
  });
  db.close();

  const srv = await startServer(app);
  let br = null;
  try {
    // 1. Persistência e sanitização no servidor
    const pSave = await api('PATCH', '/api/settings', { 'mm.prefs': { quotaDisplayMode: 'used' } });
    t.ok('PATCH /api/settings aceita quotaDisplayMode=used', pSave.status === 200 && pSave.data?.settings?.['mm.prefs']?.quotaDisplayMode === 'used', JSON.stringify(pSave.data));

    const { sanitizeRemoteSettingsPatch } = require(path.join(app, 'lib', 'remote'));
    const sOk = JSON.parse(sanitizeRemoteSettingsPatch(Buffer.from(JSON.stringify({ 'mm.prefs': { quotaDisplayMode: 'free' } }))).toString('utf8'));
    t.ok('sanitizeRemoteSettingsPatch aceita free/used', sOk?.['mm.prefs']?.quotaDisplayMode === 'free');
    const sBad = JSON.parse(sanitizeRemoteSettingsPatch(Buffer.from(JSON.stringify({ 'mm.prefs': { quotaDisplayMode: 'bogus', previewRealtime: false } }))).toString('utf8'));
    t.ok(
      'sanitizeRemoteSettingsPatch rejeita enum inválido mantendo chaves válidas',
      !('quotaDisplayMode' in (sBad?.['mm.prefs'] || {})) && sBad?.['mm.prefs']?.previewRealtime === false
    );

    // Volta para free antes do fluxo de UI
    await api('PATCH', '/api/settings', { 'mm.prefs': { quotaDisplayMode: 'free' } });

    // 2. Navegador CDP: conferir texto, stroke-dasharray e cor por saúde restante
    br = await openBrowser();
    await br.go(origin());
    await br.ev(`(async () => { for (let i = 0; i < 30; i++) { if (document.querySelector('#quotaBox .ring-item')) break; await new Promise(r => setTimeout(r, 100)); } })()`);

    const freeDom = await br.ev(`(() => {
      const box = document.querySelector('#quotaBox');
      const item = box?.querySelector('.ring-item');
      const circles = [...(item?.querySelectorAll('circle.a') || [])];
      return {
        text: item?.innerText || '',
        html: box?.innerHTML || '',
        aria: item?.getAttribute('aria-label') || '',
        outerDash: circles[0]?.style.strokeDasharray || '',
        outerStroke: circles[0]?.style.stroke || '',
        innerDash: circles[1]?.style.strokeDasharray || '',
        innerStroke: circles[1]?.style.stroke || '',
      };
    })()`);

    t.ok('modo livre exibe 90% livre e 5% livre', freeDom.html.includes('90% livre') && freeDom.html.includes('5% livre'), freeDom.aria);
    t.ok('modo livre anel externo tem dash ~90 e cor verde', /^90\b/.test(freeDom.outerDash) && /133|2ea043/i.test(freeDom.outerStroke), `${freeDom.outerDash} | ${freeDom.outerStroke}`);
    t.ok('modo livre anel interno tem dash ~5 e cor vermelha', /^5\b/.test(freeDom.innerDash) && /danger|e5484d/i.test(freeDom.innerStroke), `${freeDom.innerDash} | ${freeDom.innerStroke}`);

    // Ir para Configurações e alternar para % usada
    await br.ev(`location.hash = '#/settings'`);
    await sleep(300);
    await br.ev(`document.querySelector('#prefQuotaModeSeg button[data-quota-mode="used"]').click()`);
    await sleep(300);

    const usedDom = await br.ev(`(() => {
      const box = document.querySelector('#quotaBox');
      const item = box?.querySelector('.ring-item');
      const circles = [...(item?.querySelectorAll('circle.a') || [])];
      return {
        html: box?.innerHTML || '',
        aria: item?.getAttribute('aria-label') || '',
        outerDash: circles[0]?.style.strokeDasharray || '',
        outerStroke: circles[0]?.style.stroke || '',
        innerDash: circles[1]?.style.strokeDasharray || '',
        innerStroke: circles[1]?.style.stroke || '',
      };
    })()`);

    t.ok('modo usada exibe 10% usada e 95% usada', usedDom.html.includes('10% usada') && usedDom.html.includes('95% usada'), usedDom.aria);
    t.ok('modo usada inverte anel externo para dash ~10 mantendo cor verde', /^10\b/.test(usedDom.outerDash) && /133|2ea043/i.test(usedDom.outerStroke), `${usedDom.outerDash} | ${usedDom.outerStroke}`);
    t.ok('modo usada inverte anel interno para dash ~95 mantendo cor vermelha', /^95\b/.test(usedDom.innerDash) && /danger|e5484d/i.test(usedDom.innerStroke), `${usedDom.innerDash} | ${usedDom.innerStroke}`);

    // Recarrega e valida persistência via SQLite app_settings
    await br.go(origin());
    await br.ev(`(async () => { for (let i = 0; i < 30; i++) { if (document.querySelector('#quotaBox .ring-item')) break; await new Promise(r => setTimeout(r, 100)); } })()`);
    const afterReload = await br.ev(`document.querySelector('#quotaBox .ring-item')?.getAttribute('aria-label') || ''`);
    t.ok('preferência % usada persiste após recarregar a página', afterReload.includes('10% usada'), afterReload);
    t.ok('sem erros JS em runtime durante alternância de cota', br.errs.length === 0, br.errs.join(' | '));
  } finally {
    if (br) await br.close();
    await stopServer(srv);
    await cleanup(app);
    t.end();
  }
})();
