// FT-14: Onboarding do Crucible (tema escuro padrão global, ChromeArcs WebGL/fallback, botão branco, wizard em 3 passos,
// POST /api/providers/recheck, persistência ui.onboardingDone no SQLite e reabertura em Configurações).
// Uso: node scripts/tests/ft14-onboarding.js  (MM_SHOTS=<pasta> grava screenshots de cada etapa).
const { cleanup, makeCopy, startServer, stopServer, checker, state, fs, path } = require('./_helper');
const { openBrowser } = require('./_browser');

(async () => {
  const t = checker('FT-14: onboarding (ChromeArcs, tema escuro default e wizard 3 passos)');
  const app = makeCopy();
  const s = await startServer(app, { CRUCIBLE_SKIP_ONBOARDING: '0' });
  const base = `http://127.0.0.1:${state.port}`;
  const b = await openBrowser();
  const shots = process.env.MM_SHOTS;
  if (shots) fs.mkdirSync(shots, { recursive: true });

  try {
    // 1. Primeira abertura limpa (sem localStorage de tema nem onboardingDone)
    await b.go(`${base}/#/`);
    for (let i = 0; i < 40 && !(await b.ev(`!document.getElementById('onboardingView')?.classList.contains('hidden')`)); i++) {
      await b.sleep(150);
    }
    await b.sleep(400);

    const step0 = await b.ev(`(() => {
      const ov = document.getElementById('onboardingView');
      const host = document.getElementById('obCanvasHost');
      const btn = document.getElementById('obStartBtn');
      const st = btn ? getComputedStyle(btn) : null;
      return {
        dataTheme: document.documentElement.dataset.theme || '',
        overlayVisible: !!ov && !ov.classList.contains('hidden'),
        step0Visible: !document.getElementById('obStep0')?.classList.contains('hidden'),
        hasVisualBg: !!host?.querySelector('canvas.chrome-arcs-canvas, .chrome-arcs-fallback'),
        logoVisible: (document.querySelector('.ob-logo-mark')?.getBoundingClientRect().width || 0) >= 32,
        btnText: btn?.textContent.trim(),
        btnBg: st?.backgroundColor || '',
        btnMetallic: !!btn?.classList.contains('btn-metallic'),
      };
    })()`);

    t.ok('tema escuro é aplicado como padrão global na 1a abertura', step0?.dataTheme === 'dark', JSON.stringify(step0));
    t.ok('onboarding abre automaticamente no Passo 0 com ChromeArcs e logo', step0?.overlayVisible && step0?.step0Visible && step0?.hasVisualBg && step0?.logoVisible, JSON.stringify(step0));
    t.ok('botão Começar é branco sólido sem borda metálica', step0?.btnText === 'Começar' && step0?.btnBg === 'rgb(255, 255, 255)' && !step0?.btnMetallic, JSON.stringify(step0));
    if (shots) await b.shot(path.join(shots, 'ob-0-welcome.png'));

    // 2. Passo 1 — Ambiente e CLIs + POST /api/providers/recheck
    await b.ev(`document.getElementById('obStartBtn').click()`);
    await b.sleep(250);
    const step1 = await b.ev(`(() => ({
      count: document.getElementById('obStepCount')?.textContent.trim(),
      visible: !document.getElementById('obStep1')?.classList.contains('hidden'),
      rows: document.querySelectorAll('#obCliList .ob-cli-row').length,
      icons: document.querySelectorAll('#obCliList .harness-ico').length,
    }))()`);
    t.ok('Passo 1 exibe 4 CLIs principais com ícones', step1?.visible && step1?.count === 'Passo 1 de 3' && step1?.rows === 4 && step1?.icons === 4, JSON.stringify(step1));
    if (shots) await b.shot(path.join(shots, 'ob-1-clis.png'));

    // Intercepta retorno real de /api/providers/recheck
    const recheckStatus = await b.ev(`(async () => {
      const r = await fetch('/api/providers/recheck', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      const d = await r.json();
      return { status: r.status, hasAvail: !!d.availability && typeof d.availability === 'object' };
    })()`);
    t.ok('POST /api/providers/recheck retorna 200 e availability atualizado', recheckStatus?.status === 200 && recheckStatus?.hasAvail, JSON.stringify(recheckStatus));

    await b.ev(`document.getElementById('obRecheckBtn').click()`);
    await b.sleep(400);

    // 3. Passo 2 — Armazenamento e dados
    await b.ev(`document.getElementById('obNextBtn').click()`);
    await b.sleep(350);
    const step2 = await b.ev(`(() => ({
      count: document.getElementById('obStepCount')?.textContent.trim(),
      visible: !document.getElementById('obStep2')?.classList.contains('hidden'),
      dataDir: document.getElementById('obDataDir')?.textContent.trim() || '',
      hasMigrateBtn: !!document.getElementById('obMigrateBtn'),
    }))()`);
    t.ok('Passo 2 exibe pasta de dados ativa e botão de importação legada', step2?.visible && step2?.count === 'Passo 2 de 3' && step2?.dataDir.length > 3 && step2?.dataDir !== 'Carregando…' && step2?.hasMigrateBtn, JSON.stringify(step2));
    if (shots) await b.shot(path.join(shots, 'ob-2-storage.png'));

    // 4. Passo 3 — Primeiro benchmark
    await b.ev(`document.getElementById('obNextBtn').click()`);
    await b.sleep(250);
    const step3 = await b.ev(`(() => ({
      count: document.getElementById('obStepCount')?.textContent.trim(),
      visible: !document.getElementById('obStep3')?.classList.contains('hidden'),
      cards: document.querySelectorAll('#obPromptGrid .ob-prompt-card').length,
      nextLabel: document.getElementById('obNextBtn')?.textContent.trim(),
    }))()`);
    t.ok('Passo 3 exibe 4 cartões (3 prompts + em branco) e CTA Abrir no Crucible', step3?.visible && step3?.count === 'Passo 3 de 3' && step3?.cards === 4 && step3?.nextLabel === 'Abrir no Crucible', JSON.stringify(step3));

    await b.ev(`document.querySelector('#obPromptGrid [data-ob-prompt="01-pricing-card"]')?.click()`);
    await b.sleep(150);
    if (shots) await b.shot(path.join(shots, 'ob-3-prompt.png'));

    // Concluir onboarding
    await b.ev(`document.getElementById('obNextBtn').click()`);
    await b.sleep(450);

    const afterFinish = await b.ev(`(() => ({
      overlayHidden: document.getElementById('onboardingView')?.classList.contains('hidden'),
      canvasDisposed: document.getElementById('obCanvasHost')?.children.length === 0,
      newVisible: !document.getElementById('newView')?.classList.contains('hidden'),
      promptLib: document.getElementById('promptLib')?.value || '',
      promptLen: (document.getElementById('prompt')?.value || '').trim().length,
      instances: document.querySelectorAll('#instances > .inst-row').length,
    }))()`);
    t.ok('concluir fecha onboarding, faz dispose do ChromeArcs e pré-preenche Novo benchmark', afterFinish?.overlayHidden && afterFinish?.canvasDisposed && afterFinish?.newVisible && afterFinish?.promptLib === '01-pricing-card' && afterFinish?.promptLen > 20 && afterFinish?.instances >= 1, JSON.stringify(afterFinish));

    // 5. Reload não reabre onboarding (ui.onboardingDone persistido no SQLite)
    await b.go(`${base}/#/`);
    await b.sleep(500);
    const afterReload = await b.ev(`(() => ({
      overlayHidden: document.getElementById('onboardingView')?.classList.contains('hidden'),
      dataTheme: document.documentElement.dataset.theme || '',
    }))()`);
    t.ok('reload após conclusão não reabre onboarding e mantém tema escuro', afterReload?.overlayHidden && afterReload?.dataTheme === 'dark', JSON.stringify(afterReload));

    // 6. Configurações: Escuro selecionado por padrão, troca para Claro e reabertura via Rever guia inicial
    await b.go(`${base}/#/settings`);
    await b.sleep(400);
    const settingsInit = await b.ev(`(() => ({
      darkPressed: document.querySelector('#themeSeg button[data-theme-opt="dark"]')?.getAttribute('aria-pressed'),
      reopenVisible: !!document.getElementById('reopenOnboardingBtn'),
    }))()`);
    t.ok('Configurações mostra Escuro ativo por padrão e botão Rever guia inicial', settingsInit?.darkPressed === 'true' && settingsInit?.reopenVisible, JSON.stringify(settingsInit));

    await b.ev(`document.querySelector('#themeSeg button[data-theme-opt="light"]')?.click()`);
    await b.sleep(250);
    t.ok('usuário consegue trocar para tema claro em Configurações', (await b.ev(`document.documentElement.dataset.theme`)) === 'light');
    if (shots) await b.shot(path.join(shots, 'ob-4-settings-light.png'));

    await b.ev(`document.getElementById('reopenOnboardingBtn')?.click()`);
    await b.sleep(350);
    const reopened = await b.ev(`(() => ({
      overlayVisible: !document.getElementById('onboardingView')?.classList.contains('hidden'),
      step0Visible: !document.getElementById('obStep0')?.classList.contains('hidden'),
      hasBg: !!document.querySelector('#obCanvasHost canvas, #obCanvasHost .chrome-arcs-fallback'),
    }))()`);
    t.ok('botão Rever guia inicial reabre o onboarding no Passo 0', reopened?.overlayVisible && reopened?.step0Visible && reopened?.hasBg, JSON.stringify(reopened));

    await b.ev(`document.getElementById('obSkipBtn')?.click()`);
    await b.sleep(250);
    const afterReSkip = await b.ev(`(() => ({
      overlayHidden: document.getElementById('onboardingView')?.classList.contains('hidden'),
      canvasDisposed: document.getElementById('obCanvasHost')?.children.length === 0,
      themeKept: document.documentElement.dataset.theme,
    }))()`);
    t.ok('Pular após reabertura fecha onboarding, desmonta WebGL e preserva tema escolhido', afterReSkip?.overlayHidden && afterReSkip?.canvasDisposed && afterReSkip?.themeKept === 'light', JSON.stringify(afterReSkip));
    t.ok('zero erros de JavaScript em todo o fluxo', b.errs.length === 0, b.errs[0] || '');
  } finally {
    await b.close();
    await stopServer(s);
    await cleanup(app);
    t.end();
  }
})();
