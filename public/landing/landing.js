// Crucible Landing Page — interactive controller (zero external dependencies).
// Depends on window.CRUCIBLE_LANDING_DATA from ./landing-data.js.
(function () {
  const DATA = window.CRUCIBLE_LANDING_DATA;
  if (!DATA) return;

  const ROOT = document.documentElement;
  const THEME_KEY = 'mm.theme';
  const LANG_KEY = 'crucible.lang';
  const SLOGAN_KEY = 'crucible.sloganIdx';

  const URL_PARAMS = new URLSearchParams(window.location.search);
  const IS_STRESS = URL_PARAMS.get('stress') === '1';

  // ---------------- SAFE STORAGE & HELPERS ----------------
  function storageGet(key) {
    try { return localStorage.getItem(key); } catch { return null; }
  }

  function storageSet(key, val) {
    try { localStorage.setItem(key, val); } catch {}
  }

  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // ---------------- LANGUAGE, SLOGAN ROTATION & FORMATTING ----------------
  let currentLang = 'en';
  {
    const qLang = (URL_PARAMS.get('lang') || '').toLowerCase();
    if (qLang === 'pt' || qLang === 'en') {
      currentLang = qLang;
    } else {
      const savedLang = storageGet(LANG_KEY);
      if (savedLang === 'pt' || savedLang === 'en') currentLang = savedLang;
    }
  }

  let sloganIndex = 0;
  {
    const poolLen = (DATA.SLOGANS && DATA.SLOGANS.en && DATA.SLOGANS.en.length) || 1;
    const qSlogan = URL_PARAMS.get('slogan');
    if (qSlogan !== null && /^\d+$/.test(qSlogan)) {
      const parsed = parseInt(qSlogan, 10);
      sloganIndex = parsed >= 0 && parsed < poolLen ? parsed : 0;
    } else {
      const raw = storageGet(SLOGAN_KEY);
      if (raw === null) {
        sloganIndex = 0;
        storageSet(SLOGAN_KEY, String(1 % poolLen));
      } else {
        const parsed = parseInt(raw, 10);
        sloganIndex = Number.isInteger(parsed) && parsed >= 0 && parsed < poolLen ? parsed : 0;
        storageSet(SLOGAN_KEY, String((sloganIndex + 1) % poolLen));
      }
    }
  }

  function t(key) {
    const dict = DATA.I18N && DATA.I18N[currentLang];
    if (dict && Object.prototype.hasOwnProperty.call(dict, key)) return dict[key];
    const fallback = DATA.I18N && DATA.I18N.en;
    if (fallback && Object.prototype.hasOwnProperty.call(fallback, key)) return fallback[key];
    return key;
  }

  const pluralRulesCache = {};
  function plural(n, oneKey, otherKey) {
    const locale = currentLang === 'pt' ? 'pt-BR' : 'en-US';
    let rule = n === 1 ? 'one' : 'other';
    if (typeof Intl !== 'undefined' && typeof Intl.PluralRules === 'function') {
      if (!pluralRulesCache[locale]) pluralRulesCache[locale] = new Intl.PluralRules(locale);
      rule = pluralRulesCache[locale].select(n);
    }
    return `${n} ${rule === 'one' ? t(oneKey) : t(otherKey)}`;
  }

  function fmtDecimal(num, digits = 2) {
    const s = Number(num).toFixed(digits);
    return currentLang === 'pt' ? s.replace('.', ',') : s;
  }

  function fmtUsd(num, digits = 2, approx = false) {
    return `${approx ? '~' : ''}$${fmtDecimal(num, digits)}`;
  }

  function fmtPct(ratio) {
    return `${Math.round(Number(ratio) * 100)}%`;
  }

  function fmtSec(sec) {
    return `${Math.round(Number(sec))}s`;
  }

  // ---------------- SONNER-STYLE TOAST ----------------
  function showToast(msg) {
    const host = document.getElementById('toaster');
    if (!host || !msg) return;
    while (host.children.length >= 3) {
      const oldest = host.firstElementChild;
      if (oldest && typeof oldest._cleanup === 'function') oldest._cleanup();
      oldest.remove();
    }

    const el = document.createElement('div');
    el.className = 'toast';
    el.setAttribute('role', 'status');
    el.textContent = msg;
    host.appendChild(el);

    let timer = null;
    let remaining = 2600;
    let started = Date.now();
    let paused = false;

    const cleanup = () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVis);
    };

    const close = () => {
      cleanup();
      if (el.classList.contains('is-leaving')) return;
      el.classList.add('is-leaving');
      setTimeout(() => el.remove(), 220);
    };

    const start = () => {
      if (paused || remaining <= 0) return;
      started = Date.now();
      timer = setTimeout(close, remaining);
    };

    const pause = () => {
      if (paused) return;
      paused = true;
      clearTimeout(timer);
      remaining -= Date.now() - started;
    };

    const resume = () => {
      if (!paused) return;
      paused = false;
      if (remaining <= 0) close();
      else start();
    };

    const onVis = () => {
      if (document.hidden) pause();
      else resume();
    };

    el._cleanup = cleanup;
    el.addEventListener('pointerenter', pause);
    el.addEventListener('pointerleave', resume);
    el.addEventListener('click', close);
    document.addEventListener('visibilitychange', onVis);
    start();
  }

  // ---------------- THEME + META THEME-COLOR ----------------
  const themeBtn = document.getElementById('themeToggle');
  const themeColorMeta = document.getElementById('themeColorMeta') || document.querySelector('meta[name="theme-color"]');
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
      storageSet(THEME_KEY, theme);
    }
    const dark = effectiveTheme() === 'dark';
    if (themeColorMeta) {
      themeColorMeta.setAttribute('content', dark ? '#09090B' : '#F3F3F5');
    }
    if (themeBtn) {
      themeBtn.innerHTML = dark ? sunIcon : moonIcon;
      themeBtn.setAttribute('aria-label', dark ? t('theme.toLight') : t('theme.toDark'));
      themeBtn.setAttribute('title', dark ? t('theme.lightTitle') : t('theme.darkTitle'));
    }
  }

  {
    const savedTheme = storageGet(THEME_KEY);
    if (savedTheme === 'dark' || savedTheme === 'light') {
      ROOT.setAttribute('data-theme', savedTheme);
    }
  }

  if (themeBtn) {
    themeBtn.addEventListener('click', () => {
      applyTheme(effectiveTheme() === 'dark' ? 'light' : 'dark');
    });
  }

  if (window.matchMedia) {
    const darkMql = window.matchMedia('(prefers-color-scheme: dark)');
    if (typeof darkMql.addEventListener === 'function') {
      darkMql.addEventListener('change', () => {
        if (!ROOT.getAttribute('data-theme')) applyTheme();
      });
    }
  }

  // ---------------- SEGMENTED CONTROL WITH CLIP-PATH ----------------
  function enhanceSegmented(seg) {
    if (!seg || seg._mm) return;
    const btns = [...seg.querySelectorAll('button')];
    if (!btns.length) return;

    seg.classList.add('seg-enhanced');
    const layer = document.createElement('div');
    layer.className = 'seg-active-layer';
    layer.setAttribute('aria-hidden', 'true');

    const copies = [];
    for (const b of btns) {
      const span = document.createElement('span');
      span.className = 'seg-copy';
      span.textContent = b.textContent;
      layer.appendChild(span);
      copies.push(span);
    }
    seg.appendChild(layer);

    let nextInstant = false;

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

    const refreshLabels = () => {
      for (let i = 0; i < btns.length; i++) {
        if (copies[i]) copies[i].textContent = btns[i].textContent;
      }
      sync(true);
    };

    const setNextInstant = () => {
      nextInstant = true;
    };

    const mo = new MutationObserver(() => {
      const instant = nextInstant;
      nextInstant = false;
      sync(instant);
    });
    for (const b of btns) mo.observe(b, { attributes: true, attributeFilter: ['aria-pressed'] });
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => sync(true)).observe(seg);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => sync(true));
    sync(true);

    seg._mm = { sync, refreshLabels, setNextInstant };
  }

  const langSeg = document.getElementById('langSeg');
  const demoSeg = document.getElementById('demoSeg');
  const paretoSeg = document.getElementById('paretoSeg');
  const modeSeg = document.getElementById('modeSeg');

  enhanceSegmented(langSeg);
  enhanceSegmented(demoSeg);
  enhanceSegmented(paretoSeg);
  enhanceSegmented(modeSeg);

  // ---------------- PARETO FRONTIER & LABEL LAYOUT UTILITIES ----------------
  function computeParetoFrontier(points) {
    const sorted = [...points].sort((a, b) => (a.x - b.x) || (b.y - a.y));
    let bestY = -Infinity;
    const frontierIds = new Set();
    const frontier = [];
    for (const p of sorted) {
      if (p.y > bestY) {
        bestY = p.y;
        frontierIds.add(p.id);
        frontier.push(p);
      }
    }
    return { frontierIds, frontier };
  }

  function boxesOverlap(a, b) {
    return a.x1 < b.x2 && a.x2 > b.x1 && a.y1 < b.y2 && a.y2 > b.y1;
  }

  function segmentIntersectsBox(seg, box) {
    const dx = seg.x2 - seg.x1;
    const dy = seg.y2 - seg.y1;
    let t0 = 0;
    let t1 = 1;
    const checks = [
      [-dx, seg.x1 - box.x1],
      [dx, box.x2 - seg.x1],
      [-dy, seg.y1 - box.y1],
      [dy, box.y2 - seg.y1],
    ];
    for (const [p, q] of checks) {
      if (p === 0) {
        if (q < 0) return false;
      } else {
        const r = q / p;
        if (p < 0) {
          if (r > t1) return false;
          if (r > t0) t0 = r;
        } else {
          if (r < t0) return false;
          if (r < t1) t1 = r;
        }
      }
    }
    return t0 <= t1;
  }

  function placeSvgLabels(items, bounds, segments = []) {
    const placed = [];
    const results = new Map();
    const { minX, maxX, minY, maxY } = bounds;

    for (const item of items) {
      const textW = Math.max(26, item.label.length * 6.5 + 6);
      const textH = 14;

      const candidates = item.preferBelow
        ? [
            { dx: 8, dy: 16, anchor: 'start' },
            { dx: -8, dy: 16, anchor: 'end' },
            { dx: 0, dy: 18, anchor: 'middle' },
            { dx: 10, dy: 4, anchor: 'start' },
            { dx: -10, dy: 4, anchor: 'end' },
            { dx: 8, dy: -10, anchor: 'start' },
            { dx: -8, dy: -10, anchor: 'end' },
          ]
        : [
            { dx: 9, dy: -9, anchor: 'start' },
            { dx: -9, dy: -9, anchor: 'end' },
            { dx: 10, dy: 4, anchor: 'start' },
            { dx: -10, dy: 4, anchor: 'end' },
            { dx: 9, dy: 16, anchor: 'start' },
            { dx: -9, dy: 16, anchor: 'end' },
            { dx: 0, dy: -12, anchor: 'middle' },
            { dx: 0, dy: 18, anchor: 'middle' },
          ];

      let best = null;
      let bestScore = Infinity;

      for (let idx = 0; idx < candidates.length; idx++) {
        const c = candidates[idx];
        const lx = item.px + c.dx;
        const ly = item.py + c.dy;

        let x1 = lx;
        let x2 = lx + textW;
        if (c.anchor === 'end') {
          x1 = lx - textW;
          x2 = lx;
        } else if (c.anchor === 'middle') {
          x1 = lx - textW / 2;
          x2 = lx + textW / 2;
        }
        const y1 = ly - textH + 2;
        const y2 = ly + 2;
        const box = { x1, y1, x2, y2 };
        const segBox = { x1: x1 - 3, y1: y1 - 3, x2: x2 + 3, y2: y2 + 3 };

        let score = idx * 4;
        if (x1 < minX) score += 1000 + (minX - x1) * 10;
        if (x2 > maxX) score += 1000 + (x2 - maxX) * 10;
        if (y1 < minY) score += 1000 + (minY - y1) * 10;
        if (y2 > maxY) score += 1000 + (y2 - maxY) * 10;

        for (const other of items) {
          const pBox = { x1: other.px - 9, y1: other.py - 9, x2: other.px + 9, y2: other.py + 9 };
          if (boxesOverlap(box, pBox)) score += 450;
        }
        for (const seg of segments) {
          if (segmentIntersectsBox(seg, segBox)) score += 500;
        }
        for (const pBox of placed) {
          if (boxesOverlap(box, pBox)) score += 600;
        }

        if (score < bestScore) {
          bestScore = score;
          best = { x: lx, y: ly, anchor: c.anchor, box };
        }
      }

      placed.push(best.box);
      results.set(item.id, best);
    }

    return results;
  }

  // ---------------- HERO SIMULATOR ----------------
  const appWindow = document.querySelector('.app-window');
  const stageBody = document.getElementById('stageBody');
  const demoHistory = document.getElementById('demoHistory');
  const demoSummary = document.getElementById('demoSummary');
  const cardsHost = document.getElementById('demoCards');
  const tableHost = document.getElementById('demoTableWrap');
  const tableBody = document.getElementById('demoTableBody');
  const demoParetoWrap = document.getElementById('demoParetoWrap');
  const demoParetoChart = document.getElementById('demoParetoChart');
  const demoParetoNote = document.getElementById('demoParetoNote');
  const blindSwitch = document.getElementById('demoBlind');
  const dockBlindBtn = document.getElementById('dockBlindBtn');
  const dockViewBtn = document.getElementById('dockViewBtn');
  const demoSegButtons = document.querySelectorAll('#demoSeg button[data-view]');
  const sortButtons = document.querySelectorAll('#demoTableWrap .th-sort[data-sort]');

  let currentScenarioId = IS_STRESS ? 'stress' : 'api';
  let demoView = 'cards';
  let blindOn = false;
  let sortState = { key: null, dir: null };
  let swapTimer = null;
  let swapRaf = null;

  function getScenarioList() {
    if (IS_STRESS) {
      const s = (DATA.STRESS_SCENARIO && (DATA.STRESS_SCENARIO[currentLang] || DATA.STRESS_SCENARIO.en)) || null;
      return s ? [s] : [];
    }
    const map = (DATA.SCENARIOS && (DATA.SCENARIOS[currentLang] || DATA.SCENARIOS.en)) || {};
    return ['api', 'dashboard', 'sql'].map((id) => map[id]).filter(Boolean);
  }

  function getActiveScenario() {
    const list = getScenarioList();
    return list.find((s) => s.id === currentScenarioId) || list[0] || null;
  }

  function renderHistory() {
    if (!demoHistory) return;
    const list = getScenarioList();
    demoHistory.innerHTML = list.map((sc) => {
      const active = sc.id === currentScenarioId;
      return `
        <button type="button" class="win-hist-item${active ? ' is-active' : ''}" data-scenario="${esc(sc.id)}" aria-pressed="${active ? 'true' : 'false'}">
          <span class="win-hist-title">${esc(sc.shortTitle)}</span>
          <span class="win-hist-meta num">${esc(sc.meta)}</span>
        </button>
      `;
    }).join('');
  }

  if (demoHistory) {
    demoHistory.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-scenario]');
      if (!btn) return;
      const nextId = btn.dataset.scenario;
      if (!nextId || nextId === currentScenarioId) return;
      currentScenarioId = nextId;
      sortState = { key: null, dir: null };
      syncSortHeaders();
      renderHistory();
      renderDemoMasked();
    });
  }

  function syncSortHeaders() {
    sortButtons.forEach((btn) => {
      const th = btn.closest('th');
      if (!th) return;
      const key = btn.dataset.sort;
      if (sortState.key === key && sortState.dir) {
        th.setAttribute('aria-sort', sortState.dir === 'asc' ? 'ascending' : 'descending');
      } else {
        th.setAttribute('aria-sort', 'none');
      }
    });
  }

  function orderedDemoRows(scenario) {
    if (!scenario) return [];
    const inst = scenario.instances || [];
    const baseOrder = blindOn && Array.isArray(scenario.blindOrder) && scenario.blindOrder.length === inst.length
      ? scenario.blindOrder
      : inst.map((_, i) => i);

    const rows = baseOrder.map((origIdx, pos) => ({
      ...inst[origIdx],
      _origIdx: origIdx,
      _pos: pos,
      displayBlind: `${t('sim.modelPrefix')} ${String.fromCharCode(65 + pos)}`,
    }));

    if (demoView === 'table' && sortState.key && sortState.dir) {
      if (!(blindOn && sortState.key === 'costNum')) {
        const mult = sortState.dir === 'asc' ? 1 : -1;
        const key = sortState.key;
        rows.sort((a, b) => ((Number(a[key]) || 0) - (Number(b[key]) || 0)) * mult || (a._pos - b._pos));
      }
    }
    return rows;
  }

  function shortModelLabel(inst) {
    const raw = (inst.model || inst.provider || '').split('·')[0].trim();
    if (raw.length <= 22) return raw;
    return `${raw.slice(0, 20).trim()}…`;
  }

  function renderDemoPareto(scenario, rows) {
    if (!demoParetoChart) return;
    if (!scenario || !rows.length) {
      demoParetoChart.innerHTML = '';
      return;
    }

    const W = Math.max(300, Math.round(demoParetoChart.clientWidth || 620));
    const H = W < 460 ? 200 : 224;
    const pad = { top: 20, right: W < 460 ? 22 : 34, bottom: 40, left: 42 };
    const plotW = Math.max(100, W - pad.left - pad.right);
    const plotH = Math.max(80, H - pad.top - pad.bottom);

    const maxTotal = Math.max(1, ...rows.map((r) => Number(r.total) || 1));
    const yTicks = [0, Math.round(maxTotal / 2), maxTotal];
    const yOf = (passed) => pad.top + plotH - (Math.max(0, Math.min(maxTotal, passed)) / maxTotal) * plotH;

    let points = [];
    let frontier = [];
    let frontierIds = new Set();
    let xTicksSvg = '';
    let xAxisLabel = '';

    if (blindOn) {
      xAxisLabel = `${t('sim.statCost')} (${t('sim.blindHidden')})`;
      const n = rows.length;
      points = rows.map((r, i) => ({
        id: `b-${i}`,
        px: pad.left + ((i + 0.5) / n) * plotW,
        py: yOf(r.passed),
        label: `${r.displayBlind} (${r.passed}/${r.total})`,
        isFront: false,
        preferBelow: r.passed >= maxTotal * 0.9,
      }));
      xTicksSvg = points.map((p, i) => `
        <text class="axis-tick" x="${p.px.toFixed(1)}" y="${(pad.top + plotH + 16).toFixed(1)}" text-anchor="middle">${esc(String.fromCharCode(65 + i))}</text>
      `).join('');
      if (demoParetoNote) demoParetoNote.textContent = t('sim.paretoMiniBlindNote');
    } else {
      xAxisLabel = t('sim.paretoMiniAxisX');
      const maxCostRaw = Math.max(...rows.map((r) => Number(r.costNum) || 0), 0.1);
      const maxCost = maxCostRaw * 1.15;
      const xOf = (cost) => pad.left + (Math.max(0, cost) / maxCost) * plotW;

      const rawPts = rows.map((r, i) => ({
        id: `i-${i}`,
        x: Number(r.costNum) || 0,
        y: Number(r.passed) || 0,
        row: r,
      }));
      const computed = computeParetoFrontier(rawPts);
      frontierIds = computed.frontierIds;
      frontier = computed.frontier.map((p) => ({
        px: xOf(p.x),
        py: yOf(p.y),
      }));

      points = rawPts.map((p) => ({
        id: p.id,
        px: xOf(p.x),
        py: yOf(p.y),
        label: `${shortModelLabel(p.row)} · ${p.row.cost}`,
        isFront: frontierIds.has(p.id),
        preferBelow: !frontierIds.has(p.id),
      }));

      const xSteps = 4;
      const tickParts = [];
      for (let i = 0; i <= xSteps; i++) {
        const v = (maxCost * i) / xSteps;
        const tx = xOf(v);
        const label = v === 0 ? fmtUsd(0, 2) : fmtUsd(v, maxCost >= 5 ? 0 : 2);
        tickParts.push(`<text class="axis-tick" x="${tx.toFixed(1)}" y="${(pad.top + plotH + 16).toFixed(1)}" text-anchor="middle">${esc(label)}</text>`);
      }
      xTicksSvg = tickParts.join('');
      if (demoParetoNote) demoParetoNote.textContent = t('sim.paretoMiniFootnote');
    }

    const frontSegments = [];
    if (!blindOn && frontier.length >= 2) {
      for (let i = 0; i < frontier.length - 1; i++) {
        frontSegments.push({ x1: frontier[i].px, y1: frontier[i].py, x2: frontier[i + 1].px, y2: frontier[i + 1].py });
      }
    }

    const labelLayout = placeSvgLabels(points, {
      minX: pad.left + 2,
      maxX: W - 4,
      minY: 6,
      maxY: pad.top + plotH - 2,
    }, frontSegments);

    const gridLines = yTicks.map((val) => {
      const y = yOf(val);
      return `<line class="grid-line" x1="${pad.left}" y1="${y.toFixed(1)}" x2="${W - pad.right}" y2="${y.toFixed(1)}"/>`;
    }).join('');

    const yTickLabels = yTicks.map((val) => {
      const y = yOf(val);
      return `<text class="axis-tick" x="${pad.left - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end">${esc(val)}</text>`;
    }).join('');

    const frontPolyline = !blindOn && frontier.length >= 2
      ? `<polyline class="front-line" points="${frontier.map((p) => `${p.px.toFixed(1)},${p.py.toFixed(1)}`).join(' ')}"/>`
      : '';

    const ptsSvg = points.map((p) => {
      const pos = labelLayout.get(p.id);
      const cls = p.isFront ? 'pt front' : 'pt';
      const r = p.isFront ? 5.5 : 4.5;
      return `
        <circle class="${cls}" cx="${p.px.toFixed(1)}" cy="${p.py.toFixed(1)}" r="${r}"/>
        <text class="pt-label" x="${pos.x.toFixed(1)}" y="${pos.y.toFixed(1)}" text-anchor="${pos.anchor}">${esc(p.label)}</text>
      `;
    }).join('');

    demoParetoChart.innerHTML = `
      <svg class="pareto-svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(`${xAxisLabel} / ${t('sim.paretoMiniAxisY')}`)}">
        <g class="grid">${gridLines}</g>
        <g class="axis">
          <line class="axis-line" x1="${pad.left}" y1="${pad.top + plotH}" x2="${W - pad.right}" y2="${pad.top + plotH}"/>
          <line class="axis-line" x1="${pad.left}" y1="${pad.top}" x2="${pad.left}" y2="${pad.top + plotH}"/>
          ${yTickLabels}
          ${xTicksSvg}
        </g>
        <text class="axis-label" x="${(pad.left + plotW / 2).toFixed(1)}" y="${H - 4}" text-anchor="middle">${esc(xAxisLabel)}</text>
        <text class="axis-label" x="12" y="${(pad.top + plotH / 2).toFixed(1)}" text-anchor="middle" transform="rotate(-90 12 ${(pad.top + plotH / 2).toFixed(1)})">${esc(t('sim.paretoMiniAxisY'))}</text>
        ${frontPolyline}
        ${ptsSvg}
      </svg>
    `;
  }

  function paintDemo() {
    const scenario = getActiveScenario();
    if (!scenario) return;
    const rows = orderedDemoRows(scenario);
    const countText = plural(scenario.instances.length, 'sim.instanceOne', 'sim.instanceOther');

    if (demoSummary) {
      if (blindOn) {
        demoSummary.textContent = `${t('sim.blindSummary')} · ${countText}`;
      } else if (/\b1 (instance|instância)\b/i.test(scenario.summary)) {
        demoSummary.textContent = scenario.summary.replace(/\b1 (instance|instância)\b/i, countText);
      } else {
        demoSummary.textContent = `${scenario.summary} · ${countText}`;
      }
    }

    if (dockBlindBtn) dockBlindBtn.classList.toggle('is-active', blindOn);
    if (blindSwitch && blindSwitch.checked !== blindOn) blindSwitch.checked = blindOn;

    if (cardsHost) {
      cardsHost.classList.toggle('hidden', demoView !== 'cards');
      cardsHost.innerHTML = rows.map((r) => {
        const title = blindOn ? r.displayBlind : r.provider;
        const sub = blindOn ? t('sim.blindSub') : r.model;
        const costVal = blindOn ? t('sim.blindHidden') : `${r.cost} (${r.costKind})`;
        const isoVal = blindOn ? t('sim.blindHidden') : r.isolation;
        const isoClass = !blindOn && r.isolationWarn ? 'text-warning' : '';
        const footLeft = blindOn ? t('sim.blindFoot') : r.note;
        const stFailed = r.passed === 0;
        const statusHtml = stFailed
          ? `<span class="st text-danger">${esc(t('sim.statusFailed'))}</span>`
          : `<span class="st">${esc(t('sim.statusDone'))}</span>`;

        const checksHtml = (r.checks || []).map(([st, name]) => {
          const isPass = st === 'Pass' || st === 'Passou' || st === t('sim.passLabel');
          const cls = isPass ? 'text-success' : 'text-danger';
          return `<li><span class="${cls}">${esc(st)}</span><span class="tr-name">${esc(name)}</span></li>`;
        }).join('');

        return `
          <article class="icard">
            <div class="icard-head">
              <div>
                <div class="icard-title">${esc(title)}</div>
                <div class="icard-sub">${esc(sub)}</div>
              </div>
              ${statusHtml}
            </div>
            <div class="thumb">
              <div class="tr-head">${esc(t('sim.autoTests'))} <span class="num">${esc(r.tests)}</span></div>
              <ul class="tr-list">${checksHtml}</ul>
            </div>
            <div class="stats">
              <div><span class="k">${esc(t('sim.statTime'))}</span><span class="v">${esc(r.time)}</span></div>
              <div><span class="k">${esc(t('sim.statTests'))}</span><span class="v${stFailed ? ' text-danger' : ''}">${esc(r.tests)}</span></div>
              <div><span class="k">${esc(t('sim.statTokens'))}</span><span class="v">${esc(r.tokens)}</span></div>
              <div><span class="k">${esc(t('sim.statCost'))}</span><span class="v">${esc(costVal)}</span></div>
            </div>
            <div class="icard-foot">
              <span>${esc(footLeft)}</span>
              <span class="${isoClass}">${esc(isoVal)}</span>
            </div>
          </article>
        `;
      }).join('');
    }

    if (tableHost && tableBody) {
      tableHost.classList.toggle('hidden', demoView !== 'table');
      syncSortHeaders();
      tableBody.innerHTML = rows.map((r) => `
        <tr>
          <td class="strong">${esc(blindOn ? r.displayBlind : r.provider)}</td>
          <td class="c2">${esc(blindOn ? t('sim.blindTableSub') : r.model)}</td>
          <td class="${!blindOn && r.isolationWarn ? 'text-warning' : 'c2'}">${esc(blindOn ? t('sim.blindHidden') : r.isolation)}</td>
          <td class="r">${esc(r.time)}</td>
          <td class="r">${esc(r.tokens)}</td>
          <td class="r">${esc(blindOn ? t('sim.blindHidden') : r.cost)}</td>
          <td class="r${r.passed === 0 ? ' text-danger' : ''}">${esc(r.tests)}</td>
        </tr>
      `).join('');
    }

    if (demoParetoWrap) {
      demoParetoWrap.classList.toggle('hidden', demoView !== 'pareto');
      if (demoView === 'pareto') renderDemoPareto(scenario, rows);
    }
  }

  function renderDemoMasked() {
    if (!stageBody) {
      paintDemo();
      return;
    }
    clearTimeout(swapTimer);
    cancelAnimationFrame(swapRaf);
    stageBody.classList.remove('no-anim');
    stageBody.classList.add('is-swapping');
    swapTimer = setTimeout(() => {
      paintDemo();
      swapRaf = requestAnimationFrame(() => stageBody.classList.remove('is-swapping'));
    }, 90);
  }

  function paintDemoInstant() {
    clearTimeout(swapTimer);
    cancelAnimationFrame(swapRaf);
    if (appWindow) appWindow.classList.add('no-anim');
    if (stageBody) {
      stageBody.classList.remove('is-swapping');
      stageBody.classList.add('no-anim');
    }
    paintDemo();
    if (appWindow || stageBody) {
      swapRaf = requestAnimationFrame(() => {
        if (appWindow) appWindow.classList.remove('no-anim');
        if (stageBody) stageBody.classList.remove('no-anim');
      });
    }
  }

  function setDemoView(nextView, instant = false) {
    if (!nextView || demoView === nextView) return;
    demoView = nextView;
    if (instant && demoSeg && demoSeg._mm) demoSeg._mm.setNextInstant();
    demoSegButtons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === nextView)));
    if (instant) paintDemoInstant();
    else renderDemoMasked();
  }

  function toggleBlind(announce, instant = false) {
    blindOn = !blindOn;
    if (instant) paintDemoInstant();
    else renderDemoMasked();
    if (announce) {
      showToast(blindOn ? t('toast.blindOn') : t('toast.blindOff'));
    }
  }

  demoSegButtons.forEach((btn) => {
    btn.addEventListener('click', () => setDemoView(btn.dataset.view, false));
  });

  sortButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.sort;
      if (!key) return;
      if (sortState.key !== key) {
        sortState = { key, dir: 'asc' };
      } else if (sortState.dir === 'asc') {
        sortState = { key, dir: 'desc' };
      } else {
        sortState = { key: null, dir: null };
      }
      syncSortHeaders();
      paintDemo();
    });
  });

  if (blindSwitch) {
    blindSwitch.addEventListener('change', () => {
      blindOn = blindSwitch.checked;
      renderDemoMasked();
      showToast(blindOn ? t('toast.blindOn') : t('toast.blindOff'));
    });
  }

  const VIEW_CYCLE = ['cards', 'table', 'pareto'];
  if (dockBlindBtn) dockBlindBtn.addEventListener('click', () => toggleBlind(true, false));
  if (dockViewBtn) {
    dockViewBtn.addEventListener('click', () => {
      const idx = VIEW_CYCLE.indexOf(demoView);
      const next = VIEW_CYCLE[(idx + 1) % VIEW_CYCLE.length];
      setDemoView(next, false);
    });
  }

  // Keyboard shortcuts: strictly 0ms animation (STANDARDS.md)
  document.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    const target = e.target;
    if (target) {
      const tag = target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) return;
    }
    if (e.key === 'b' || e.key === 'B') {
      toggleBlind(true, true);
    } else if (e.key === '1') {
      setDemoView('cards', true);
    } else if (e.key === '2') {
      setDemoView('table', true);
    } else if (e.key === '3') {
      setDemoView('pareto', true);
    }
  });

  // Micro-dock tooltips: 240ms delay on first hover, instant across siblings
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

  if (demoParetoChart && typeof ResizeObserver !== 'undefined') {
    let lastDemoW = 0;
    new ResizeObserver(() => {
      if (demoView !== 'pareto') return;
      const w = Math.round(demoParetoChart.clientWidth);
      if (w > 0 && w !== lastDemoW) {
        lastDemoW = w;
        const sc = getActiveScenario();
        if (sc) renderDemoPareto(sc, orderedDemoRows(sc));
      }
    }).observe(demoParetoChart);
  }

  // ---------------- PARETO FRONTIER SIMULATOR (#decisao) ----------------
  const paretoChart = document.getElementById('paretoChart');
  const paretoVerdict = document.getElementById('paretoVerdict');
  const paretoSegButtons = document.querySelectorAll('#paretoSeg button[data-goal]');
  let currentParetoGoal = 'quality';
  let paretoTipEl = null;
  let activeParetoId = null;

  const PARETO_TOTAL_CHECKS = 16;

  function paretoMetricForGoal(m, goal) {
    if (goal === 'costPerTest') {
      const passing = Math.max(0.01, m.pass * PARETO_TOTAL_CHECKS);
      return m.cost / passing;
    }
    if (goal === 'speed') return m.timeSec;
    return m.cost;
  }

  function compactParetoLabel(label, narrow) {
    if (!narrow) return label;
    return label.replace(/^Gemini 4\s+/i, '');
  }

  function hideParetoTip() {
    activeParetoId = null;
    if (paretoTipEl) {
      paretoTipEl.classList.remove('is-open');
      paretoTipEl.classList.add('hidden');
    }
    if (paretoChart) {
      paretoChart.querySelectorAll('.pt.hover').forEach((el) => el.classList.remove('hover'));
    }
  }

  function showParetoTip(model, isFront, px, py, chartW, chartH) {
    if (!paretoChart || !paretoTipEl) return;
    activeParetoId = model.id;

    paretoChart.querySelectorAll('.pt').forEach((el) => {
      el.classList.toggle('hover', el.dataset.id === model.id);
    });

    const costKind = model.exact ? t('pareto.tipExact') : t('pareto.tipEst');
    const costBase = `${fmtUsd(model.cost, 2, !model.exact)} (${costKind})`;
    const cpt = paretoMetricForGoal(model, 'costPerTest');
    const costDisplay = currentParetoGoal === 'costPerTest'
      ? `${fmtUsd(cpt, 3, !model.exact)} · ${costBase}`
      : costBase;

    const quotaHtml = model.quota5h !== null
      ? `<dd class="num">+${esc(model.quota5h)} pp</dd>`
      : `<dd class="c3">${esc(t('pareto.tipQuotaNone'))}</dd>`;

    paretoTipEl.innerHTML = `
      <div class="pareto-tip-head">
        <strong>${esc(model.label)}</strong>
        <span class="${isFront ? 'text-success' : 'c3'}">${esc(isFront ? t('pareto.tipFrontierYes') : t('pareto.tipFrontierNo'))}</span>
      </div>
      <div class="pareto-tip-sub c3">${esc(model.provider)} · ${esc(model.effort)} · ${esc(plural(model.runs, 'sim.runOne', 'sim.runOther'))}</div>
      <dl class="pareto-tip-kv">
        <dt>${esc(t('pareto.tipPass'))}</dt><dd class="num">${esc(fmtPct(model.pass))}</dd>
        <dt>${esc(t('pareto.tipCost'))}</dt><dd class="num">${esc(costDisplay)}</dd>
        <dt>${esc(t('pareto.tipTime'))}</dt><dd class="num">${esc(fmtSec(model.timeSec))}</dd>
        <dt>${esc(t('pareto.tipQuota'))}</dt>${quotaHtml}
      </dl>
    `;

    paretoTipEl.classList.remove('hidden');

    const tipW = paretoTipEl.offsetWidth || 228;
    const tipH = paretoTipEl.offsetHeight || 118;
    const flipLeft = px + 14 + tipW > chartW - 8;
    const flipBelow = py - tipH - 12 < 8;

    let left = flipLeft ? px - tipW - 14 : px + 14;
    let top = flipBelow ? py + 14 : py - tipH - 12;

    left = Math.max(8, Math.min(chartW - tipW - 8, left));
    top = Math.max(8, Math.min(chartH - tipH - 8, top));

    paretoTipEl.style.left = `${Math.round(left)}px`;
    paretoTipEl.style.top = `${Math.round(top)}px`;
    paretoTipEl.style.transformOrigin = `${flipBelow ? 'top' : 'bottom'} ${flipLeft ? 'right' : 'left'}`;
    paretoTipEl.classList.add('is-open');
  }

  function renderPareto() {
    if (paretoVerdict) {
      if (currentParetoGoal === 'costPerTest') paretoVerdict.textContent = t('pareto.verdictCostPerTest');
      else if (currentParetoGoal === 'speed') paretoVerdict.textContent = t('pareto.verdictSpeed');
      else paretoVerdict.textContent = t('pareto.verdictQuality');
    }

    if (!paretoChart || !Array.isArray(DATA.PARETO_MODELS) || !DATA.PARETO_MODELS.length) return;
    if (getComputedStyle(paretoChart).position === 'static') {
      paretoChart.style.position = 'relative';
    }

    const W = Math.max(300, Math.round(paretoChart.clientWidth || 680));
    const narrow = W < 480;
    const H = narrow ? 256 : 292;
    const pad = { top: 24, right: narrow ? 22 : 40, bottom: 46, left: narrow ? 44 : 52 };
    const plotW = Math.max(120, W - pad.left - pad.right);
    const plotH = Math.max(100, H - pad.top - pad.bottom);

    const rawPoints = DATA.PARETO_MODELS.map((m) => ({
      id: m.id,
      x: paretoMetricForGoal(m, currentParetoGoal),
      y: m.pass,
      model: m,
    }));

    const { frontierIds, frontier } = computeParetoFrontier(rawPoints);

    const maxXRaw = Math.max(...rawPoints.map((p) => p.x), 0.001);
    let maxX = maxXRaw * 1.12;
    let xTickVals = [];
    let xAxisLabel = '';
    let fmtXTick = (v) => String(v);

    if (currentParetoGoal === 'speed') {
      maxX = Math.max(40, Math.ceil((maxXRaw * 1.12) / 10) * 10);
      xTickVals = [0, 10, 20, 30, 40].filter((v) => v <= maxX);
      if (xTickVals[xTickVals.length - 1] < maxX) xTickVals.push(maxX);
      xAxisLabel = t('pareto.axisTime');
      fmtXTick = (v) => fmtSec(v);
    } else if (currentParetoGoal === 'costPerTest') {
      maxX = 0.022;
      xTickVals = [0, 0.005, 0.010, 0.015, 0.020];
      xAxisLabel = t('pareto.axisCostPerTest');
      fmtXTick = (v) => fmtUsd(v, 3);
    } else {
      maxX = 0.36;
      xTickVals = [0, 0.09, 0.18, 0.27, 0.36];
      xAxisLabel = t('pareto.axisCost');
      fmtXTick = (v) => fmtUsd(v, 2);
    }

    const xOf = (val) => pad.left + (Math.max(0, val) / maxX) * plotW;
    const yOf = (val) => pad.top + plotH - Math.max(0, Math.min(1, val)) * plotH;

    const yTicks = [0, 0.25, 0.5, 0.75, 1];
    const gridLines = yTicks.map((v) => {
      const y = yOf(v);
      return `<line class="grid-line" x1="${pad.left}" y1="${y.toFixed(1)}" x2="${W - pad.right}" y2="${y.toFixed(1)}"/>`;
    }).join('');

    const yTickLabels = yTicks.map((v) => {
      const y = yOf(v);
      return `<text class="axis-tick" x="${pad.left - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end">${esc(fmtPct(v))}</text>`;
    }).join('');

    const xTickLabels = xTickVals.map((v) => {
      const x = xOf(v);
      return `<text class="axis-tick" x="${x.toFixed(1)}" y="${(pad.top + plotH + 17).toFixed(1)}" text-anchor="middle">${esc(fmtXTick(v))}</text>`;
    }).join('');

    const frontCoords = frontier.map((p) => `${xOf(p.x).toFixed(1)},${yOf(p.y).toFixed(1)}`).join(' ');
    const frontPolyline = frontier.length >= 2
      ? `<polyline class="front-line" points="${frontCoords}"/>`
      : '';

    const plotted = rawPoints.map((p) => ({
      id: p.id,
      px: xOf(p.x),
      py: yOf(p.y),
      isFront: frontierIds.has(p.id),
      model: p.model,
      label: compactParetoLabel(p.model.label, narrow),
      preferBelow: !frontierIds.has(p.id) || p.y >= 0.99,
    }));

    const frontSegments = [];
    for (let i = 0; i < frontier.length - 1; i++) {
      frontSegments.push({
        x1: xOf(frontier[i].x),
        y1: yOf(frontier[i].y),
        x2: xOf(frontier[i + 1].x),
        y2: yOf(frontier[i + 1].y),
      });
    }

    const labelLayout = placeSvgLabels(plotted, {
      minX: pad.left + 2,
      maxX: W - 4,
      minY: 6,
      maxY: pad.top + plotH - 2,
    }, frontSegments);

    const pointsSvg = plotted.map((p) => {
      const pos = labelLayout.get(p.id);
      const ptClass = p.isFront ? 'pt front' : 'pt';
      const r = p.isFront ? 6 : 5;
      const aria = `${p.model.label} (${p.model.provider}): ${fmtPct(p.model.pass)}, ${fmtUsd(p.model.cost, 2, !p.model.exact)}, ${fmtSec(p.model.timeSec)} — ${p.isFront ? t('pareto.tipFrontierYes') : t('pareto.tipFrontierNo')}`;
      return `
        <circle class="${ptClass}" cx="${p.px.toFixed(1)}" cy="${p.py.toFixed(1)}" r="${r}" data-id="${esc(p.id)}"/>
        <text class="pt-label" x="${pos.x.toFixed(1)}" y="${pos.y.toFixed(1)}" text-anchor="${pos.anchor}">${esc(p.label)}</text>
        <circle class="hit" cx="${p.px.toFixed(1)}" cy="${p.py.toFixed(1)}" r="18" tabindex="0" role="button" aria-label="${esc(aria)}" data-id="${esc(p.id)}"/>
      `;
    }).join('');

    paretoChart.innerHTML = `
      <svg class="pareto-svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(`${xAxisLabel} / ${t('pareto.axisPass')}`)}">
        <g class="grid">${gridLines}</g>
        <g class="axis">
          <line class="axis-line" x1="${pad.left}" y1="${pad.top + plotH}" x2="${W - pad.right}" y2="${pad.top + plotH}"/>
          <line class="axis-line" x1="${pad.left}" y1="${pad.top}" x2="${pad.left}" y2="${pad.top + plotH}"/>
          ${yTickLabels}
          ${xTickLabels}
        </g>
        <text class="axis-label" x="${(pad.left + plotW / 2).toFixed(1)}" y="${H - 5}" text-anchor="middle">${esc(xAxisLabel)}</text>
        <text class="axis-label" x="13" y="${(pad.top + plotH / 2).toFixed(1)}" text-anchor="middle" transform="rotate(-90 13 ${(pad.top + plotH / 2).toFixed(1)})">${esc(t('pareto.axisPass'))}</text>
        ${frontPolyline}
        ${pointsSvg}
      </svg>
    `;

    paretoTipEl = document.createElement('div');
    paretoTipEl.className = 'pareto-tip hidden';
    paretoTipEl.setAttribute('role', 'tooltip');
    paretoChart.appendChild(paretoTipEl);
    activeParetoId = null;

    const byId = new Map(plotted.map((p) => [p.id, p]));
    paretoChart.querySelectorAll('.hit[data-id]').forEach((hit) => {
      const info = byId.get(hit.dataset.id);
      if (!info) return;
      const open = () => showParetoTip(info.model, info.isFront, info.px, info.py, W, H);
      hit.addEventListener('pointerenter', open);
      hit.addEventListener('focus', open);
      hit.addEventListener('click', (e) => {
        e.stopPropagation();
        if (activeParetoId === info.id) hideParetoTip();
        else open();
      });
      hit.addEventListener('pointerleave', hideParetoTip);
      hit.addEventListener('blur', hideParetoTip);
      hit.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') hideParetoTip();
      });
    });
  }

  paretoSegButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextGoal = btn.dataset.goal;
      if (!nextGoal || nextGoal === currentParetoGoal) return;
      currentParetoGoal = nextGoal;
      paretoSegButtons.forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
      renderPareto();
    });
  });

  if (paretoChart) {
    document.addEventListener('click', (e) => {
      if (activeParetoId && !paretoChart.contains(e.target)) hideParetoTip();
    });
    if (typeof ResizeObserver !== 'undefined') {
      let lastParetoW = 0;
      new ResizeObserver(() => {
        const w = Math.round(paretoChart.clientWidth);
        if (w > 0 && w !== lastParetoW) {
          lastParetoW = w;
          renderPareto();
        }
      }).observe(paretoChart);
    }
  }

  // ---------------- ISOLATION MODES (#modeSeg) ----------------
  const modeSegButtons = document.querySelectorAll('#modeSeg button[data-mode]');
  const modeNote = document.getElementById('modeNote');
  const modeBody = document.getElementById('modeBody');
  const modeTableWrap = document.getElementById('modeTableWrap');
  let currentMode = 'pure';
  let modeTimer = null;
  let modeRaf = null;

  function paintMode(modeKey) {
    const langModes = (DATA.MODE_DATA && (DATA.MODE_DATA[currentLang] || DATA.MODE_DATA.en)) || {};
    const data = langModes[modeKey] || langModes.pure;
    if (!data) return;

    if (modeNote) modeNote.textContent = data.note;
    if (modeBody) {
      modeBody.innerHTML = (data.rows || []).map(([cli, status, tone, flags, detail]) => {
        const cls = tone === 'warn' ? 'text-warning' : tone === 'ok' ? 'text-success' : 'c2';
        return `
          <tr>
            <td class="strong">${esc(cli)}</td>
            <td class="${cls}">${esc(status)}</td>
            <td><code>${esc(flags)}</code></td>
            <td class="c2">${esc(detail)}</td>
          </tr>
        `;
      }).join('');
    }
  }

  modeSegButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextMode = btn.dataset.mode;
      if (!nextMode || nextMode === currentMode) return;
      currentMode = nextMode;
      modeSegButtons.forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
      if (!modeTableWrap) {
        paintMode(currentMode);
        return;
      }
      clearTimeout(modeTimer);
      cancelAnimationFrame(modeRaf);
      modeTableWrap.classList.add('is-swapping');
      modeTimer = setTimeout(() => {
        paintMode(currentMode);
        modeRaf = requestAnimationFrame(() => modeTableWrap.classList.remove('is-swapping'));
      }, 90);
    });
  });

  // ---------------- SUPPORTED HARNESSES (#harnessGrid) ----------------
  const harnessGrid = document.getElementById('harnessGrid');

  function renderHarnesses() {
    if (!harnessGrid) return;
    const list = (DATA.HARNESSES && (DATA.HARNESSES[currentLang] || DATA.HARNESSES.en)) || [];
    harnessGrid.innerHTML = list.map((h) => {
      const toneClass = h.isolationTone === 'ok' ? 'text-success' : 'text-warning';
      return `
        <article class="panel harness-card">
          <div class="harness-head">
            <img src="${esc(h.icon)}" alt="" width="20" height="20" class="harness-ico">
            <div class="harness-name-wrap">
              <h3 class="t-h3">${esc(h.name)}</h3>
              <code>${esc(h.cli)}</code>
            </div>
          </div>
          <div class="harness-iso t-caption ${toneClass}">${esc(h.isolation)}</div>
          <p class="harness-metrics t-small c2">${esc(h.metrics)}</p>
        </article>
      `;
    }).join('');
  }

  // ---------------- COPY COMMANDS (MORPH + TOAST) ----------------
  const copyBtn = document.getElementById('copyCmdBtn');
  const copyLabel = document.getElementById('copyCmdSwap');
  const dockCopyBtn = document.getElementById('dockCopyBtn');
  const cmdBlock = document.getElementById('installCmds');
  const copySvg = '<svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><rect x="5" y="5" width="8" height="8" rx="1.5"/><path d="M3 11V3.5A1.5 1.5 0 0 1 4.5 2H11"/></svg>';
  const checkSvg = '<svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5l3 3 6-6"/></svg>';

  let copySwapTimer = null;
  let copyResetTimer = null;
  let copyResetSwapTimer = null;
  let copyCopiedState = false;

  function renderCopyLabel(copied) {
    if (!copyLabel) return;
    copyLabel.innerHTML = copied
      ? `${checkSvg}<span>${esc(t('cta.copied'))}</span>`
      : `${copySvg}<span>${esc(t('cta.copy'))}</span>`;
  }

  async function copyInstallCommands() {
    const text = (cmdBlock && cmdBlock.textContent ? cmdBlock.textContent : t('cta.commands')).trim();
    let copied = false;

    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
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
      showToast(t('toast.copied'));
      if (copyLabel) {
        clearTimeout(copySwapTimer);
        clearTimeout(copyResetTimer);
        clearTimeout(copyResetSwapTimer);
        copyCopiedState = true;
        copyLabel.classList.add('is-swapping');
        copySwapTimer = setTimeout(() => {
          renderCopyLabel(true);
          copyLabel.classList.remove('is-swapping');
        }, 90);
        copyResetTimer = setTimeout(() => {
          copyCopiedState = false;
          copyLabel.classList.add('is-swapping');
          copyResetSwapTimer = setTimeout(() => {
            renderCopyLabel(false);
            copyLabel.classList.remove('is-swapping');
          }, 90);
        }, 2000);
      }
    } else {
      showToast(t('toast.copyError'));
    }
    return copied;
  }

  if (copyBtn) copyBtn.addEventListener('click', copyInstallCommands);
  if (dockCopyBtn) dockCopyBtn.addEventListener('click', copyInstallCommands);

  // ---------------- APPLY LANGUAGE (I18N ENGINE) ----------------
  const metaDescEl = document.querySelector('meta[name="description"]');
  const heroTitleEl = document.getElementById('heroTitle');
  const langButtons = document.querySelectorAll('#langSeg button[data-lang]');

  function applyLang(lang, announce = false) {
    currentLang = lang === 'pt' ? 'pt' : 'en';
    if (announce) storageSet(LANG_KEY, currentLang);

    ROOT.lang = currentLang === 'pt' ? 'pt-BR' : 'en';
    document.title = t('meta.title');
    if (metaDescEl) metaDescEl.setAttribute('content', t('meta.description'));

    document.querySelectorAll('[data-i18n]').forEach((el) => {
      const key = el.getAttribute('data-i18n');
      if (key) el.textContent = t(key);
    });
    document.querySelectorAll('[data-i18n-aria]').forEach((el) => {
      const key = el.getAttribute('data-i18n-aria');
      if (key) el.setAttribute('aria-label', t(key));
    });
    document.querySelectorAll('[data-i18n-alt]').forEach((el) => {
      const key = el.getAttribute('data-i18n-alt');
      if (key) el.setAttribute('alt', t(key));
    });
    document.querySelectorAll('[data-i18n-tip]').forEach((el) => {
      const key = el.getAttribute('data-i18n-tip');
      if (key) el.setAttribute('data-tip', t(key));
    });

    if (heroTitleEl && DATA.SLOGANS) {
      const pool = DATA.SLOGANS[currentLang] || DATA.SLOGANS.en || [];
      const slogan = pool[sloganIndex] || pool[0];
      if (slogan) heroTitleEl.textContent = slogan;
    }

    langButtons.forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.lang === currentLang));
    });

    for (const seg of [langSeg, demoSeg, paretoSeg, modeSeg]) {
      if (seg && seg._mm) seg._mm.refreshLabels();
    }

    renderHistory();
    paintDemo();
    renderPareto();
    paintMode(currentMode);
    renderHarnesses();
    applyTheme();
    renderCopyLabel(copyCopiedState);

    if (announce) showToast(t('toast.langSwitched'));
  }

  langButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextLang = btn.dataset.lang;
      if (!nextLang || nextLang === currentLang) return;
      applyLang(nextLang, true);
    });
  });

  // ---------------- INITIAL BOOT ----------------
  applyLang(currentLang, false);
  if (IS_STRESS) showToast(t('toast.stressActive'));
})();
