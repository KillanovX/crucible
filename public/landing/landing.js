// Crucible Landing Page — interatividade refinada sem dependencias externas.
(function () {
  const ROOT = document.documentElement;
  const THEME_KEY = 'mm.theme';

  // ---------------- MICRO-TOAST (ESTILO SONNER) ----------------
  function showToast(msg) {
    const host = document.getElementById('toaster');
    if (!host) return;
    while (host.children.length >= 3) host.firstElementChild.remove();
    const el = document.createElement('div');
    el.className = 'toast';
    el.setAttribute('role', 'status');
    el.textContent = msg;
    host.appendChild(el);

    let timer = null;
    let remaining = 2600;
    let started = Date.now();
    let paused = false;

    const close = () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVis);
      if (el.classList.contains('is-leaving')) return;
      el.classList.add('is-leaving');
      setTimeout(() => el.remove(), 220);
    };
    const start = () => { if (paused || remaining <= 0) return; started = Date.now(); timer = setTimeout(close, remaining); };
    const pause = () => { if (paused) return; paused = true; clearTimeout(timer); remaining -= Date.now() - started; };
    const resume = () => { if (!paused) return; paused = false; if (remaining <= 0) close(); else start(); };
    const onVis = () => { document.hidden ? pause() : resume(); };

    el.addEventListener('pointerenter', pause);
    el.addEventListener('pointerleave', resume);
    el.addEventListener('click', close);
    document.addEventListener('visibilitychange', onVis);
    start();
  }

  // ---------------- TEMA CLARO / ESCURO ----------------
  const themeBtn = document.getElementById('themeToggle');
  const sunIcon = '<svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="3"/><path d="M8 1.5v1.5M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M12.6 3.4l-1.1 1.1M4.5 11.5l-1.1 1.1"/></svg>';
  const moonIcon = '<svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M13.2 9.8A5.5 5.5 0 0 1 6.2 2.8a5.5 5.5 0 1 0 7 7z"/></svg>';

  function effectiveTheme() {
    const attr = ROOT.getAttribute('data-theme');
    if (attr === 'dark' || attr === 'light') return attr;
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }

  function applyTheme(theme) {
    if (theme === 'dark' || theme === 'light') {
      ROOT.setAttribute('data-theme', theme);
      try { localStorage.setItem(THEME_KEY, theme); } catch {}
    }
    if (themeBtn) {
      const dark = effectiveTheme() === 'dark';
      themeBtn.innerHTML = dark ? sunIcon : moonIcon;
      themeBtn.setAttribute('aria-label', dark ? 'Mudar para tema claro' : 'Mudar para tema escuro');
      themeBtn.setAttribute('title', dark ? 'Tema claro' : 'Tema escuro');
    }
  }

  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'dark' || saved === 'light') ROOT.setAttribute('data-theme', saved);
  } catch {}
  applyTheme(ROOT.getAttribute('data-theme'));

  if (themeBtn) {
    themeBtn.addEventListener('click', () => {
      applyTheme(effectiveTheme() === 'dark' ? 'light' : 'dark');
    });
  }

  // ---------------- CONTROLE SEGMENTADO COM CLIP-PATH ----------------
  function enhanceSegmented(seg) {
    if (!seg || seg._mm) return;
    const btns = [...seg.querySelectorAll('button')];
    if (!btns.length) return;
    seg.classList.add('seg-enhanced');
    const layer = document.createElement('div');
    layer.className = 'seg-active-layer';
    layer.setAttribute('aria-hidden', 'true');
    for (const b of btns) {
      const span = document.createElement('span');
      span.className = 'seg-copy';
      span.textContent = b.textContent;
      layer.appendChild(span);
    }
    seg.appendChild(layer);

    const sync = (instant = false) => {
      if (!seg.clientWidth) return;
      const active = btns.find((b) => b.getAttribute('aria-pressed') === 'true') || btns[0];
      const left = active.offsetLeft;
      const right = seg.clientWidth - (active.offsetLeft + active.offsetWidth);
      const clip = `inset(4px ${Math.max(4, right)}px 4px ${Math.max(4, left)}px round 999px)`;
      if (instant) {
        layer.style.transition = 'none';
        layer.style.clipPath = clip;
        void layer.offsetWidth;
        layer.style.transition = '';
      } else {
        layer.style.clipPath = clip;
      }
    };

    const mo = new MutationObserver(() => sync(false));
    for (const b of btns) mo.observe(b, { attributes: true, attributeFilter: ['aria-pressed'] });
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => sync(true)).observe(seg);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => sync(true));
    sync(true);
    seg._mm = { sync };
  }

  // ---------------- DEMO DO BENCHMARK NA JANELA DO HERO ----------------
  const DEMO_INSTANCES = [
    {
      provider: 'Claude Code',
      model: 'Opus 5.5 · high · Só o modelo',
      isolation: 'Garantido',
      isolationWarn: false,
      time: '1m42s',
      tokens: '64,2k / 9,8k',
      cost: '$0,48',
      costKind: 'exato',
      tests: '16 / 16',
      checks: [
        ['Passou', 'POST /tasks retorna 201 com id'],
        ['Passou', 'GET /tasks?status=done filtra'],
        ['Passou', 'PATCH valida titulo vazio (400)'],
      ],
      note: 'Sem vazamento de contexto global',
    },
    {
      provider: 'Antigravity (agy)',
      model: 'Gemini 4 Neon · high · Só o modelo',
      isolation: 'Parcial',
      isolationWarn: true,
      time: '1m08s',
      tokens: '51,6k / 7,4k',
      cost: '~$0,29',
      costKind: 'estimado',
      tests: '15 / 16',
      checks: [
        ['Passou', 'POST /tasks retorna 201 com id'],
        ['Passou', 'GET /tasks?status=done filtra'],
        ['Falhou', 'DELETE sem id retornou 500'],
      ],
      note: 'Sem flag para bloquear ~/.gemini',
    },
    {
      provider: 'Codex CLI',
      model: 'GPT-5 Codex · medium · Só o modelo',
      isolation: 'Parcial',
      isolationWarn: true,
      time: '1m29s',
      tokens: '58,9k / 8,1k',
      cost: '~$0,34',
      costKind: 'estimado',
      tests: '16 / 16',
      checks: [
        ['Passou', 'POST /tasks retorna 201 com id'],
        ['Passou', 'GET /tasks?status=done filtra'],
        ['Passou', 'PATCH valida titulo vazio (400)'],
      ],
      note: 'Sandbox workspace-write ativo',
    },
  ];

  const BLIND_ORDER = [1, 2, 0];
  let demoView = 'cards';
  let blindOn = false;
  let swapTimer = null;

  const stageBody = document.getElementById('stageBody');
  const cardsHost = document.getElementById('demoCards');
  const tableHost = document.getElementById('demoTableWrap');
  const tableBody = document.getElementById('demoTableBody');
  const blindSwitch = document.getElementById('demoBlind');
  const dockBlindBtn = document.getElementById('dockBlindBtn');
  const dockViewBtn = document.getElementById('dockViewBtn');
  const demoSeg = document.getElementById('demoSeg');
  const segButtons = document.querySelectorAll('#demoSeg button[data-view]');
  const demoSummary = document.getElementById('demoSummary');

  enhanceSegmented(demoSeg);

  function orderedDemoRows() {
    const order = blindOn ? BLIND_ORDER : [0, 1, 2];
    return order.map((idx, pos) => ({
      ...DEMO_INSTANCES[idx],
      displayBlind: `Modelo ${String.fromCharCode(65 + pos)}`,
    }));
  }

  function paintDemo() {
    const rows = orderedDemoRows();

    if (demoSummary) {
      demoSummary.textContent = blindOn
        ? 'Avaliação às cegas ativa: nomes, provedores e custos ocultos até você desligar'
        : 'Prompt 06 · API de tarefas · 16 testes HTTP automáticos · ordem original';
    }

    if (dockBlindBtn) dockBlindBtn.classList.toggle('is-active', blindOn);
    if (blindSwitch && blindSwitch.checked !== blindOn) blindSwitch.checked = blindOn;

    if (cardsHost) {
      cardsHost.classList.toggle('hidden', demoView !== 'cards');
      cardsHost.innerHTML = rows.map((r) => {
        const title = blindOn ? r.displayBlind : r.provider;
        const sub = blindOn ? 'Identidade e custo ocultos no modo cego' : r.model;
        const costVal = blindOn ? 'Oculto' : `${r.cost} (${r.costKind})`;
        const isoVal = blindOn ? 'Oculto' : r.isolation;
        const isoClass = !blindOn && r.isolationWarn ? ' text-warning' : '';
        const footLeft = blindOn ? 'Ordem aleatória ativa' : r.note;
        const checksHtml = r.checks.map(([st, name]) => {
          const cls = st === 'Passou' ? 'text-success' : 'text-danger';
          return `<li><span class="${cls}">${st}</span><span class="tr-name">${name}</span></li>`;
        }).join('');

        return `
          <article class="icard">
            <div class="icard-head">
              <div>
                <div class="icard-title">${title}</div>
                <div class="icard-sub">${sub}</div>
              </div>
              <span class="st">Concluído</span>
            </div>
            <div class="thumb">
              <div class="tr-head">Testes automáticos: <span class="num">${r.tests}</span></div>
              <ul class="tr-list">${checksHtml}</ul>
            </div>
            <div class="stats">
              <div><span class="k">Tempo</span><span class="v">${r.time}</span></div>
              <div><span class="k">Testes</span><span class="v">${r.tests}</span></div>
              <div><span class="k">Entrada / saída</span><span class="v">${r.tokens}</span></div>
              <div><span class="k">Custo</span><span class="v">${costVal}</span></div>
            </div>
            <div class="icard-foot">
              <span>${footLeft}</span>
              <span class="${isoClass}">${isoVal}</span>
            </div>
          </article>
        `;
      }).join('');
    }

    if (tableHost && tableBody) {
      tableHost.classList.toggle('hidden', demoView !== 'table');
      tableBody.innerHTML = rows.map((r) => `
        <tr>
          <td class="strong">${blindOn ? r.displayBlind : r.provider}</td>
          <td class="c2">${blindOn ? 'Oculto no modo cego' : r.model}</td>
          <td class="${!blindOn && r.isolationWarn ? 'text-warning' : 'c2'}">${blindOn ? 'Oculto' : r.isolation}</td>
          <td class="r">${r.time}</td>
          <td class="r">${r.tokens}</td>
          <td class="r">${blindOn ? 'Oculto' : r.cost}</td>
          <td class="r">${r.tests}</td>
        </tr>
      `).join('');
    }
  }

  function renderDemoMasked() {
    if (!stageBody) { paintDemo(); return; }
    clearTimeout(swapTimer);
    stageBody.classList.add('is-swapping');
    swapTimer = setTimeout(() => {
      paintDemo();
      requestAnimationFrame(() => stageBody.classList.remove('is-swapping'));
    }, 90);
  }

  function setDemoView(nextView) {
    if (demoView === nextView) return;
    demoView = nextView;
    segButtons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === nextView)));
    renderDemoMasked();
  }

  function toggleBlind(announce) {
    blindOn = !blindOn;
    renderDemoMasked();
    if (announce) {
      showToast(blindOn ? 'Avaliação às cegas ativada — ordem sorteada' : 'Identidades dos modelos reveladas');
    }
  }

  segButtons.forEach((btn) => {
    btn.addEventListener('click', () => setDemoView(btn.dataset.view));
  });

  if (blindSwitch) {
    blindSwitch.addEventListener('change', () => {
      blindOn = blindSwitch.checked;
      renderDemoMasked();
      showToast(blindOn ? 'Avaliação às cegas ativada — ordem sorteada' : 'Identidades dos modelos reveladas');
    });
  }

  if (dockBlindBtn) dockBlindBtn.addEventListener('click', () => toggleBlind(true));
  if (dockViewBtn) dockViewBtn.addEventListener('click', () => setDemoView(demoView === 'cards' ? 'table' : 'cards'));

  // Tooltips do micro-dock: delay na 1a interacao, instantaneo nos vizinhos.
  const winDock = document.getElementById('winDock');
  let dockTipTimer = null;
  if (winDock) {
    winDock.addEventListener('pointerover', (e) => {
      if (!e.target.closest('[data-tip]')) return;
      clearTimeout(dockTipTimer);
      if (!winDock.dataset.instant) {
        dockTipTimer = setTimeout(() => { winDock.dataset.instant = '1'; }, 240);
      }
    });
    winDock.addEventListener('pointerleave', () => {
      clearTimeout(dockTipTimer);
      delete winDock.dataset.instant;
    });
  }

  paintDemo();

  // ---------------- SELETOR DE MODOS DE ISOLAMENTO ----------------
  const MODE_DATA = {
    pure: {
      note: 'Testa apenas o modelo com o prompt e as regras do workspace (CLAUDE.md, AGENTS.md, GEMINI.md). Só o Claude Code verifica o que carregou na saída.',
      rows: [
        ['Claude Code', 'Garantido', 'ok', '--setting-sources project --strict-mcp-config --disable-slash-commands', 'Lê plugins, skills e MCP carregados na sessão e avisa se algo vazar.'],
        ['Antigravity (agy)', 'Parcial', 'warn', '--disable-slash-commands', 'Não há flag para desligar contexto global (~/.gemini, ~/.agents/skills).'],
        ['Codex CLI', 'Parcial', 'warn', 'exec --json --skip-git-repo-check', 'Lê ~/.codex/AGENTS.md e config.toml se existirem na máquina.'],
        ['OpenCode', 'Parcial', 'warn', 'run --format json --archived', 'Sem flag para bloquear ~/.config/opencode; registrado como parcial.'],
      ],
    },
    skills: {
      note: 'Mantém o isolamento do modo Só o modelo e injeta apenas as skills e plugins selecionados naquela instância dentro da pasta isolada da execução.',
      rows: [
        ['Claude Code', 'Garantido', 'ok', '--setting-sources project --strict-mcp-config + --plugin-dir', 'Copia skills para .claude/skills e ativa só os plugins marcados.'],
        ['Antigravity (agy)', 'Parcial', 'warn', 'Copia skills escolhidas para .agents/skills', 'Skills escolhidas entram na pasta do run; contexto global não é bloqueado.'],
        ['Codex CLI', 'Parcial', 'warn', 'Copia skills escolhidas para .agents/skills', 'Skills da rodada ficam disponíveis no workspace isolado.'],
        ['OpenCode', 'Parcial', 'warn', 'Copia skills escolhidas para .agents/skills', 'Skills selecionadas são copiadas para a pasta da instância.'],
      ],
    },
    full: {
      note: 'Usa seu ambiente completo de trabalho (CLAUDE.md global, MCPs configurados, plugins e skills da máquina) para medir o fluxo real do dia a dia.',
      rows: [
        ['Claude Code', 'Sem isolamento', 'muted', 'Configuração global do usuário', 'Carrega todos os plugins, MCPs e instruções globais ativos.'],
        ['Antigravity (agy)', 'Sem isolamento', 'muted', 'Configuração global do usuário', 'Mantém skills globais e servidores MCP do ambiente local.'],
        ['Codex CLI', 'Sem isolamento', 'muted', 'Configuração global do usuário', 'Mantém AGENTS.md e MCPs definidos em ~/.codex/config.toml.'],
        ['OpenCode', 'Sem isolamento', 'muted', 'Configuração global do usuário', 'Mantém configurações e skills de ~/.config/opencode.'],
      ],
    },
  };

  const modeSeg = document.getElementById('modeSeg');
  const modeSegButtons = document.querySelectorAll('#modeSeg button[data-mode]');
  const modeNote = document.getElementById('modeNote');
  const modeBody = document.getElementById('modeBody');
  const modeTableWrap = document.getElementById('modeTableWrap');
  let modeTimer = null;

  enhanceSegmented(modeSeg);

  function paintMode(modeKey) {
    const data = MODE_DATA[modeKey] || MODE_DATA.pure;
    if (modeNote) modeNote.textContent = data.note;
    if (modeBody) {
      modeBody.innerHTML = data.rows.map(([cli, status, tone, flags, detail]) => {
        const cls = tone === 'warn' ? 'text-warning' : tone === 'ok' ? 'text-success' : 'c2';
        return `
          <tr>
            <td class="strong">${cli}</td>
            <td class="${cls}">${status}</td>
            <td><code>${flags}</code></td>
            <td class="c2">${detail}</td>
          </tr>
        `;
      }).join('');
    }
  }

  modeSegButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.getAttribute('aria-pressed') === 'true') return;
      modeSegButtons.forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
      if (!modeTableWrap) { paintMode(btn.dataset.mode); return; }
      clearTimeout(modeTimer);
      modeTableWrap.classList.add('is-swapping');
      modeTimer = setTimeout(() => {
        paintMode(btn.dataset.mode);
        requestAnimationFrame(() => modeTableWrap.classList.remove('is-swapping'));
      }, 90);
    });
  });

  paintMode('pure');

  // ---------------- COPIAR COMANDOS (COM MORPH + TOAST) ----------------
  const copyBtn = document.getElementById('copyCmdBtn');
  const copyLabel = document.getElementById('copyCmdSwap');
  const dockCopyBtn = document.getElementById('dockCopyBtn');
  const cmdBlock = document.getElementById('installCmds');
  const copySvg = '<svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><rect x="5" y="5" width="8" height="8" rx="1.5"/><path d="M3 11V3.5A1.5 1.5 0 0 1 4.5 2H11"/></svg>';
  const checkSvg = '<svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5l3 3 6-6"/></svg>';
  let copyTimer = null;

  async function copyInstallCommands() {
    if (!cmdBlock) return false;
    const text = cmdBlock.textContent.trim();
    let copied = false;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        copied = true;
      } catch {}
    }
    if (!copied) {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { copied = document.execCommand('copy'); } catch {}
      ta.remove();
    }
    if (copied) {
      showToast('Comandos copiados para a área de transferência');
      if (copyLabel) {
        clearTimeout(copyTimer);
        copyLabel.classList.add('is-swapping');
        setTimeout(() => {
          copyLabel.innerHTML = `${checkSvg}<span>Comandos copiados</span>`;
          copyLabel.classList.remove('is-swapping');
        }, 90);
        copyTimer = setTimeout(() => {
          copyLabel.classList.add('is-swapping');
          setTimeout(() => {
            copyLabel.innerHTML = `${copySvg}<span>Copiar comandos</span>`;
            copyLabel.classList.remove('is-swapping');
          }, 90);
        }, 2000);
      }
    }
    return copied;
  }

  if (copyBtn) copyBtn.addEventListener('click', copyInstallCommands);
  if (dockCopyBtn) dockCopyBtn.addEventListener('click', copyInstallCommands);

  // ---------------- SCROLL REVEAL ECONOMICO ----------------
  const reveals = document.querySelectorAll('.reveal');
  if ('IntersectionObserver' in window && reveals.length) {
    const io = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.add('is-in');
        io.unobserve(entry.target);
      }
    }, { threshold: 0.1 });
    for (const el of reveals) io.observe(el);
  } else {
    for (const el of reveals) el.classList.add('is-in');
  }
})();
