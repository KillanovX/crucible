// QA-03: Auditoria headless da landing page (/landing/) — slogans, simulador, Pareto, i18n, temas,
// responsividade 360x740 / 1440x900, stress break-ui (?stress=1) e prefers-reduced-motion.
// Sobe cópia isolada na porta >= 4399 (nunca 4317 nem runs/). MM_SHOTS=<pasta> grava os 5 screenshots.
const { cleanup, makeCopy, startServer, stopServer, checker, state, path } = require('./_helper');
const { openBrowser } = require('./_browser');

(async () => {
  const t = checker('QA-03: landing page (/landing/) — desktop, mobile, Pareto, stress e reduced-motion');
  const app = makeCopy();
  const s = await startServer(app);
  const base = `http://127.0.0.1:${state.port}`;
  const b = await openBrowser();
  const shotsDir = process.env.MM_SHOTS || '';

  const setViewport = (width, height, mobile = false, dpr = mobile ? 2 : 1) =>
    b.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: dpr,
      mobile,
    });

  try {
    // =========================================================================
    // 1. Desktop 1440x900, tema dark, 1a visita
    // =========================================================================
    await setViewport(1440, 900, false, 1);
    await b.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-color-scheme', value: 'dark' }],
    });
    await b.go(`${base}/landing/`);

    const v1 = await b.ev(`(async () => {
      const imgs = [...document.querySelectorAll('img')];
      for (const img of imgs) {
        if (img.loading === 'lazy') img.loading = 'eager';
      }
      await Promise.all(imgs.map((img) => {
        if (img.complete && img.naturalWidth > 0) return Promise.resolve();
        return new Promise((res) => {
          const done = () => res();
          img.addEventListener('load', done, { once: true });
          img.addEventListener('error', done, { once: true });
          setTimeout(done, 4000);
        });
      }));
      const brokenImgs = imgs
        .filter((img) => {
          const st = getComputedStyle(img);
          return st.display !== 'none' && st.visibility !== 'hidden' && !(img.complete && img.naturalWidth > 0);
        })
        .map((img) => img.getAttribute('src') || img.currentSrc);
      const bodyText = document.body.innerText || '';
      const forbidden = ['modelmark', 'cursor cli', 'aider'].filter((term) =>
        new RegExp(term === 'aider' ? '\\\\baider\\\\b' : term, 'i').test(bodyText)
      );
      const gh = document.getElementById('githubBtn');
      const ghSt = gh ? getComputedStyle(gh) : null;
      return {
        imgCount: imgs.length,
        brokenImgs,
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        heroTitle: (document.getElementById('heroTitle')?.textContent || '').trim(),
        themeColor: document.querySelector('meta[name="theme-color"]')?.getAttribute('content') || '',
        forbidden,
        harnessCount: document.querySelectorAll('#harnessGrid .harness-card').length,
        github: gh ? {
          href: gh.getAttribute('href') || '',
          target: gh.getAttribute('target') || '',
          text: (gh.textContent || '').trim(),
          hasSvg: !!gh.querySelector('svg'),
          bg: ghSt?.backgroundColor || '',
          color: ghSt?.color || '',
        } : null,
      };
    })()`);

    t.ok('1. Desktop dark 1a visita: zero erros JS', b.errs.length === 0, b.errs[0] || '');
    t.ok(
      '1. Desktop dark 1a visita: todas as imagens carregadas',
      v1 && v1.imgCount > 0 && v1.brokenImgs.length === 0,
      v1 ? `total=${v1.imgCount}, quebradas=${JSON.stringify(v1.brokenImgs)}` : 'sem dados'
    );
    t.ok(
      '1. Desktop dark 1a visita: zero overflow horizontal (1440px)',
      v1 && v1.scrollWidth <= v1.innerWidth,
      v1 ? `${v1.scrollWidth} <= ${v1.innerWidth}` : ''
    );
    t.ok(
      '1. Desktop dark 1a visita: slogan #1 exato',
      v1 && v1.heroTitle === 'Every model wins its own chart. Test it on your code.',
      v1 ? v1.heroTitle : ''
    );
    t.ok(
      '1. Desktop dark 1a visita: meta theme-color #09090B',
      v1 && v1.themeColor.toUpperCase() === '#09090B',
      v1 ? v1.themeColor : ''
    );
    t.ok(
      '1. Desktop dark 1a visita: sem modelmark, Cursor CLI ou Aider',
      v1 && v1.forbidden.length === 0,
      v1 ? JSON.stringify(v1.forbidden) : ''
    );
    t.ok(
      '1. Desktop dark 1a visita: #harnessGrid tem exatamente 4 cards',
      v1 && v1.harnessCount === 4,
      v1 ? `count=${v1.harnessCount}` : ''
    );
    t.ok(
      '1. Desktop dark 1a visita: botão GitHub com logo, link do repo e tema invertido (branco/preto)',
      v1 && v1.github &&
        v1.github.href === 'https://github.com/KillanovX/crucible' &&
        v1.github.target === '_blank' &&
        v1.github.text === 'GitHub' &&
        v1.github.hasSvg &&
        v1.github.bg === 'rgb(255, 255, 255)' &&
        v1.github.color === 'rgb(9, 9, 11)',
      v1 ? JSON.stringify(v1.github) : ''
    );

    if (shotsDir) {
      await b.ev(`window.scrollTo({ top: 0, behavior: 'instant' })`);
      await b.sleep(300);
      await b.shot(path.join(shotsDir, 'landing-desktop-dark.png'));
    }

    // =========================================================================
    // 2. Reload — rotação de slogans
    // =========================================================================
    await b.go(`${base}/landing/`);
    const slogan2 = await b.ev(`(document.getElementById('heroTitle')?.textContent || '').trim()`);
    t.ok('2. Reload: zero erros JS', b.errs.length === 0, b.errs[0] || '');
    t.ok(
      '2. Reload: slogan #2 exibido após recarregar',
      slogan2 === 'Cool benchmarks. Now run it on your code.',
      slogan2
    );

    // =========================================================================
    // 3. Interações do Simulador + Atalho de teclado sem animação (0ms)
    // =========================================================================
    await b.ev(`document.querySelector('#demoHistory button[data-scenario="dashboard"]')?.click()`);
    await b.sleep(250);
    const dashState = await b.ev(`(() => ({
      summary: (document.getElementById('demoSummary')?.textContent || '').trim(),
      cardsText: (document.getElementById('demoCards')?.innerText || '').trim(),
      activeBtn: document.querySelector('#demoHistory button.is-active')?.dataset.scenario || '',
    }))()`);
    t.ok(
      '3. Simulador: cenário dashboard atualizou resumo e cards',
      dashState &&
        dashState.activeBtn === 'dashboard' &&
        /Revenue dashboard|Prompt 04/i.test(dashState.summary) &&
        /640x280|Amount|Turn 2/i.test(dashState.cardsText),
      dashState ? dashState.summary : ''
    );

    await b.ev(`document.querySelector('#demoSeg button[data-view="table"]')?.click()`);
    await b.sleep(250);
    await b.ev(`document.querySelector('#demoTableWrap .th-sort[data-sort="costNum"]')?.click()`);
    await b.sleep(100);
    const sortState = await b.ev(`(() => {
      const btn = document.querySelector('#demoTableWrap .th-sort[data-sort="costNum"]');
      const th = btn?.closest('th');
      const wrap = document.getElementById('demoTableWrap');
      return {
        visible: !!wrap && !wrap.classList.contains('hidden'),
        ariaSort: th?.getAttribute('aria-sort') || '',
      };
    })()`);
    t.ok(
      '3. Simulador: aba table + ordenação por costNum com aria-sort="ascending"',
      sortState && sortState.visible && sortState.ariaSort === 'ascending',
      JSON.stringify(sortState)
    );

    await b.ev(`document.querySelector('#demoSeg button[data-view="pareto"]')?.click()`);
    await b.sleep(250);
    const miniParetoOk = await b.ev(`(() => {
      const wrap = document.getElementById('demoParetoWrap');
      const svg = document.querySelector('#demoParetoChart svg');
      return !!wrap && !wrap.classList.contains('hidden') && !!svg && svg.querySelectorAll('circle.pt').length > 0;
    })()`);
    t.ok('3. Simulador: aba pareto renderizou SVG em #demoParetoChart', !!miniParetoOk);

    await b.ev(`document.querySelector('#demoSeg button[data-view="cards"]')?.click()`);
    await b.sleep(250);
    const kbdBlind = await b.ev(`(() => {
      const stage = document.getElementById('stageBody');
      let sawSwapping = false;
      const mo = new MutationObserver(() => {
        if (stage && stage.classList.contains('is-swapping')) sawSwapping = true;
      });
      if (stage) mo.observe(stage, { attributes: true, attributeFilter: ['class'] });
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', bubbles: true }));
      const hasSwappingNow = !!stage && stage.classList.contains('is-swapping');
      const cardsText = document.getElementById('demoCards')?.innerText || '';
      const switchChecked = !!document.getElementById('demoBlind')?.checked;
      mo.disconnect();
      return {
        blindActive: /Model A|Modelo A/.test(cardsText) && switchChecked,
        sawSwapping: sawSwapping || hasSwappingNow,
        hasNoAnim: !!stage && stage.classList.contains('no-anim'),
      };
    })()`);
    t.ok(
      '3. Simulador: tecla "b" ativou modo cego sem .is-swapping (0ms)',
      kbdBlind && kbdBlind.blindActive && !kbdBlind.sawSwapping,
      JSON.stringify(kbdBlind)
    );
    t.ok('3. Simulador: zero erros JS nas interações', b.errs.length === 0, b.errs[0] || '');

    // =========================================================================
    // 4. Seção Fronteira de Pareto (#decisao)
    // =========================================================================
    await b.ev(`document.getElementById('decisao')?.scrollIntoView({ behavior: 'instant', block: 'start' })`);
    await b.sleep(250);

    const paretoBefore = await b.ev(`(() => {
      const chart = document.getElementById('paretoChart');
      const pts = chart ? chart.querySelectorAll('.pt').length : 0;
      const frontPts = chart ? chart.querySelectorAll('.pt.front').length : 0;
      const hit = chart?.querySelector('.hit[data-id="neon"]') || chart?.querySelector('.hit');
      const r = hit ? hit.getBoundingClientRect() : null;
      return {
        pts,
        frontPts,
        verdict: (document.getElementById('paretoVerdict')?.textContent || '').trim(),
        hitCenter: r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null,
      };
    })()`);

    t.ok(
      '4. Pareto: renderizou pontos .pt e fronteira .pt.front',
      paretoBefore && paretoBefore.pts >= 5 && paretoBefore.frontPts >= 2,
      paretoBefore ? `pts=${paretoBefore.pts}, front=${paretoBefore.frontPts}` : ''
    );

    if (paretoBefore && paretoBefore.hitCenter) {
      await b.send('Input.dispatchMouseEvent', {
        type: 'mouseMoved',
        x: Math.round(paretoBefore.hitCenter.x),
        y: Math.round(paretoBefore.hitCenter.y),
      });
      await b.sleep(150);
    }

    const tipVisible = await b.ev(`(() => {
      const tip = document.querySelector('#paretoChart .pareto-tip');
      if (!tip) return { exists: false };
      const st = getComputedStyle(tip);
      const r = tip.getBoundingClientRect();
      return {
        exists: true,
        hiddenClass: tip.classList.contains('hidden'),
        display: st.display,
        opacity: parseFloat(st.opacity),
        w: Math.round(r.width),
        h: Math.round(r.height),
        text: (tip.innerText || '').trim().slice(0, 80),
      };
    })()`);
    t.ok(
      '4. Pareto: hover via CDP sobre .hit abriu tooltip .pareto-tip visível',
      tipVisible && tipVisible.exists && !tipVisible.hiddenClass && tipVisible.display !== 'none' && tipVisible.w > 0 && tipVisible.h > 0,
      JSON.stringify(tipVisible)
    );

    await b.ev(`document.querySelector('#paretoSeg button[data-goal="speed"]')?.click()`);
    await b.sleep(250);
    const verdictAfter = await b.ev(`(document.getElementById('paretoVerdict')?.textContent || '').trim()`);
    t.ok(
      '4. Pareto: clique em speed atualizou #paretoVerdict',
      !!verdictAfter && verdictAfter !== paretoBefore.verdict && /18s|28s|38s/.test(verdictAfter),
      verdictAfter
    );

    // Reabrir tooltip após trocar para speed para o screenshot mostrar o tooltip estilizado também
    const speedHit = await b.ev(`(() => {
      const hit = document.querySelector('#paretoChart .hit[data-id="neon"]') || document.querySelector('#paretoChart .hit');
      if (!hit) return null;
      const r = hit.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    if (speedHit) {
      await b.send('Input.dispatchMouseEvent', {
        type: 'mouseMoved',
        x: Math.round(speedHit.x),
        y: Math.round(speedHit.y),
      });
      await b.sleep(200);
    }
    if (shotsDir) {
      await b.shot(path.join(shotsDir, 'landing-pareto-dark.png'));
    }

    // =========================================================================
    // 5. Tema light + Idioma PT via #langSeg
    // =========================================================================
    await b.ev(`window.scrollTo({ top: 0, behavior: 'instant' })`);
    await b.sleep(150);
    await b.ev(`document.getElementById('themeToggle')?.click()`);
    await b.sleep(260);

    const lightState = await b.ev(`(() => {
      const gh = document.getElementById('githubBtn');
      const ghSt = gh ? getComputedStyle(gh) : null;
      return {
        dataTheme: document.documentElement.getAttribute('data-theme'),
        themeColor: document.getElementById('themeColorMeta')?.getAttribute('content') || '',
        ghBg: ghSt?.backgroundColor || '',
        ghColor: ghSt?.color || '',
      };
    })()`);
    t.ok(
      '5. Light theme: data-theme="light" e #themeColorMeta="#F3F3F5"',
      lightState && lightState.dataTheme === 'light' && lightState.themeColor.toUpperCase() === '#F3F3F5',
      JSON.stringify(lightState)
    );
    t.ok(
      '5. Light theme: botão GitHub preto com texto/logo brancos',
      lightState && lightState.ghBg === 'rgb(9, 9, 11)' && lightState.ghColor === 'rgb(255, 255, 255)',
      JSON.stringify(lightState)
    );

    await b.ev(`document.querySelector('#langSeg button[data-lang="pt"]')?.click()`);
    await b.sleep(300);

    const ptState = await b.ev(`(() => ({
      lang: document.documentElement.lang,
      heroTitle: (document.getElementById('heroTitle')?.textContent || '').trim(),
      verdict: (document.getElementById('paretoVerdict')?.textContent || '').trim(),
      harnesses: (document.getElementById('harnessGrid')?.innerText || '').trim(),
      hasReplacementChar: (document.body.innerText || '').includes('\\uFFFD'),
    }))()`);
    t.ok('5. Idioma PT: document.documentElement.lang === "pt-BR"', ptState && ptState.lang === 'pt-BR', ptState?.lang);
    t.ok(
      '5. Idioma PT: #heroTitle traduzido em português sem caracteres quebrados',
      ptState &&
        ptState.heroTitle === 'Benchmark bonito. Agora roda no seu código.' &&
        !ptState.hasReplacementChar,
      ptState?.heroTitle
    );
    t.ok(
      '5. Idioma PT: #paretoVerdict e #harnessGrid traduzidos',
      ptState &&
        /fecha em|enquanto|aprovação/i.test(ptState.verdict) &&
        /Estrito e verificável/i.test(ptState.harnesses) &&
        /Parcial/i.test(ptState.harnesses),
      ptState ? ptState.verdict.slice(0, 70) : ''
    );
    t.ok('5. Light + PT: zero erros JS', b.errs.length === 0, b.errs[0] || '');

    if (shotsDir) {
      await b.ev(`window.scrollTo({ top: 0, behavior: 'instant' })`);
      await b.sleep(250);
      await b.shot(path.join(shotsDir, 'landing-desktop-light-pt.png'));
    }

    // =========================================================================
    // 6. Mobile 360x740, tema dark, EN
    // =========================================================================
    await setViewport(360, 740, true, 2);
    await b.ev(`document.querySelector('#langSeg button[data-lang="en"]')?.click()`);
    await b.ev(`document.getElementById('themeToggle')?.click()`);
    await b.ev(`window.scrollTo({ top: 0, behavior: 'instant' })`);
    await b.sleep(350);

    const mobState = await b.ev(`(() => {
      const btn = document.querySelector('.btn-primary');
      return {
        dataTheme: document.documentElement.getAttribute('data-theme'),
        lang: document.documentElement.lang,
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        touchAction: btn ? getComputedStyle(btn).touchAction : '',
      };
    })()`);
    t.ok(
      '6. Mobile 360x740: tema dark e idioma EN restaurados',
      mobState && mobState.dataTheme === 'dark' && mobState.lang === 'en',
      JSON.stringify(mobState)
    );
    t.ok(
      '6. Mobile 360x740: zero overflow horizontal',
      mobState && mobState.scrollWidth <= mobState.innerWidth,
      mobState ? `${mobState.scrollWidth} <= ${mobState.innerWidth}` : ''
    );
    t.ok(
      '6. Mobile 360x740: .btn-primary tem touch-action: manipulation',
      mobState && mobState.touchAction === 'manipulation',
      mobState?.touchAction
    );
    t.ok('6. Mobile 360x740: zero erros JS', b.errs.length === 0, b.errs[0] || '');

    if (shotsDir) {
      await b.shot(path.join(shotsDir, 'landing-mobile-dark.png'));
    }

    // =========================================================================
    // 7. Stress test break-ui (?stress=1 em 360x740 e 1440x900)
    // =========================================================================
    await b.go(`${base}/landing/?stress=1`);
    await b.sleep(250);
    const stressMob = await b.ev(`(() => {
      const summary = (document.getElementById('demoSummary')?.textContent || '').trim();
      const body = document.body.innerText || '';
      return {
        summary,
        hasSingular: /\\b1 instance\\b/.test(summary) && !/\\b1 instances\\b/.test(body),
        hasCost: body.includes('$12.84'),
        hasZeroTests: body.includes('0 / 16'),
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      };
    })()`);
    t.ok('7. Stress 360x740: zero erros JS', b.errs.length === 0, b.errs[0] || '');
    t.ok(
      '7. Stress 360x740: Intl.PluralRules usa singular ("1 instance", sem "1 instances")',
      stressMob && stressMob.hasSingular,
      stressMob?.summary
    );
    t.ok(
      '7. Stress 360x740: renderiza "$12.84" e "0 / 16"',
      stressMob && stressMob.hasCost && stressMob.hasZeroTests,
      JSON.stringify({ cost: stressMob?.hasCost, zero: stressMob?.hasZeroTests })
    );
    t.ok(
      '7. Stress 360x740: zero overflow horizontal',
      stressMob && stressMob.scrollWidth <= stressMob.innerWidth,
      stressMob ? `${stressMob.scrollWidth} <= ${stressMob.innerWidth}` : ''
    );

    if (shotsDir) {
      await b.ev(`document.querySelector('.app-window')?.scrollIntoView({ behavior: 'instant', block: 'start' })`);
      await b.sleep(200);
      await b.shot(path.join(shotsDir, 'landing-stress-mobile.png'));
    }

    await setViewport(1440, 900, false, 1);
    await b.sleep(300);
    const stressDesk = await b.ev(`({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    })`);
    t.ok(
      '7. Stress 1440x900: zero overflow horizontal',
      stressDesk && stressDesk.scrollWidth <= stressDesk.innerWidth,
      stressDesk ? `${stressDesk.scrollWidth} <= ${stressDesk.innerWidth}` : ''
    );
    t.ok('7. Stress 1440x900: zero erros JS', b.errs.length === 0, b.errs[0] || '');

    // =========================================================================
    // 8. Reduced motion (prefers-reduced-motion: reduce)
    // =========================================================================
    await b.send('Emulation.setEmulatedMedia', {
      features: [
        { name: 'prefers-color-scheme', value: 'dark' },
        { name: 'prefers-reduced-motion', value: 'reduce' },
      ],
    });
    await b.go(`${base}/landing/`);
    await b.ev(`document.getElementById('como-funciona')?.scrollIntoView({ behavior: 'instant', block: 'start' })`);
    await b.sleep(400);

    const rmState = await b.ev(`(async () => {
      const img = document.querySelector('#como-funciona picture img');
      if (!img) return { found: false };
      img.loading = 'eager';
      if (!(img.complete && img.naturalWidth > 0)) {
        await new Promise((res) => {
          img.addEventListener('load', res, { once: true });
          img.addEventListener('error', res, { once: true });
          setTimeout(res, 4000);
        });
      }
      return {
        found: true,
        complete: img.complete,
        naturalWidth: img.naturalWidth,
        currentSrc: img.currentSrc || '',
      };
    })()`);
    t.ok('8. Reduced motion: zero erros JS', b.errs.length === 0, b.errs[0] || '');
    t.ok(
      '8. Reduced motion: <picture> resolveu para feature-timeline-diff-poster.png',
      rmState && rmState.found && rmState.complete && rmState.naturalWidth > 0 && rmState.currentSrc.includes('feature-timeline-diff-poster.png'),
      JSON.stringify(rmState)
    );
  } catch (e) {
    t.ok('execução sem erro', false, String((e && e.message) || e));
  } finally {
    await b.close();
    await stopServer(s);
    await cleanup(app);
  }

  t.end();
  process.exit(process.exitCode || 0);
})();
