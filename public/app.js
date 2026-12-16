const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const api = async (url, opts = {}) => {
  const r = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...opts, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const ct = r.headers.get('content-type') || '';
  const data = ct.includes('json') ? await r.json() : await r.text();
  if (!r.ok) throw Object.assign(new Error(data.error || data || r.statusText), { status: r.status, data });
  return data;
};
const settingsCache = {};
let settingsHydrated = false;
let pendingSettingsPatch = {};
let settingsPatchTimer = null;
function flushSettings() {
  if (settingsPatchTimer) { clearTimeout(settingsPatchTimer); settingsPatchTimer = null; }
  const body = pendingSettingsPatch;
  if (!Object.keys(body).length) return;
  pendingSettingsPatch = {};
  fetch('/api/settings', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    keepalive: true,
  }).catch(() => {});
}
window.addEventListener('pagehide', flushSettings);

const store = {
  hydrate(all) {
    Object.assign(settingsCache, all || {});
    settingsHydrated = true;
  },
  get(k, d) {
    if (k in settingsCache) return settingsCache[k] == null ? d : settingsCache[k];
    try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; }
  },
  set(k, v) {
    settingsCache[k] = v;
    try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch {}
    if (settingsHydrated) {
      pendingSettingsPatch[k] = v;
      if (!settingsPatchTimer) settingsPatchTimer = setTimeout(flushSettings, 120);
    }
  },
};
const { enhanceSelect, enhanceCombobox } = window.MMUI;

const MODE_LABEL = { pure: 'Só o modelo', skills: 'Com skills', full: 'Livre' };
const ISO_LABEL = { strict: 'Garantido', partial: 'Parcial', none: 'Sem isolamento' };
const STATUS_LABEL = { queued: 'Na fila', running: 'Rodando', done: 'Concluído', error: 'Erro', cancelled: 'Cancelado', timeout: 'Tempo esgotado', interrupted: 'Interrompido' };
const STATUS_CLASS = { queued: 'run', running: 'run', done: '', cancelled: '', error: 'err', timeout: 'err', interrupted: 'err' };
const WINDOW_LABEL = { five_hour: '5 horas', seven_day: '7 dias', seven_day_opus: '7 dias (Opus)', seven_day_sonnet: '7 dias (Sonnet)' };
const ICON_EXT = '<svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M9 3h4v4M13 3L7.5 8.5M12 9.5V13H3V4h3.5"/></svg>';

let config = null;
let currentRun = null;
let currentSuite = null;
let quotaCardPage = 0;
const logTails = {};
let openLog = null;

// ---------------- FORMATAÇÃO ----------------
const { MONTHS, dec, fmtDate, fmtDateTime, fmtDur, fmtElapsed, fmtClock, fmtTok, fmtUsd, pctN, pct, fromTo, fmtPctN, fmtScore, deltaPP, fmtReset, agoText, fmtBytes, codexWindowLabel } = window.MMFmt; // public/format.js
const costOf = (i) => (i.costUsd != null ? { v: i.costUsd, exact: true } : i.costEstimate != null ? { v: i.costEstimate, exact: false } : null);
function fmtCost(i) {
  const c = costOf(i);
  if (!c) return i.tokensOut ? '<span title="Modelo sem preço em pricing.json">sem preço</span>' : '—';
  const models = config?.pricing?.models || {};
  const bare = (i.model || '').replace(/^[^/]+\//, '');
  const entry = models[i.model] ?? models[bare] ?? models[bare.replace(/-(minimal|low|medium|high|xhigh|max)$/, '')];
  const unofficial = !c.exact && /não oficial/.test(entry?._fonte || '');
  const title = (c.exact ? 'Valor informado pelo CLI' : 'Estimativa pela tabela pricing.json') + (unofficial ? ', com preço não oficial' : '') +
    (i.billing === 'subscription' ? '. Assinatura: equivalente em API, não cobrado' : '');
  return `<span title="${esc(title)}">${c.exact ? '' : '~'}${fmtUsd(c.v)}</span>`;
}
const fmtDelta = (d, resetBetween) => (d == null ? '—' : resetBetween ? '<span title="A janela reiniciou no meio">reiniciou</span>' : `${d > 0 ? '+' : ''}${d} pp`);
const statusHtml = (s) => `<span class="st ${STATUS_CLASS[s] ?? ''}">${STATUS_LABEL[s] || esc(s)}</span>`;
function metricHtml(label, value, ctx, opts = {}) {
  const scale = opts.bar ? (Math.max(0, Math.min(100, opts.bar.pct)) / 100).toFixed(3) : 0;
  const bar = opts.bar ? `<div class="quota-bar" aria-hidden="true" title="${esc(ctx || '')}"><i class="${opts.bar.over ? 'over' : ''}" style="transform:scaleX(${scale})"></i></div>` : '';
  return `<div class="metric"><div class="metric-top"><span class="label">${label}</span>${opts.topRight || ''}</div><span class="value">${value}</span>${bar || (ctx ? `<span class="ctx" title="${esc(ctx)}">${ctx}</span>` : '')}</div>`;
}

// ---------------- TOAST E CONFIRMACAO INLINE ----------------
function toast(msg, kind = 'default') {
  const host = $('#toaster');
  if (!host) return;
  while (host.children.length >= 3) host.firstElementChild.remove();
  const el = document.createElement('div');
  el.className = `toast${kind === 'error' ? ' is-error' : ''}`;
  el.setAttribute('role', kind === 'error' ? 'alert' : 'status');
  el.textContent = msg;
  host.appendChild(el);
  const ttl = kind === 'error' ? 4200 : 2600;
  let timer = null, remaining = ttl, started = Date.now(), paused = false;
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

function armConfirm(btn, label = 'Confirmar?') {
  if (btn.dataset.armed === '1') {
    clearTimeout(btn._armTimer);
    delete btn.dataset.armed;
    btn.classList.remove('is-armed');
    if (btn.dataset.origLabel != null) btn.textContent = btn.dataset.origLabel;
    return true;
  }
  btn.dataset.origLabel ??= btn.textContent;
  btn.dataset.armed = '1';
  btn.classList.add('is-armed');
  btn.textContent = label;
  const reset = () => {
    clearTimeout(btn._armTimer);
    delete btn.dataset.armed;
    btn.classList.remove('is-armed');
    if (btn.dataset.origLabel != null) btn.textContent = btn.dataset.origLabel;
  };
  btn._armTimer = setTimeout(reset, 4000);
  btn.addEventListener('blur', reset, { once: true });
  return false;
}

// ---------------- TEMA ----------------
function renderThemeSeg(instant = false) {
  const cur = MMUI.theme.stored() || 'dark';
  $$('#themeSeg button[data-theme-opt]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.themeOpt === cur)));
  if (instant) $('#themeSeg')?._mm?.sync(true);
}

// ---------------- PREFERENCIAS ----------------
const PREF_KEY = 'mm.prefs';
const getPrefs = () => ({
  previewRealtime: true, previewHover: false, runningGlyphAnim: true, showExperimental: false,
  blindHideTime: false, blindHideTokens: false, blindHideActivity: false, blindHideInspect: false,
  quotaDisplayMode: 'free',
  ...store.get(PREF_KEY, {}),
});
const setPrefs = (patch) => { const next = { ...getPrefs(), ...patch }; store.set(PREF_KEY, next); return next; };

// ---------------- COTA E ICONES (lateral) ----------------
// Ícones dos harnesses: um lugar só, em public/ui.js (MMUI.providerIcons e MMUI.harnessIcon).
const PROVIDER_ICON = MMUI.providerIcons;

// Cor gradual pela fracao RESTANTE (1 = verde cheio, 0.5 = amarelo, 0.25 = laranja, <=0.1 = vermelho).
function quotaColor(remFrac) {
  if (remFrac == null || !Number.isFinite(remFrac)) return 'var(--border-strong)';
  const r = Math.max(0, Math.min(1, remFrac));
  if (r < 0.1) return 'var(--danger)';
  let h;
  if (r >= 0.75) h = 115 + ((r - 0.75) / 0.25) * 30;
  else if (r >= 0.5) h = 85 + ((r - 0.5) / 0.25) * 30;
  else if (r >= 0.25) h = 50 + ((r - 0.25) / 0.25) * 35;
  else h = 25 + ((r - 0.1) / 0.15) * 25;
  return `oklch(var(--ql) var(--qc) ${Math.round(h)})`;
}
const arcDash = (remFrac) => {
  if (remFrac == null) return '0 100';
  const p = Math.max(0, Math.min(100, Math.round(remFrac * 100)));
  return p >= 99 ? '100 0' : p <= 0 ? '0 100' : `${Math.max(3, p)} 100`;
};
function popBarRow(name, remFrac, note) {
  const d = MMFmt.quotaDisplay(remFrac, getPrefs().quotaDisplayMode);
  const color = quotaColor(d.healthFrac);
  const scale = d.displayFrac == null ? 0 : d.displayFrac.toFixed(3);
  return `<div class="rp-row"><div class="rp-row-top"><span>${esc(name)}</span><span class="num c2">${esc(d.text)}</span></div><div class="rp-bar"><i style="background:${color};transform:scaleX(${scale})"></i></div>${note ? `<div class="c3 t-caption">${esc(note)}</div>` : ''}</div>`;
}


function providerRingHtml(key) {
  const p = config.providers?.[key];
  const icon = PROVIDER_ICON[key] || '';
  const summary = config.providerSummary?.[key];
  const sumNote = summary ? `${summary.runs} benchmarks · ${fmtTok(summary.tokensIn + summary.tokensOut)} tokens · ${fmtUsd(summary.cost)}` : 'Nenhum benchmark registrado aqui.';

  let remOuter = null, remInner = null, rows = '', footer = '';
  if (key === 'claude') {
    const q = config.quota?.claude;
    if (q) {
      const w5 = q.windows?.five_hour, w7 = q.windows?.seven_day;
      remOuter = w5?.utilization != null ? 1 - w5.utilization : null;
      remInner = w7?.utilization != null ? 1 - w7.utilization : null;
      const ago = Math.round((Date.now() - new Date(q.at)) / 60000);
      const when = ago < 1 ? 'agora' : `há ${ago < 60 ? ago + ' min' : Math.round(ago / 60) + ' h'}`;
      rows = Object.entries(q.windows || {}).map(([wk, w]) =>
        popBarRow(WINDOW_LABEL[wk] || wk, w?.utilization != null ? 1 - w.utilization : null, fmtReset(w?.resetsAt))
      ).join('');
      footer = `Última leitura ${when}. ${sumNote}`;
    } else {
      rows = '<div class="c3 t-small">Sem leitura de cota ainda.</div>';
      footer = `Use Atualizar para ler as janelas 5h e 7d (chamada mínima ao Haiku, gasta um pouco da cota). ${sumNote}`;
    }
  } else if (key === 'codex') {
    // Lida pelo `codex app-server` (account/rateLimits/read), sem chamar modelo. Com login por API key não há janela.
    const q = config.quota?.codex;
    const entries = Object.entries(q?.windows || {});
    if (entries.length) {
      const main = q.windows['codex.primary'] || entries[0][1];
      const second = q.windows['codex.secondary'] || entries.find(([k]) => q.windows[k] !== main)?.[1];
      remOuter = main?.utilization != null ? 1 - main.utilization : null;
      remInner = second?.utilization != null ? 1 - second.utilization : null;
      rows = entries.map(([, w]) => {
        const span = codexWindowLabel(w.windowMins);
        const name = w.limitId && w.limitId !== 'codex' ? `${w.limitName || w.limitId} · ${span}` : span;
        return popBarRow(name, w.utilization != null ? 1 - w.utilization : null, fmtReset(w.resetsAt));
      }).join('');
      footer = `${q.at ? `Última leitura ${agoText(q.at)}. ` : ''}${q.planType ? `Plano ${q.planType}. ` : ''}${sumNote}`;
    } else {
      rows = '<div class="c3 t-small">Sem leitura de cota ainda.</div>';
      footer = `Use Atualizar para ler os limites da conta ChatGPT (não gasta cota). ${sumNote}`;
    }
  } else if (key === 'antigravity') {
    const q = config.quota?.antigravity;
    const AGY_POOL_LABEL = {
      'gemini-5h': 'Gemini · 5 horas',
      'gemini-weekly': 'Gemini · Semanal',
      'gemini-argon-wtu-weekly': 'Gemini Argon · Semanal',
      '3p-5h': 'Claude / GPT (3P) · 5 horas',
      '3p-weekly': 'Claude / GPT (3P) · Semanal',
    };
    if (q?.pools) {
      remOuter = q.pools['gemini-5h']?.remaining_fraction ?? null;
      remInner = q.pools['gemini-weekly']?.remaining_fraction ?? null;
      const list = q.groups?.length ? q.groups.flatMap((g) => g.buckets || []) : Object.values(q.pools);
      rows = list.map((b) => popBarRow(AGY_POOL_LABEL[b.id] || b.name || b.id, b.remaining_fraction ?? null, b.resetsAt ? fmtReset(b.resetsAt) : '')).join('');
      const ago = q.at ? Math.round((Date.now() - new Date(q.at)) / 60000) : null;
      const when = ago == null ? '' : ago < 1 ? 'agora' : `há ${ago < 60 ? ago + ' min' : Math.round(ago / 60) + ' h'}`;
      footer = `${when ? `Última leitura ${when}. ` : ''}${sumNote}`;
    } else {
      rows = Object.values(AGY_POOL_LABEL).map((label) => `<div class="rp-row-top"><span>${esc(label)}</span><span class="c3">—</span></div>`).join('');
      footer = `Sem leitura de cota do agy ainda. ${sumNote}`;
    }
  } else if (key === 'opencode') {
    const st = config.providerStats?.opencode;
    if (st) {
      const tok = (st.tokens?.input || 0) + (st.tokens?.output || 0) + (st.tokens?.reasoning || 0);
      rows = `<div class="rp-row-top"><span>Sessões (7 dias)</span><span class="num">${st.sessions ?? 0}</span></div>` +
        `<div class="rp-row-top"><span>Tokens (7 dias)</span><span class="num">${fmtTok(tok)}</span></div>` +
        `<div class="rp-row-top"><span>Custo CLI (7 dias)</span><span class="num">${fmtUsd(st.cost || 0)}</span></div>`;
      footer = `Cobrança por API / provider (sem janela 5h/7d). ${sumNote}`;
    } else {
      rows = '<div class="c3 t-small">Cobrança por API / provider.</div>';
      footer = sumNote;
    }
  } else {
    rows = '<div class="c3 t-small">CLI não informa janela de cota.</div>';
    footer = sumNote;
  }

  const dOuter = MMFmt.quotaDisplay(remOuter, getPrefs().quotaDisplayMode);
  const dInner = MMFmt.quotaDisplay(remInner, getPrefs().quotaDisplayMode);
  const outerColor = quotaColor(dOuter.healthFrac);
  const innerColor = quotaColor(dInner.healthFrac);
  const headText = dOuter.displayFrac != null ? dOuter.text : 'local';
  const aria = dOuter.displayFrac != null ? `${p.label} — ${dOuter.text}` : p.label;
  return `<div class="ring-item" tabindex="0" aria-label="${esc(aria)}">
    <svg class="ring" viewBox="0 0 44 44" aria-hidden="true">
      <circle class="t" cx="22" cy="22" r="20"></circle>
      ${dOuter.displayFrac != null ? `<circle class="a" cx="22" cy="22" r="20" pathLength="100" transform="rotate(-90 22 22)" style="stroke:${outerColor};stroke-dasharray:${arcDash(dOuter.displayFrac)}"></circle>` : ''}
      <circle class="t" cx="22" cy="22" r="15"></circle>
      ${dInner.displayFrac != null ? `<circle class="a" cx="22" cy="22" r="15" pathLength="100" transform="rotate(-90 22 22)" style="stroke:${innerColor};stroke-dasharray:${arcDash(dInner.displayFrac)}"></circle>` : ''}
    </svg>
    <span class="ring-icon" aria-hidden="true">${icon}</span>
    <div class="ring-pop" role="tooltip">
      <div class="rp-head"><span>${esc(p.label)}</span><span class="c3 t-caption">${esc(headText)}</span></div>
      <div class="rp-list">${rows}</div>
      <div class="rp-note">${esc(footer)}</div>
    </div>
  </div>`;
}

function renderQuotaBox() {
  const keys = ['claude', 'antigravity', 'codex', 'opencode'].filter(
    (k) => config.providers?.[k] && (config.availability?.[k] || config.quota?.[k] || config.providerSummary?.[k])
  );
  $('#quotaBox').innerHTML = keys.map(providerRingHtml).join('') || '<span class="c3 t-caption">Nenhum CLI detectado</span>';
}

// ---------------- NOVO BENCHMARK ----------------
// CLIs experimentais (parsers não validados com o CLI real) só aparecem com a preferência ligada, ou se a linha já usa um deles.
function providerOptions(sel) {
  const showExp = getPrefs().showExperimental;
  return Object.entries(config.providers).filter(([k, p]) => !p.experimental || showExp || k === sel).map(([k, p]) =>
    `<option value="${k}" data-icon="${esc(k)}" ${k === sel ? 'selected' : ''}>${esc(p.label)}${config.availability[k] === false ? ' (não instalado)' : ''}</option>`).join('');
}

const EFFORT_SUFFIX_RE = /-(minimal|low|medium|high|xhigh|max|ultra)$/i;
function effortsForModel(p, modelId) {
  if (!p) return [];
  const raw = String(modelId || '').trim();
  const base = raw.includes('#') && (p.parser === 'opencode-json' || (p.effortArgs || []).includes('--variant'))
    ? raw.slice(0, raw.lastIndexOf('#')).trim()
    : raw;
  const m = (p.models || []).find((x) => x.id === base || x.id === raw);
  return Array.isArray(m?.efforts) ? m.efforts : (p.efforts || []);
}
function normalizeUiModelEffort(p, rawModel, rawEffort) {
  let mVal = String(rawModel || '').trim();
  let eVal = String(rawEffort || '').trim().toLowerCase();
  if (!mVal) return { model: mVal, effort: eVal };
  if (mVal.includes('#') && (p?.parser === 'opencode-json' || (p?.effortArgs || []).includes('--variant'))) {
    const hashIdx = mVal.lastIndexOf('#');
    const base = mVal.slice(0, hashIdx).trim();
    const variant = mVal.slice(hashIdx + 1).trim().toLowerCase();
    if (base && variant) {
      mVal = base;
      eVal = eVal || variant;
    }
  }
  const models = p?.models || [];
  const exact = models.find((x) => x.id === mVal);
  const usesEffortInModel = !!p?.effortInModel || exact?.effortInModel === true;
  if (!usesEffortInModel) {
    const match = mVal.match(EFFORT_SUFFIX_RE);
    if (match) {
      const base = mVal.slice(0, -match[0].length);
      const baseModel = models.find((x) => x.id === base && x.effortInModel === true);
      if (baseModel) return { model: baseModel.id, effort: eVal || match[1].toLowerCase() };
    }
    return { model: mVal, effort: eVal };
  }
  if (exact) return { model: exact.id, effort: exact.effortInModel === false ? '' : eVal };
  const match = mVal.match(EFFORT_SUFFIX_RE);
  if (match) {
    const base = mVal.slice(0, -match[0].length);
    const baseModel = models.find((x) => x.id === base && x.effortInModel !== false);
    if (baseModel) return { model: baseModel.id, effort: eVal || match[1].toLowerCase() };
  }
  return { model: mVal, effort: eVal };
}

function addInstanceRow(inst = {}, { prepend = false } = {}) {
  const node = $('#instRowTpl').content.firstElementChild.cloneNode(true);
  const prov = $('.f-provider', node), model = $('.f-model', node), effort = $('.f-effort', node), mode = $('.f-mode', node);
  prov.innerHTML = providerOptions(inst.provider || Object.keys(config.providers).find((k) => !config.providers[k].experimental));
  node.dataset.skills = JSON.stringify(inst.skills || []);
  node._opts = { ...(inst.options || {}) };
  node._plugins = Array.isArray(inst.plugins) ? [...inst.plugins] : [];
  node._variantLabel = inst.variantLabel || '';
  node._promptOverride = inst.promptOverride ?? null;
  node._rulesOverride = inst.rulesOverride ?? null;
  node._mcpConfig = inst.mcpConfig ? JSON.parse(JSON.stringify(inst.mcpConfig)) : null;
  node._openPanel = null;
  if (prepend) $('#instances').prepend(node);
  else $('#instances').appendChild(node);
  [prov, effort, mode].forEach(enhanceSelect);
  enhanceCombobox(model, () => (config.providers[prov.value].models || []).map((m) => ({ value: m.id, label: m.label })));

  const CHEV_ICO = '<svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4 4-4"/></svg>';

  const syncPickerBadges = () => {
    const skCount = JSON.parse(node.dataset.skills || '[]').length;
    const skTot = config.skills?.length || 0;
    const skBtn = $('.inst-opts [data-opt="skills"]', node);
    if (skBtn) {
      skBtn.classList.toggle('has-count', skCount > 0);
      skBtn.setAttribute('aria-expanded', String(node._openPanel === 'skills'));
      const lbl = skBtn.querySelector('.opt-lbl');
      if (lbl) lbl.textContent = `Skills (${skCount}/${skTot})`;
    }
    const plCount = node._plugins?.length || 0;
    const plTot = config.plugins?.length || 0;
    const plBtn = $('.inst-opts [data-opt="plugins"]', node);
    if (plBtn) {
      plBtn.classList.toggle('has-count', plCount > 0);
      plBtn.setAttribute('aria-expanded', String(node._openPanel === 'plugins'));
      const lbl = plBtn.querySelector('.opt-lbl');
      if (lbl) lbl.textContent = `Plugins (${plCount}/${plTot})`;
    }
  };

  const renderPluginsPick = () => {
    const pick = $('.plugins-pick', node);
    const list = config.plugins || [];
    const show = prov.value === 'claude' && node._openPanel === 'plugins' && list.length > 0;
    pick.classList.toggle('hidden', !show);
    if (!show) return;
    const chosen = new Set(node._plugins);
    pick.innerHTML = list.map((pl) => `<label class="pick-row" title="${esc(pl.id)}">
      <span class="pick-meta"><span class="pick-name">${esc(pl.name)}</span><span class="pick-src">${esc(pl.marketplace || pl.version)}</span></span>
      <input type="checkbox" role="switch" class="switch switch-sm" data-pid="${esc(pl.id)}" ${chosen.has(pl.id) ? 'checked' : ''}>
    </label>`).join('');
    pick.onchange = (e) => {
      if (!e.target.matches('input[data-pid]')) return;
      e.target.checked ? chosen.add(e.target.dataset.pid) : chosen.delete(e.target.dataset.pid);
      node._plugins = [...chosen];
      syncPickerBadges();
      renderNeutrality();
    };
  };

  const renderSkillDrawer = () => {
    const pick = $('.skills-pick', node);
    const show = mode.value !== 'full' && node._openPanel === 'skills';
    pick.classList.toggle('hidden', !show);
    if (!show) return;
    const chosen = new Set(JSON.parse(node.dataset.skills || '[]'));
    if (!config.skills.length) {
      pick.innerHTML = '<span class="hint">Nenhuma skill encontrada. Coloque pastas com SKILL.md na pasta skills do Crucible.</span>';
      return;
    }
    pick.innerHTML = config.skills.map((s) => `<label class="pick-row" title="${esc(s.description)}">
      <span class="pick-meta"><span class="pick-name">${esc(s.name)}</span><span class="pick-src">${esc(s.source)}</span></span>
      <input type="checkbox" role="switch" class="switch switch-sm" data-id="${esc(s.id)}" ${chosen.has(s.id) ? 'checked' : ''}>
    </label>`).join('');
    pick.onchange = (e) => {
      if (!e.target.matches('input[data-id]')) return;
      e.target.checked ? chosen.add(e.target.dataset.id) : chosen.delete(e.target.dataset.id);
      node.dataset.skills = JSON.stringify([...chosen]);
      if (chosen.size && mode.value === 'pure') {
        mode.value = 'skills';
        mode._mm?.sync();
        syncIso();
      }
      syncPickerBadges();
      renderNeutrality();
    };
  };

  const renderInstOpts = () => {
    const box = $('.inst-opts', node);
    const pr = prov.value;
    const o = node._opts;
    const chip = (key, label, pressed, warn = false, title = '') =>
      `<button type="button" class="opt-chip${warn ? ' is-warn' : ''}" data-opt="${key}" aria-pressed="${!!pressed}"${title ? ` title="${esc(title)}"` : ''}>${esc(label)}</button>`;
    const picker = (key, label, open, count, title = '') =>
      `<button type="button" class="opt-chip opt-picker${count > 0 ? ' has-count' : ''}" data-opt="${key}" aria-expanded="${!!open}"${title ? ` title="${esc(title)}"` : ''}><span class="opt-lbl">${esc(label)}</span>${CHEV_ICO}</button>`;
    const parts = [];
    const skCount = JSON.parse(node.dataset.skills || '[]').length;
    const skTot = config.skills?.length || 0;
    if (pr === 'claude') {
      const isOpusPlan = model.value.trim() === 'opusplan';
      const plCount = config.plugins?.length || 0;
      const activePl = node._plugins?.length || 0;
      parts.push(
        chip('fast', 'Fast', o.fast, false, 'Ativa fastMode (--settings)'),
        chip('opusplan', 'OpusPlan', isOpusPlan, false, 'Usa modelo opusplan (planeja Opus, executa Sonnet)'),
        chip('plan', 'Plan (só texto)', o.plan, true, 'Modo somente leitura: gera apenas plano sem editar arquivos'),
      );
      if (mode.value !== 'full' && skTot) parts.push(picker('skills', `Skills (${skCount}/${skTot})`, node._openPanel === 'skills', skCount, 'Selecionar skills desta instância'));
      if (plCount) parts.push(picker('plugins', `Plugins (${activePl}/${plCount})`, node._openPanel === 'plugins', activePl, 'Todos desligados por padrão; ative apenas os desejados nesta instância'));
    } else if (pr === 'antigravity') {
      const cur = model.value.trim();
      const modelIds = new Set((config.providers.antigravity?.models || []).map((m) => m.id));
      if (modelIds.has('gemini-pro-orchestrator-neon')) parts.push(chip('orq-neon', 'Orq. Neon', cur === 'gemini-pro-orchestrator-neon', false, 'Orchestrator (Neon)'));
      if (modelIds.has('gemini-pro-orchestrator')) parts.push(chip('orq-carbon', 'Orq. Carbon', cur === 'gemini-pro-orchestrator', false, 'Orchestrator (Carbon)'));
      if (modelIds.has('gemini-pro-orchestrator-argon')) parts.push(chip('orq-argon', 'Orq. Argon', cur === 'gemini-pro-orchestrator-argon', false, 'Orchestrator (Argon)'));
      parts.push(
        chip('sandbox', 'Sandbox', o.sandbox, false, 'Restringe terminal com --sandbox'),
        chip('plan', 'Plan (só texto)', o.plan, true, 'Modo somente leitura: gera apenas plano sem editar arquivos'),
      );
      if (mode.value !== 'full' && skTot) parts.push(picker('skills', `Skills (${skCount}/${skTot})`, node._openPanel === 'skills', skCount, 'Selecionar skills desta instância'));
    } else if (pr === 'opencode') {
      parts.push(
        chip('thinking', 'Thinking', o.thinking, false, 'Exibe blocos de raciocínio (--thinking)'),
        `<input type="text" class="opt-agent" data-opt-agent value="${esc(o.agent || '')}" placeholder="Agent (opcional)" aria-label="Agent do OpenCode">`,
      );
      if (mode.value !== 'full' && skTot) parts.push(picker('skills', `Skills (${skCount}/${skTot})`, node._openPanel === 'skills', skCount, 'Selecionar skills desta instância'));
    } else if (mode.value !== 'full' && skTot) {
      parts.push(picker('skills', `Skills (${skCount}/${skTot})`, node._openPanel === 'skills', skCount, 'Selecionar skills desta instância'));
    }
    box.innerHTML = parts.join('');
    renderSkillDrawer();
    renderPluginsPick();
  };

  $('.inst-opts', node).addEventListener('click', (e) => {
    const b = e.target.closest('[data-opt]');
    if (!b) return;
    const k = b.dataset.opt;
    if (k === 'plugins' || k === 'skills') {
      node._openPanel = node._openPanel === k ? null : k;
      syncPickerBadges();
      renderSkillDrawer();
      renderPluginsPick();
      return;
    }
    if (k === 'opusplan') {
      if (model.value.trim() === 'opusplan') model.value = config.providers.claude.models?.[0]?.id || 'claude-opus-5-5';
      else model.value = 'opusplan';
      renderInstOpts(); renderNeutrality(); return;
    }
    if (k.startsWith('orq-')) {
      const map = { 'orq-neon': 'gemini-pro-orchestrator-neon', 'orq-carbon': 'gemini-pro-orchestrator', 'orq-argon': 'gemini-pro-orchestrator-argon' };
      model.value = model.value.trim() === map[k] ? (config.providers.antigravity.models?.[0]?.id || 'gemini-4-neon') : map[k];
      syncEfforts(true); renderInstOpts(); renderNeutrality(); return;
    }
    node._opts[k] = !node._opts[k];
    renderInstOpts();
  });
  $('.inst-opts', node).addEventListener('input', (e) => {
    if (e.target.matches('[data-opt-agent]')) node._opts.agent = e.target.value.trim();
  });

  const syncIso = () => {
    const p = config.providers[prov.value];
    const iso = mode.value === 'full' ? 'none' : (p.isolation?.[mode.value] || 'partial');
    const isoEl = $('.iso', node);
    isoEl.className = `iso ${iso}`;
    isoEl.textContent = iso === 'strict' ? 'Verificável' : iso === 'partial' ? 'Parcial' : 'Livre';
    isoEl.title = iso === 'strict' ? 'Flags de isolamento aplicadas; o app confere na sessão o que de fato carregou' : iso === 'partial' ? 'Esta ferramenta não tem flags para bloquear contexto global' : 'Usa tudo que o usuário tem instalado';
  };
  const syncEfforts = (preserve = true) => {
    const p = config.providers[prov.value];
    const list = effortsForModel(p, model.value);
    const prev = preserve ? effort.value : '';
    effort.innerHTML = list?.length
      ? `<option value="">Padrão</option>` + list.map((e) => `<option>${esc(e)}</option>`).join('')
      : `<option value="">No modelo</option>`;
    effort.disabled = !list?.length;
    effort.value = list?.includes(prev) ? prev : '';
  };
  const refresh = () => {
    const p = config.providers[prov.value];
    model.value = p.models?.[0]?.id || '';
    syncEfforts(false);
    if (prov.value !== 'claude' && node._openPanel === 'plugins') node._openPanel = null;
    refreshMode();
  };
  const refreshMode = () => {
    const p = config.providers[prov.value];
    syncIso();
    if (mode.value === 'full' && node._openPanel === 'skills') node._openPanel = null;
    renderInstOpts();
    const notes = [];
    if (config.availability[prov.value] === false) notes.push(`"${p.command}" não foi encontrado no PATH.`);
    if (config.cliVersions?.[prov.value]?.note) notes.push(config.cliVersions[prov.value].note);
    if (p.experimental) notes.push('CLI experimental: a leitura da saída não foi validada com o CLI real.');
    if (p.note) notes.push(p.note);
    $('.inst-note', node).textContent = notes.join(' ');
    renderNeutrality();
  };
  prov.onchange = () => {
    node.dataset.skills = '[]';
    node._plugins = [];
    node._openPanel = null;
    refresh();
  };
  mode.onchange = refreshMode;
  model.oninput = () => { syncEfforts(true); renderInstOpts(); renderNeutrality(); };
  node._syncModels = () => {
    const p = config.providers[prov.value];
    if (!model.value.trim() && p?.models?.[0]?.id) model.value = p.models[0].id;
    const norm = normalizeUiModelEffort(p, model.value, effort.value);
    if (norm.model !== model.value.trim()) model.value = norm.model;
    syncEfforts(true);
    if (norm.effort && [...effort.options].some((o) => o.value === norm.effort)) effort.value = norm.effort;
    renderInstOpts();
  };
  $('.f-remove', node).onclick = () => { node.remove(); renderNeutrality(); };

  refresh();
  if (inst.model != null || inst.effort != null) {
    const norm = normalizeUiModelEffort(config.providers[prov.value], inst.model != null ? inst.model : model.value, inst.effort);
    if (inst.model != null) { model.value = norm.model; syncEfforts(false); }
    if (norm.effort) effort.value = norm.effort;
    else if (inst.effort != null) effort.value = '';
  }
  if (inst.mode) mode.value = inst.mode;
  const vBar = $('.variant-bar', node), vInp = $('.f-variant', node), vChips = $('.variant-chips', node);
  if (vBar && (node._variantLabel || node._promptOverride != null || node._rulesOverride != null || node._mcpConfig)) {
    vBar.classList.remove('hidden');
    if (vInp) {
      vInp.value = node._variantLabel;
      vInp.addEventListener('input', () => { node._variantLabel = vInp.value.trim(); });
    }
    const chips = [];
    if (node._promptOverride != null) chips.push('<span class="icard-tag">Prompt personalizado</span>');
    if (node._rulesOverride != null) chips.push('<span class="icard-tag">Regras personalizadas</span>');
    if (node._mcpConfig?.mode === 'custom') chips.push(`<span class="icard-tag">MCP: ${esc(Object.keys(node._mcpConfig.servers || {}).join(', ') || 'custom')}</span>`);
    else if (node._mcpConfig?.mode === 'none') chips.push('<span class="icard-tag">Sem MCP</span>');
    if (vChips) vChips.innerHTML = chips.join('');
  }
  refreshMode();
  if (inst._openSkills) { node._openPanel = 'skills'; syncPickerBadges(); renderSkillDrawer(); }
}

// ---------------- REORDENAR INSTÂNCIAS ----------------
// A ordem das linhas é a ordem enviada ao servidor, e portanto a ordem dos cards e da tabela.
(function initReorder() {
  const list = $('#instances');
  let dragging = null;
  const rows = () => $$('.inst-row', list);
  const clear = () => rows().forEach((r) => r.classList.remove('drop-before', 'drop-after', 'is-dragging'));
  // Só a alça liga o arrasto: assim selecionar texto nos campos continua normal.
  list.addEventListener('mousedown', (e) => { const h = e.target.closest('.drag-handle'); if (h) h.closest('.inst-row').draggable = true; });
  document.addEventListener('mouseup', () => rows().forEach((r) => { if (!dragging) r.draggable = false; }));
  list.addEventListener('dragstart', (e) => {
    const row = e.target.closest('.inst-row');
    if (!row || !row.draggable) return;
    dragging = row;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', 'instancia');
    row.classList.add('is-dragging');
  });
  const target = (y) => {
    const others = rows().filter((r) => r !== dragging);
    for (const r of others) { const b = r.getBoundingClientRect(); if (y < b.top + b.height / 2) return { row: r, before: true }; }
    return others.length ? { row: others.at(-1), before: false } : null;
  };
  list.addEventListener('dragover', (e) => {
    if (!dragging) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const t = target(e.clientY);
    rows().forEach((r) => r.classList.remove('drop-before', 'drop-after'));
    if (t) t.row.classList.add(t.before ? 'drop-before' : 'drop-after');
  });
  list.addEventListener('drop', (e) => {
    if (!dragging) return;
    e.preventDefault();
    const t = target(e.clientY);
    if (t) t.before ? t.row.before(dragging) : t.row.after(dragging);
  });
  list.addEventListener('dragend', () => { if (dragging) dragging.draggable = false; dragging = null; clear(); });
  // Teclado: foco na alça + seta para cima/baixo move a linha.
  list.addEventListener('keydown', (e) => {
    const h = e.target.closest('.drag-handle');
    if (!h || !['ArrowUp', 'ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    const row = h.closest('.inst-row');
    const sib = e.key === 'ArrowUp' ? row.previousElementSibling : row.nextElementSibling;
    if (!sib) return;
    e.key === 'ArrowUp' ? sib.before(row) : sib.after(row);
    $('.drag-handle', row).focus();
  });
})();

let pendingExperiment = null;
function readInstances() {
  return $$('#instances .inst-row').map((n) => {
    const provider = $('.f-provider', n).value;
    const mode = $('.f-mode', n).value;
    const variantLabel = $('.f-variant', n)?.value?.trim() || n._variantLabel || '';
    return {
      provider, model: $('.f-model', n).value.trim(), effort: $('.f-effort', n).value,
      mode, skills: mode === 'skills' ? JSON.parse(n.dataset.skills || '[]') : [],
      options: { ...(n._opts || {}) },
      ...(provider === 'claude' ? { plugins: [...(n._plugins || [])] } : {}),
      ...(variantLabel ? { variantLabel } : {}),
      ...(n._promptOverride != null ? { promptOverride: n._promptOverride } : {}),
      ...(n._rulesOverride != null ? { rulesOverride: n._rulesOverride } : {}),
      ...(n._mcpConfig ? { mcpConfig: n._mcpConfig } : {}),
    };
  });
}

function renderNeutrality() {
  if (!config) return;
  const insts = readInstances();
  const box = $('#neutrality');
  if (!insts.length) { box.innerHTML = '<span class="hint">Adicione uma instância para ver o diagnóstico.</span>'; $('#neutralSummary').textContent = ''; return; }
  const byProv = {};
  insts.forEach((i) => { (byProv[i.provider] ||= new Set()).add(i.mode); });
  const parts = Object.entries(byProv).map(([prov, modes]) => {
    const p = config.providers[prov];
    const items = (config.diagnostics[prov] || []).filter((g) => g.exists).map((g) => {
      const leaks = [...modes].filter((m) => m !== 'full' && !g.blockedIn.includes(m));
      return `<li class="${leaks.length ? 'leak' : ''}"><span class="num">${esc(g.path)}</span> (${esc(g.kind)}): ${leaks.length ? `vaza em ${leaks.map((m) => MODE_LABEL[m].toLowerCase()).join(', ')}` : 'bloqueado'}</li>`;
    });
    return `<div><div class="n-prov">${esc(p.label)}</div><div class="c3">${[...modes].map((m) => MODE_LABEL[m]).join(', ')}</div>${items.length ? `<ul>${items.join('')}</ul>` : '<div class="c3">Nenhum contexto global detectado.</div>'}</div>`;
  });
  const controlled = insts.filter((i) => i.mode !== 'full');
  const mixed = new Set(controlled.map((i) => config.providers[i.provider].isolation?.[i.mode] || 'partial'));
  const verdict = mixed.size > 1
    ? '<p class="text-warning">Níveis de isolamento diferentes entre instâncias controladas. Quem tem isolamento parcial ainda pode receber instruções, skills ou MCP globais.</p>'
    : '<p class="c2">Mesmo prompt, regras, permissões e tempo limite para todas as instâncias.</p>';
  box.innerHTML = verdict + parts.join('');
  $('#neutralSummary').textContent = mixed.size > 1 ? 'Atenção' : 'Equilibrado';
  $('#neutralSummary').className = mixed.size > 1 ? 't-small text-warning' : 't-small c3';
}

// ---------------- BIBLIOTECA DE PROMPTS ----------------
function renderPromptLib() {
  const groups = {};
  for (const p of config.prompts) (groups[p.category || 'Outros'] ||= []).push(p);
  $('#promptLib').innerHTML = '<option value="">Prompt livre</option>' + Object.entries(groups).map(([g, ps]) =>
    `<optgroup label="${esc(g)}">${ps.map((p) => `<option value="${esc(p.id)}">${esc(p.title)}${p.difficulty ? ` (${esc(p.difficulty)})` : ''}</option>`).join('')}</optgroup>`).join('');
}
function updatePromptLibInfo() {
  const p = config.prompts.find((x) => x.id === $('#promptLib').value);
  if (!p) { $('#promptLibInfo').textContent = ''; return; }
  const modified = p.prompt.trim() !== $('#prompt').value.trim();
  const parts = [`${config.types?.[p.type]?.label || 'Página ou componente'}.`];
  if (p.verify) parts.push('Testes automáticos ao final.');
  if (p.fixtures?.length) parts.push(`Arquivos de entrada: ${p.fixtures.length > 3 ? `${p.fixtures.length} arquivos` : p.fixtures.join(', ')}.`);
  if (p.checklist.length) parts.push(`Checklist de ${p.checklist.length} itens, não enviado ao modelo.`);
  const missing = (p.requires || []).filter((t) => config.tools?.[t] === false);
  $('#promptLibInfo').innerHTML = esc(parts.join(' ')) +
    (missing.length ? ` <span class="text-warning">Requer ${esc(missing.join(', '))}, não encontrado no PATH.</span>` : '') +
    (modified ? ' <span class="text-warning">Texto modificado.</span>' : '');
}
function selectLibPrompt(id) {
  $('#promptLib').value = id || '';
  const p = config.prompts.find((x) => x.id === id);
  if (p) {
    $('#prompt').value = p.prompt;
    if (Array.isArray(p.followUps) && p.followUps.length) setFollowUps(p.followUps);
  }
  updatePromptLibInfo();
}

// ---------------- TURNOS SEGUINTES ----------------
// Até 5 textos extras, enviados na mesma conversa depois que o turno anterior termina (o mesmo para todas as instâncias).
const MAX_TURNS = 5;
const ICON_X = '<svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>';
let turnSeq = 0;
function renumberTurns() {
  $$('#followUps .turn-row').forEach((row, k) => {
    $('label', row).textContent = `Turno ${k + 2}`;
    $('.turn-remove', row)?.setAttribute('aria-label', `Remover turno ${k + 2}`);
  });
  $('#addTurnBtn').disabled = $$('#followUps .turn-row').length >= MAX_TURNS;
}
function addFollowUp(text = '') {
  if ($$('#followUps .turn-row').length >= MAX_TURNS) return null;
  const id = `turn-${++turnSeq}`;
  const row = document.createElement('div');
  row.className = 'turn-row';
  row.innerHTML = `<div class="field"><label for="${id}"></label><textarea id="${id}" rows="3" placeholder="Agora adicione um modo escuro, sem quebrar o que já funciona."></textarea></div>
    <div class="turn-actions">
      <button type="button" class="btn btn-text btn-icon turn-voice" aria-pressed="false"></button>
      <button type="button" class="btn btn-text btn-icon turn-remove">${ICON_X}</button>
    </div>`;
  const ta = $('textarea', row);
  ta.value = text;
  $('.turn-remove', row).onclick = () => { row.remove(); renumberTurns(); scheduleEstimate(); };
  ta.addEventListener('input', scheduleEstimate);
  if (typeof bindVoiceTarget === 'function') {
    bindVoiceTarget({ button: $('.turn-voice', row), textarea: ta, compact: true });
  }
  $('#followUps').appendChild(row);
  renumberTurns();
  return row;
}
const readFollowUps = () => $$('#followUps textarea').map((t) => t.value.trim()).filter(Boolean);
function setFollowUps(list) { $('#followUps').innerHTML = ''; (list || []).forEach((t) => addFollowUp(t)); renumberTurns(); }

// ---------------- SUÍTE ----------------
const isSuiteMode = () => $('#suiteToggle').checked;
function renderSuitePick() {
  const chosen = new Set(store.get('mm.suitePick', []));
  $('#suitePick').innerHTML = config.prompts.map((p) => `<label class="check"><input type="checkbox" value="${esc(p.id)}" ${chosen.has(p.id) ? 'checked' : ''}>
    <span>${esc(p.title)}${p.verify ? ' <small>com testes</small>' : ''}</span></label>`).join('') || '<span class="hint">Nenhum prompt em prompts/.</span>';
  updateSuiteHint();
}
const readSuitePick = () => $$('#suitePick input:checked').map((x) => x.value);
function updateSuiteHint() {
  const n = readSuitePick().length;
  $('#suiteHint').textContent = n ? `${n} ${n > 1 ? 'prompts' : 'prompt'}: ${n > 1 ? `${n} benchmarks, um depois do outro` : '1 benchmark'}, com as mesmas instâncias e regras.` : 'Marque os prompts da suíte. Cada um vira um benchmark, um depois do outro.';
}
function syncSuiteMode() {
  const on = isSuiteMode();
  $('#singleBox').classList.toggle('hidden', on);
  $('#suiteBox').classList.toggle('hidden', !on);
  $('#runBtn').textContent = on ? 'Rodar suíte' : 'Rodar benchmark';
  scheduleEstimate();
}
const setPick = (fn) => { $$('#suitePick input').forEach((x) => { x.checked = fn(config.prompts.find((p) => p.id === x.value)); }); store.set('mm.suitePick', readSuitePick()); updateSuiteHint(); scheduleEstimate(); };

// ---------------- ESTIMATIVA ----------------
// Custo pela média do histórico da mesma configuração; cota de 5 horas pela relação pp por dólar medida nos benchmarks anteriores.
let estimateTimer = null, lastEstimate = null;
const cleanPosNum = (v) => {
  if (v === '' || v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};
function scheduleEstimate() { clearTimeout(estimateTimer); estimateTimer = setTimeout(updateEstimate, 400); }
async function updateEstimate() {
  if (!config) return;
  const instances = readInstances();
  const repeats = Number($('#repeats').value) || 1;
  const followUps = readFollowUps();
  const box = $('#estimate');
  if (!instances.length) { box.textContent = ''; lastEstimate = null; return; }
  let ests;
  try {
    const targets = isSuiteMode() ? readSuitePick().map((promptId) => ({ promptId })) : [{ promptId: $('#promptLib').value || undefined, prompt: $('#prompt').value }];
    if (!targets.length) { box.textContent = ''; lastEstimate = null; return; }
    ests = await Promise.all(targets.map((t) => api('/api/estimate', { method: 'POST', body: { ...t, instances, repeats, followUps } })));
  } catch { box.textContent = ''; return; }
  const known = ests.filter((e) => e.totalCost != null);
  const missing = ests.reduce((a, e) => a + e.missing, 0);
  const cost = known.reduce((a, e) => a + e.totalCost, 0);
  const pp = ests.every((e) => !e.claudeCost || e.pp != null) ? ests.reduce((a, e) => a + (e.pp || 0), 0) : null;
  const e0 = ests[0];
  const over = e0.hasClaude && pp != null && e0.current != null && e0.current * 100 + pp > 100;
  const gr = config.guardrails || {};
  const costCap = isSuiteMode()
    ? cleanPosNum(gr.maxSuiteCostUsd)
    : (cleanPosNum($('#runMaxCostUsd')?.value) ?? cleanPosNum(gr.maxRunCostUsd));
  const q5hCap = cleanPosNum($('#runMaxQuota5hPct')?.value) ?? cleanPosNum(gr.maxClaudeQuota5hPct);
  const overCost = costCap != null && known.length > 0 && cost >= costCap;
  const overQuotaCap = q5hCap != null && e0.hasClaude && pp != null && e0.current != null && (e0.current * 100 + pp) >= q5hCap;
  lastEstimate = { over, overCost, overQuotaCap, pp, current: e0.current };
  const parts = [];
  parts.push(known.length ? `Custo estimado ~${fmtUsd(cost)}${missing ? `, sem histórico para ${missing} ${missing > 1 ? 'instâncias' : 'instância'}` : ''}.` : 'Sem histórico para estimar o custo.');
  if (e0.hasClaude) {
    const now = e0.current != null ? ` (agora ${pct(e0.current)})` : '';
    parts.push(pp != null && pp > 0 ? `Cota de 5 horas: ~+${Math.max(1, Math.round(pp))} pp${now}.` : `Cota de 5 horas: sem leituras suficientes para estimar${now}.`);
  }
  if (followUps.length) parts.push('Turnos seguintes não entram na estimativa.');
  const warnMsgs = [];
  if (overCost) warnMsgs.push(`Custo estimado excede o teto de ${fmtUsd(costCap)}.`);
  if (overQuotaCap) warnMsgs.push(`Cota estimada excede o teto de ${Math.round(q5hCap)}%.`);
  if (over && !overQuotaCap) warnMsgs.push('Pode passar do limite da janela de 5 horas.');
  box.className = overCost || overQuotaCap ? 't-small text-danger' : over ? 't-small text-warning' : 't-small c3';
  box.textContent = (warnMsgs.length ? warnMsgs.join(' ') + ' ' : '') + parts.join(' ');
}

function collectRunPayload() {
  const suite = isSuiteMode();
  const tags = parseTagInput($('#newTagsInput')?.value);
  const runMaxCostUsd = cleanPosNum($('#runMaxCostUsd')?.value);
  const runMaxQuota5hPct = cleanPosNum($('#runMaxQuota5hPct')?.value);
  const guardrailsOverride = (runMaxCostUsd != null || runMaxQuota5hPct != null)
    ? { ...(runMaxCostUsd != null ? { maxRunCostUsd: runMaxCostUsd } : {}), ...(runMaxQuota5hPct != null ? { maxClaudeQuota5hPct: runMaxQuota5hPct } : {}) }
    : null;
  let gitRepo = null;
  if (typeof wsMode !== 'undefined' && wsMode === 'git') {
    const selVal = $('#gitRepoSelect')?.value || '';
    const customPath = ($('#gitCustomPath')?.value || '').trim();
    const repoId = selVal && selVal !== '__custom__' ? selVal : '';
    const repoPath = !repoId ? customPath : '';
    const verifyCmd = ($('#gitVerifyCmd')?.value || '').trim();
    gitRepo = {
      ...(repoId ? { repoId } : {}),
      ...(repoPath ? { repoPath } : {}),
      ref: ($('#gitRefInput')?.value || 'HEAD').trim() || 'HEAD',
      includeDirty: !!$('#gitIncludeDirty')?.checked,
      rulesStrategy: $('#gitRulesStrategy')?.value || 'preserve_repo',
      ...(verifyCmd ? { verifyCmd } : {}),
    };
  }
  const body = {
    promptId: suite ? undefined : $('#promptLib').value || undefined,
    prompt: suite ? undefined : $('#prompt').value,
    rules: $('#rules').value,
    instances: readInstances(),
    followUps: readFollowUps(),
    ...(tags.length ? { tags } : {}),
    settings: {
      permissions: $('#permissions').value, timeoutMin: Number($('#timeoutMin').value), schedule: $('#schedule').value, measureQuota: $('#measureQuota').checked,
      repeats: Math.max(1, Math.min(20, Math.round(Number($('#repeats').value)) || 1)), maxParallel: Math.max(0, Math.min(20, Math.round(Number($('#maxParallel').value)) || 0)),
      ...(pendingExperiment ? { experiment: pendingExperiment } : {}),
      ...(guardrailsOverride ? { guardrails: guardrailsOverride } : {}),
      ...(gitRepo ? { gitRepo } : {}),
    },
  };
  return { suite, body };
}

function validateRunPayload({ suite, body }) {
  if (suite && !readSuitePick().length) { applyNewTab('main'); return 'Marque ao menos um prompt para a suíte.'; }
  if (!suite && !body.prompt.trim()) { applyNewTab('main'); return 'Escreva um prompt.'; }
  if (!body.instances.length) { applyNewTab('main'); return 'Adicione ao menos uma instância.'; }
  if (body.instances.find((i) => i.mode === 'skills' && !i.skills.length && !(i.plugins?.length))) { applyNewTab('main'); return 'Selecione ao menos uma skill ou plugin nas instâncias com skills.'; }
  if (body.settings?.gitRepo && !body.settings.gitRepo.repoId && !body.settings.gitRepo.repoPath) {
    applyNewTab('main');
    return 'Selecione ou escolha uma pasta de repositório Git válida.';
  }
  return null;
}

async function submitRun() {
  $('#formError').textContent = '';
  const { suite, body } = collectRunPayload();
  const errMsg = validateRunPayload({ suite, body });
  if (errMsg) return ($('#formError').textContent = errMsg);

  if (lastEstimate?.over && !confirm('A estimativa passa do limite da janela de 5 horas do Claude. As instâncias podem parar no meio. Rodar mesmo assim?')) return;
  store.set('mm.lastForm', { instances: body.instances.map((i) => ({ provider: i.provider, model: i.model, effort: i.effort, mode: i.mode, skills: i.skills, options: i.options, plugins: i.plugins })), settings: body.settings });
  const label = $('#runBtn').textContent;
  $('#runBtn').disabled = true; $('#runBtn').textContent = 'Iniciando…';
  try {
    if (suite) {
      const s = await api('/api/suites', { method: 'POST', body: { ...body, promptIds: readSuitePick(), name: $('#suiteName').value } });
      if ($('#newTagsInput')) $('#newTagsInput').value = '';
      pendingExperiment = null;
      await loadHistory();
      location.hash = `#/suite/${s.id}`;
    } else {
      const run = await api('/api/runs', { method: 'POST', body });
      if ($('#newTagsInput')) $('#newTagsInput').value = '';
      pendingExperiment = null;
      await loadHistory();
      location.hash = `#/run/${run.id}`;
    }
  } catch (e) { $('#formError').textContent = e.message; }
  finally { $('#runBtn').disabled = false; $('#runBtn').textContent = label; }
}

let newTab = 'main';
function applyNewTab(tab = newTab) {
  newTab = tab;
  $$('#newViewSeg button[data-new-tab]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.newTab === newTab)));
  $$('#newView [data-new-panel]').forEach((p) => p.classList.toggle('hidden', p.dataset.newPanel !== newTab));
  $('#newViewSeg')?._mm?.sync?.(false);
}

function showView(name) {
  if (name !== 'run') window.CrucibleGlyph?.disposeAll($('#cards'));
  $('#newView').classList.toggle('hidden', name !== 'new');
  $('#runView').classList.toggle('hidden', name !== 'run');
  $('#historyView').classList.toggle('hidden', name !== 'history');
  $('#settingsView').classList.toggle('hidden', name !== 'settings');
  $('#suiteView').classList.toggle('hidden', name !== 'suite');
  $('#promptsView')?.classList.toggle('hidden', name !== 'prompts');
  if (name !== 'suite') currentSuite = null;
  $('#navNew').classList.toggle('active', name === 'new');
  $('#navPrompts')?.classList.toggle('active', name === 'prompts');
  $('#navHistory').classList.toggle('active', name === 'history');
  $('#navSettings').classList.toggle('active', name === 'settings');
  if (name === 'new') requestAnimationFrame(() => $('#newViewSeg')?._mm?.sync?.(true));
  $('#main').scrollTop = 0;
}

function showNew(prefill) {
  showView('new');
  applyNewTab('main');
  currentRun = null; markHistory();
  if (prefill) pendingExperiment = prefill.experiment || null;
  const savedLast = store.get('mm.lastForm', null);
  const defPreset = (!prefill && !savedLast) ? presetsData.find((p) => p.isDefault) : null;
  if (defPreset && !$('#instances').children.length) {
    applyPresetToForm(defPreset, { silent: true });
    return;
  }
  const last = prefill || savedLast;
  if (prefill?.prompt != null) { $('#suiteToggle').checked = false; syncSuiteMode(); $('#prompt').value = prefill.prompt; $('#promptLib').value = prefill.promptId || ''; updatePromptLibInfo(); }
  if (prefill?.suitePromptIds) {
    $('#suiteToggle').checked = true; $('#suiteName').value = prefill.suiteName || '';
    store.set('mm.suitePick', prefill.suitePromptIds); renderSuitePick(); syncSuiteMode();
  }
  if (prefill) setFollowUps(prefill.followUps || []);
  if (prefill?.rules) $('#rules').value = prefill.rules;
  if ($('#newTagsInput')) $('#newTagsInput').value = Array.isArray(prefill?.tags) ? prefill.tags.join(', ') : '';
  if ($('#presetSelect')) $('#presetSelect').value = prefill?.presetId || '';
  if (last?.settings) {
    $('#permissions').value = last.settings.permissions || 'full';
    $('#timeoutMin').value = last.settings.timeoutMin || 20;
    $('#schedule').value = last.settings.schedule || 'parallel';
    $('#measureQuota').checked = last.settings.measureQuota !== false;
    $('#repeats').value = last.settings.repeats || 1;
    $('#maxParallel').value = last.settings.maxParallel ?? 4;
  }
  syncParallelField();
  scheduleEstimate();
  if (prefill || !$('#instances').children.length) {
    $('#instances').innerHTML = '';
    const baseInsts = prefill?.instances?.length
      ? prefill.instances
      : last?.instances?.length
        ? last.instances.map((i) => ({ provider: i.provider, model: i.model, effort: i.effort, mode: i.mode === 'full' ? 'full' : 'pure', skills: [], plugins: [] }))
        : [{ provider: 'claude', model: 'claude-opus-5-5', effort: 'medium', mode: 'pure', skills: [], plugins: [] }];
    baseInsts.forEach(addInstanceRow);
  }
}

// A execução paralela tem limite de simultâneas; na sequencial o campo some (é sempre uma por vez).
function syncParallelField() {
  const seq = $('#schedule').value === 'sequential';
  $('#maxParallel').classList.toggle('hidden', seq);
  $('#maxParallelLabel').classList.toggle('hidden', seq);
}

// ---------------- LISTA LATERAL ----------------
// 20 spinning verbs exibidos aleatoriamente a cada benchmark rodando na sidebar (sem repetir até esgotar o baralho).
const SPINNING_VERBS = [
  'Forjando…', 'Fundindo…', 'Templando…', 'Destilando…', 'Calibrando…',
  'Lapidando…', 'Aquecendo…', 'Refinando…', 'Afiando…', 'Moldando…',
  'Sinterizando…', 'Catalisando…', 'Cristalizando…', 'Alquimizando…', 'Peneirando…',
  'Aferindo…', 'Ponderando…', 'Sintetizando…', 'Decantando…', 'Incubando…',
];
const _spinVerbState = (() => {
  try {
    return {
      map: JSON.parse(sessionStorage.getItem('mm.spinVerbs') || '{}'),
      deck: JSON.parse(sessionStorage.getItem('mm.spinDeck') || '[]'),
      last: sessionStorage.getItem('mm.spinLast') || '',
    };
  } catch {
    return { map: {}, deck: [], last: '' };
  }
})();
function spinVerbFor(id) {
  if (_spinVerbState.map[id]) return _spinVerbState.map[id];
  if (!_spinVerbState.deck.length) {
    const next = [...SPINNING_VERBS];
    for (let i = next.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [next[i], next[j]] = [next[j], next[i]];
    }
    if (next.length > 1 && next[next.length - 1] === _spinVerbState.last) {
      [next[0], next[next.length - 1]] = [next[next.length - 1], next[0]];
    }
    _spinVerbState.deck = next;
  }
  const verb = _spinVerbState.deck.pop();
  _spinVerbState.last = verb;
  _spinVerbState.map[id] = verb;
  const keys = Object.keys(_spinVerbState.map);
  if (keys.length > 200) {
    for (const k of keys.slice(0, keys.length - 200)) delete _spinVerbState.map[k];
  }
  try {
    sessionStorage.setItem('mm.spinVerbs', JSON.stringify(_spinVerbState.map));
    sessionStorage.setItem('mm.spinDeck', JSON.stringify(_spinVerbState.deck));
    sessionStorage.setItem('mm.spinLast', _spinVerbState.last);
  } catch { /* ignore storage errors */ }
  return verb;
}

// LoadingState (pixel-grid 3x3 + shimmering label + live elapsed timer)
const LS_CHEVRON = Array.from({ length: 9 }, (_, i) => {
  const r = Math.floor(i / 3), c = i % 3;
  return (c + Math.abs(r - 1)) * 90;
});
const LS_ORBIT_ORDER = [0, 1, 2, 5, 8, 7, 6, 3];
const LS_ORBIT = Array.from({ length: 9 }, (_, i) => {
  const k = LS_ORBIT_ORDER.indexOf(i);
  return k === -1 ? null : k * 110;
});
const LS_PATTERNS = {
  Drive: { delays: LS_CHEVRON, dur: 650, round: false },
  Dots: { delays: LS_CHEVRON, dur: 650, round: true },
  Orbit: { delays: LS_ORBIT, dur: 950, round: false },
};
let _lsTimerId = null;
const fmtLoadingElapsed = (startedAt) => fmtElapsed(Date.now() - startedAt);
function loadingStateHtml(label, startedAt, variant = 'Drive') {
  const p = LS_PATTERNS[variant] || LS_PATTERNS.Drive;
  const t0 = Number.isFinite(startedAt) ? startedAt : Date.now();
  const cells = p.delays.map((d) => {
    const style = d === null
      ? 'opacity:0.07;animation:none'
      : `opacity:0.15;animation:pixel-on ${p.dur}ms ease-in-out ${d}ms infinite`;
    return `<span class="ls-cell${p.round ? ' is-round' : ''}" style="${style}"></span>`;
  }).join('');
  return `<span class="ls-state" role="status"><span class="ls-grid" aria-hidden="true">${cells}</span><span class="ls-label">${esc(label)}</span><span class="ls-timer" data-started="${t0}">${fmtLoadingElapsed(t0)}</span></span>`;
}
function syncLoadingTimers() {
  const nodes = $$('#history .ls-timer[data-started]');
  if (!nodes.length) {
    if (_lsTimerId !== null) { clearInterval(_lsTimerId); _lsTimerId = null; }
    return;
  }
  if (_lsTimerId === null) {
    _lsTimerId = setInterval(() => {
      const live = $$('#history .ls-timer[data-started]');
      if (!live.length) { clearInterval(_lsTimerId); _lsTimerId = null; return; }
      for (const el of live) {
        const t0 = Number(el.dataset.started);
        if (Number.isFinite(t0)) el.textContent = fmtLoadingElapsed(t0);
      }
    }, 100);
  }
}

// Benchmarks avulsos e suítes, do mais recente para o mais antigo. Os benchmarks de uma suíte ficam dentro da página da suíte.
// Pastas (data/folders.json, no servidor) vêm primeiro e mantêm a mesma ordem por dentro; depois os itens soltos.
// Recolhida/expandida fica no store, por pasta. Mover: arrastar e soltar, ou o botão "Mover" do item (também no clique direito / Shift+F10).
const ICON_FOLDER = '<svg class="ico h-fico" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 4.5a1 1 0 0 1 1-1h2.8l1.4 1.5h4.8a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1z"/></svg>';
const ICON_FOLDER_OPEN = '<svg class="ico h-fico" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 12V4.5a1 1 0 0 1 1-1h2.8l1.4 1.5h4.3a1 1 0 0 1 1 1V7"/><path d="M2.5 12.5l1.6-4.4a1 1 0 0 1 .9-.6h8.4a.6.6 0 0 1 .6.8l-1.5 4.2z"/></svg>';
const ICON_MORE = '<svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8h.01M8 8h.01M12.5 8h.01"/></svg>';
const FOLDERS_COLLAPSED_KEY = 'mm.folders.collapsed';
const DND_TYPE = 'application/x-crucible-item';
// editing/dragging/menu adiam o redesenho (um evento ao vivo não pode apagar o campo de nome, o item arrastado nem o botão do menu aberto).
const side = { data: null, seq: 0, editing: false, dragging: null, menu: false, pending: false };
const sideMenuClosed = () => { side.menu = false; if (side.pending) queueMicrotask(drawSidebar); };
const sideKey = (type, id) => `${type}:${id}`;
const folderOfKey = (key) => side.data?.folders.find((f) => f.items.some((it) => sideKey(it.type, it.id) === key)) || null;
const isCollapsed = (id) => !!store.get(FOLDERS_COLLAPSED_KEY, {})[id];
function setCollapsed(id, on) {
  const c = store.get(FOLDERS_COLLAPSED_KEY, {});
  if (on) c[id] = true; else delete c[id];
  store.set(FOLDERS_COLLAPSED_KEY, c);
}

async function loadHistory() {
  const seq = ++side.seq;
  const [runs, suites, folders, tagsRes] = await Promise.all([
    api('/api/runs'),
    api('/api/suites').catch(() => []),
    api('/api/folders').then((r) => r.folders).catch(() => []),
    api('/api/tags').catch(() => ({ tags: [] })),
  ]);
  if (seq !== side.seq) return; // chegou uma resposta mais nova
  tagsData = Array.isArray(tagsRes?.tags) ? tagsRes.tags : [];
  side.data = { runs, suites, folders };
  syncSideFilterOptions();
  drawSidebar();
}
function drawSidebar() {
  if (!side.data) return;
  if (side.editing || side.dragging || side.menu) { side.pending = true; return; }
  side.pending = false;
  const { runs, suites, folders } = side.data;
  const canMove = folders.length > 0;
  const filtering = hasActiveSideFilter();
  const matches = (entry) => {
    if (!filtering) return true;
    if (sideFilter.tag && !entry.tags.includes(sideFilter.tag)) return false;
    if (sideFilter.status && entry.statusSummary !== sideFilter.status) return false;
    if (sideFilter.winner && entry.winnerModel !== sideFilter.winner) return false;
    if (sideFilter.onlyErrors && !entry.hasErrors) return false;
    if (sideFilter.q && !entry.searchText.includes(sideFilter.q)) return false;
    return true;
  };
  const itemHtml = (key, name, link) => `<div class="h-item" data-key="${esc(key)}">${link}${canMove
    ? `<button type="button" class="btn btn-text btn-icon h-more" data-move="${esc(key)}" aria-label="Mover ${esc(name)}" aria-haspopup="listbox" aria-expanded="false">${ICON_MORE}</button>` : ''}</div>`;
  const allItems = [
    ...runs.filter((r) => !r.suiteId || !suites.some((s) => s.id === r.suiteId)).map((r) => {
      const running = r.instances.some((i) => i.status === 'running' || i.status === 'queued');
      const key = sideKey('run', r.id), name = runName(r, 5);
      const blind = !!store.get(`mm.blindOn.${r.id}`, false);
      const tags = r.tags || [];
      const hasErrors = r.hasErrors ?? r.instances.some((i) => i.status === 'error' || i.status === 'timeout');
      const statusSummary = r.statusSummary || (running ? 'running' : r.held ? 'held' : r.instances.some((i) => i.status === 'interrupted') ? 'interrupted' : hasErrors ? 'error' : 'done');
      const winnerModel = blind ? '' : (r.winner?.model || '');
      const modelsHay = blind ? [] : (r.models || []).flatMap((m) => [m.provider, m.model, m.modelLabel]);
      const searchText = [r.id, name, r.prompt || '', ...tags, ...modelsHay].join(' ').toLowerCase();
      const regBadge = !blind && r.regressionsCount > 0 ? ' <span class="text-danger" title="Regressão detectada">· regressão</span>' : '';
      return {
        key, at: r.createdAt, running, tags, statusSummary, hasErrors, winnerModel, searchText,
        html: itemHtml(key, name, `<a href="#/run/${r.id}" data-id="${r.id}" draggable="true" title="${esc((r.prompt || '').slice(0, 200))}"><div class="h-prompt">${esc(name)}</div>
          <div class="h-meta">${running ? loadingStateHtml(spinVerbFor(r.id), Date.parse(r.createdAt), 'Drive') : `${fmtDateTime(r.createdAt)} · ${r.instances.length} instâncias${regBadge}`}</div>${tags.length ? `<div class="h-meta-sub">${esc(tags.map((t) => `#${t}`).join(' '))}</div>` : ''}</a>`),
      };
    }),
    ...suites.map((s) => {
      const key = sideKey('suite', s.id);
      const tags = s.tags || [];
      const hasErrors = !!s.hasErrors;
      const statusSummary = s.statusSummary || (s.running ? 'running' : s.cancelled ? 'cancelled' : 'done');
      const searchText = [s.id, s.name || '', ...tags].join(' ').toLowerCase();
      return {
        key, at: s.createdAt, running: !!s.running, tags, statusSummary, hasErrors, winnerModel: '', searchText,
        html: itemHtml(key, s.name, `<a href="#/suite/${s.id}" data-suite="${s.id}" draggable="true"><div class="h-prompt">${esc(s.name)}</div>
          <div class="h-meta">${s.running ? `${loadingStateHtml(spinVerbFor('suite:' + s.id), Date.parse(s.createdAt), 'Drive')} · ` : ''}Suíte · ${s.finished} de ${s.count} prompts</div>${tags.length ? `<div class="h-meta-sub">${esc(tags.map((t) => `#${t}`).join(' '))}</div>` : ''}</a>`),
      };
    }),
  ].sort((a, b) => b.at.localeCompare(a.at));
  const items = allItems.filter(matches);
  $('#sfClearBtn')?.classList.toggle('hidden', !filtering);
  const statusEl = $('#sideFilterStatus');
  if (statusEl) {
    statusEl.classList.toggle('hidden', !filtering);
    if (filtering) {
      statusEl.textContent = items.length ? `Mostrando ${items.length} de ${allItems.length}` : 'Nenhum item encontrado';
    }
  }
  const placed = new Set();
  const folderHtml = folders.map((f) => {
    const keys = new Set(f.items.map((it) => sideKey(it.type, it.id)));
    const mine = items.filter((x) => keys.has(x.key) && !placed.has(x.key));
    mine.forEach((x) => placed.add(x.key));
    if (filtering && !mine.length) return '';
    const closed = filtering ? false : isCollapsed(f.id);
    const running = mine.filter((x) => x.running).length;
    const count = `${mine.length} ${mine.length === 1 ? 'item' : 'itens'}`;
    return `<div class="h-folder${closed ? ' is-collapsed' : ''}" data-folder="${f.id}">
      <div class="h-frow">
        <button type="button" class="h-ftoggle" aria-expanded="${!closed}" aria-controls="hf-${f.id}">${closed ? ICON_FOLDER : ICON_FOLDER_OPEN}<span class="h-fname">${esc(f.name)}</span>
          <span class="h-fmeta">${running ? `<span class="st run h-frun" title="${running} rodando">Rodando</span>` : ''}<span class="num h-fcount" title="${count}" aria-hidden="true">${mine.length}</span><span class="sr-only">, ${count}${running ? `, ${running} rodando` : ''}</span></span></button>
        <button type="button" class="btn btn-text btn-icon h-more" data-folder-menu="${f.id}" aria-label="Ações da pasta ${esc(f.name)}" aria-haspopup="menu" aria-expanded="false">${ICON_MORE}</button>
      </div>
      <div class="h-fitems" id="hf-${f.id}" role="group" aria-label="${esc(f.name)}"${closed ? ' hidden' : ''}>${mine.map((x) => x.html).join('') || '<span class="h-empty">Arraste um benchmark para cá.</span>'}</div>
    </div>`;
  }).join('');
  const loose = items.filter((x) => !placed.has(x.key));
  const rootDrop = canMove && !filtering ? '<div class="h-rootdrop" aria-hidden="true">Solte aqui para tirar da pasta</div>' : '';
  const historyEl = $('#history');
  historyEl.innerHTML = (folderHtml + rootDrop + loose.map((x) => x.html).join('')) || `<span class="hint" style="padding: 0 var(--s2)">${filtering ? 'Nenhum resultado para o filtro atual.' : 'Nenhum benchmark ainda.'}</span>`;
  syncLoadingTimers();
  markHistory();
}
function markHistory() {
  $$('#history a').forEach((a) => {
    const on = a.dataset.id ? a.dataset.id === currentRun?.id : a.dataset.suite === (currentSuite?.id || currentRun?.suiteId);
    a.classList.toggle('active', !!on); a.toggleAttribute('aria-current', !!on);
  });
  // A pasta recolhida mostra que o item aberto está dentro dela.
  $$('#history .h-folder').forEach((f) => f.classList.toggle('has-active', !!f.querySelector('a.active')));
}
function toggleFolder(folderEl) {
  const closed = !folderEl.classList.contains('is-collapsed');
  setCollapsed(folderEl.dataset.folder, closed);
  folderEl.classList.toggle('is-collapsed', closed);
  const btn = $('.h-ftoggle', folderEl);
  btn.setAttribute('aria-expanded', String(!closed));
  $('.h-fico', btn).outerHTML = closed ? ICON_FOLDER : ICON_FOLDER_OPEN;
  $('.h-fitems', folderEl).hidden = closed;
}
async function moveSideItem(key, folderId) {
  folderId = folderId || null;
  if ((folderOfKey(key)?.id || null) === folderId) { if (side.pending) drawSidebar(); return; }
  const i = key.indexOf(':');
  const target = side.data?.folders.find((f) => f.id === folderId);
  try {
    await api('/api/folders/move', { method: 'POST', body: { type: key.slice(0, i), id: key.slice(i + 1), folderId } });
    toast(target ? `Movido para ${target.name}.` : 'Movido para fora das pastas.');
  } catch (e) { toast(e.message, 'error'); }
  await loadHistory();
}
// Campo de nome no lugar da linha da pasta (renomear) ou no topo da lista (criar). Enter salva, Esc cancela, sair do campo salva.
function editFolderName(folderId = null) {
  if (side.editing) { $('#history .h-fedit input')?.focus(); return; }
  const folder = folderId ? side.data?.folders.find((f) => f.id === folderId) : null;
  if (folderId && !folder) return;
  side.editing = true;
  const row = document.createElement('div');
  row.className = 'h-fedit';
  row.innerHTML = `${ICON_FOLDER}<div class="h-fedit-field"><input type="text" class="input" maxlength="60" autocomplete="off" placeholder="Nome da pasta"
    aria-label="${folder ? `Novo nome da pasta ${esc(folder.name)}` : 'Nome da nova pasta'}" aria-describedby="hfeditErr"><span class="error" id="hfeditErr" hidden></span></div>`;
  const input = $('input', row), err = $('.error', row);
  input.value = folder?.name || '';
  const frow = folder && $(`#history .h-folder[data-folder="${CSS.escape(folder.id)}"] .h-frow`);
  if (frow) { frow.hidden = true; frow.after(row); } else $('#history').prepend(row);
  input.focus(); input.select();
  let busy = false, closed = false;
  const close = async (focusId) => {
    closed = true; side.editing = false; row.remove(); if (frow) frow.hidden = false;
    await loadHistory();
    const t = focusId && $(`#history .h-folder[data-folder="${CSS.escape(focusId)}"] .h-ftoggle`);
    if (t) t.focus(); else if (!folder) $('#newFolderBtn')?.focus();
  };
  const save = async (fromBlur) => {
    if (busy || closed) return;
    const name = input.value.replace(/\s+/g, ' ').trim();
    if (!name || name === folder?.name) return close(folder?.id);
    busy = true; input.readOnly = true;
    try {
      const r = await api(folder ? `/api/folders/${folder.id}/rename` : '/api/folders', { method: 'POST', body: { name } });
      busy = false;
      return close(r.id);
    } catch (e) {
      busy = false; input.readOnly = false;
      if (fromBlur) { toast(e.message, 'error'); return close(folder?.id); }
      input.setAttribute('aria-invalid', 'true'); err.textContent = e.message; err.hidden = false; input.focus();
    }
  };
  input.addEventListener('input', () => { input.removeAttribute('aria-invalid'); err.hidden = true; });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); save(false); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (!busy) close(folder?.id); }
  });
  input.addEventListener('blur', () => setTimeout(() => { if (!closed && document.activeElement !== input) save(true); }, 0));
}
async function deleteFolder(folderId) {
  const folder = side.data?.folders.find((f) => f.id === folderId);
  if (!folder) return;
  try {
    await api(`/api/folders/${folder.id}`, { method: 'DELETE' });
    setCollapsed(folder.id, false);
    toast(`Pasta ${folder.name} excluída. Os itens voltaram para a lista.`);
  } catch (e) { toast(e.message, 'error'); }
  await loadHistory();
  $('#newFolderBtn')?.focus();
}
function openMoveMenu(btn) {
  const key = btn.dataset.move, cur = folderOfKey(key)?.id || '';
  side.menu = !!MMUI.popupList(btn, {
    label: 'Mover para', title: 'Mover para', onClose: sideMenuClosed,
    options: [{ value: '', label: 'Sem pasta', selected: !cur }, ...side.data.folders.map((f) => ({ value: f.id, label: f.name, selected: f.id === cur }))],
    onChoose: (v) => moveSideItem(key, v),
  });
}
function openFolderMenu(btn) {
  const id = btn.dataset.folderMenu;
  side.menu = !!MMUI.popupList(btn, {
    role: 'menu', label: btn.getAttribute('aria-label'), onClose: sideMenuClosed,
    options: [{ value: 'rename', label: 'Renomear' }, { value: 'delete', label: 'Excluir pasta', danger: true }],
    onChoose: (v) => (v === 'rename' ? editFolderName(id) : deleteFolder(id)),
  });
}
(() => {
  const hist = $('#history');
  $('#newFolderBtn').addEventListener('click', () => editFolderName());
  hist.addEventListener('click', (e) => {
    const t = e.target.closest('.h-ftoggle');
    if (t) { toggleFolder(t.closest('.h-folder')); return; }
    const fm = e.target.closest('[data-folder-menu]');
    if (fm) { openFolderMenu(fm); return; }
    const mv = e.target.closest('[data-move]');
    if (mv) { e.preventDefault(); openMoveMenu(mv); }
  });
  // Clique direito (ou Shift+F10 / tecla de menu no item focado) abre o mesmo menu do botão.
  hist.addEventListener('contextmenu', (e) => {
    const mv = e.target.closest('.h-item')?.querySelector('[data-move]');
    const fm = e.target.closest('.h-frow')?.querySelector('[data-folder-menu]');
    if (mv) { e.preventDefault(); openMoveMenu(mv); } else if (fm) { e.preventDefault(); openFolderMenu(fm); }
  });
  // Arrastar e soltar: numa pasta (linha ou itens) ou fora delas (raiz).
  const clearDrop = () => $$('.is-drop', hist).forEach((x) => x.classList.remove('is-drop'));
  const endDrag = () => {
    clearDrop();
    $$('.is-dragging', hist).forEach((x) => x.classList.remove('is-dragging'));
    hist.classList.remove('is-dragging', 'from-folder');
    side.dragging = null;
  };
  const dropTarget = (e) => {
    const f = e.target.closest?.('.h-folder');
    return f ? { el: f, folderId: f.dataset.folder } : { el: $('.h-rootdrop', hist), folderId: null };
  };
  hist.addEventListener('dragstart', (e) => {
    const item = e.target.closest?.('.h-item');
    if (!item || !side.data?.folders.length) return;
    side.dragging = item.dataset.key;
    e.dataTransfer.setData(DND_TYPE, item.dataset.key);
    e.dataTransfer.effectAllowed = 'move';
    item.classList.add('is-dragging');
    hist.classList.add('is-dragging');
    hist.classList.toggle('from-folder', !!item.closest('.h-folder'));
  });
  hist.addEventListener('dragover', (e) => {
    if (!side.dragging) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const { el } = dropTarget(e);
    if (el && !el.classList.contains('is-drop')) { clearDrop(); el.classList.add('is-drop'); }
  });
  hist.addEventListener('dragleave', (e) => { if (!hist.contains(e.relatedTarget)) clearDrop(); });
  hist.addEventListener('drop', (e) => {
    const key = side.dragging;
    if (!key) return;
    e.preventDefault();
    const { folderId } = dropTarget(e);
    endDrag();
    moveSideItem(key, folderId);
  });
  hist.addEventListener('dragend', () => { const pending = side.pending; endDrag(); if (pending) drawSidebar(); });
})();

// ---------------- EXECUÇÃO ----------------
// Título de página: no máximo 6 palavras (DNA 1.9)
const shortTitle = (t, n = 6) => { const w = t.trim().split(/\s+/); return w.slice(0, n).join(' ') + (w.length > n ? '…' : ''); };
// Nome curto do benchmark: título do prompt da biblioteca (sem a categoria) ou as primeiras palavras do prompt livre.
function runName(r, words = 6) {
  if (r.name) return r.name; // nome escolhido pelo usuário
  const lib = r.promptRef?.title || r.title ||
    config?.prompts?.find((p) => p.prompt.trim().slice(0, 150) === (r.prompt || '').trim().slice(0, 150))?.title;
  return lib ? lib.replace(/^[^·]+·\s*/, '') : shortTitle(r.prompt || '', words);
}
// Às cegas é opcional e começa desligado (chave nova: ignora o padrão antigo, que ligava sozinho).
const isBlind = () => currentRun && store.get(`mm.blindOn.${currentRun.id}`, false);
function blindMask() {
  if (!isBlind()) return { active: false, cost: false, time: false, tokens: false, activity: false, inspect: false, experiment: false };
  const p = getPrefs();
  return {
    active: true,
    cost: true,
    time: !!p.blindHideTime,
    tokens: !!p.blindHideTokens,
    activity: !!p.blindHideActivity,
    inspect: !!p.blindHideInspect,
    experiment: true,
  };
}
const RUN_SORT_OPTS = [
  ['', 'Original'],
  ['tempo', 'Tempo'],
  ['custo', 'Custo'],
  ['nota', 'Nota'],
  ['entrada', 'Entrada'],
  ['saida', 'Saída'],
  ['testes', 'Testes'],
];
function isSortAllowed(key, m = blindMask()) {
  if (!key || !m.active) return true;
  if (key === 'custo' || key === 'porTeste' || key === 'porItem') return !m.cost;
  if (key === 'tempo') return !m.time;
  if (key === 'entrada' || key === 'saida') return !m.tokens;
  if (key === 'turnos' || key === 'ferramentas' || key === 'arquivos') return !m.activity;
  return true;
}
function syncRunSort() {
  const m = blindMask();
  if (sortState && !isSortAllowed(sortState.key, m)) sortState = null;
  const sel = $('#runSort');
  if (!sel) return;
  const allowed = RUN_SORT_OPTS.filter(([v]) => isSortAllowed(v, m));
  const curKeys = [...sel.options].map((o) => o.value).join(',');
  const nextKeys = allowed.map(([v]) => v).join(',');
  if (curKeys !== nextKeys) {
    sel.innerHTML = allowed.map(([v, label]) => `<option value="${v}">${label}</option>`).join('');
  }
  const want = sortState && allowed.some(([v]) => v === sortState.key) ? sortState.key : '';
  if (sel.value !== want) sel.value = want;
}
const repTag = (i) => (i.repTotal > 1 ? ` #${i.rep}` : '');
const instTitle = (i) => (isBlind() ? i.blindLabel : (i.variantLabel ? `${i.variantLabel}${repTag(i)}` : `${i.modelLabel}${i.effort ? ' · ' + i.effort : ''}${repTag(i)}`));
const instSub = (i) => (isBlind()
  ? MODE_LABEL[i.mode]
  : (i.variantLabel ? `${i.modelLabel}${i.effort ? ' · ' + i.effort : ''} · ${i.providerLabel} · ${MODE_LABEL[i.mode]}` : `${i.providerLabel} · ${MODE_LABEL[i.mode]}`));
// Ícone do harness à esquerda do título. Nunca na avaliação às cegas: revelaria a ferramenta.
const instIcon = (i) => (isBlind() ? '' : MMUI.harnessIcon(i.provider));
const instTitleHtml = (i) => `${instIcon(i)}${esc(instTitle(i))}`;
function instTagsHtml(i) {
  if (isBlind()) return '';
  const tags = [];
  if (i.promptOverride) tags.push('<span class="icard-tag">prompt custom</span>');
  if (i.rulesOverride != null) tags.push('<span class="icard-tag">regras custom</span>');
  if (i.mcpConfig?.mode === 'custom') tags.push(`<span class="icard-tag"><span class="tk">mcp</span>${esc(Object.keys(i.mcpConfig.servers || {}).join(', ') || 'custom')}</span>`);
  else if (i.mcpConfig?.mode === 'none') tags.push('<span class="icard-tag">sem mcp</span>');
  for (const s of i.skills || []) {
    const name = s.split('::')[1] || s;
    tags.push(`<span class="icard-tag" title="${esc(s)}"><span class="tk">skill</span>${esc(name)}</span>`);
  }
  for (const pid of i.plugins || []) {
    const name = String(pid).split('@')[0];
    tags.push(`<span class="icard-tag" title="${esc(pid)}"><span class="tk">plugin</span>${esc(name)}</span>`);
  }
  for (const [k, v] of Object.entries(i.options || {})) {
    if (!v) continue;
    const label = k === 'fast' ? 'Fast' : k === 'sandbox' ? 'Sandbox' : k === 'thinking' ? 'Thinking' : k === 'plan' ? 'Plan' : k === 'agent' ? `Agent: ${v}` : v === true ? k : `${k}: ${v}`;
    tags.push(`<span class="icard-tag">${esc(label)}</span>`);
  }
  return tags.length ? `<div class="icard-tags">${tags.join('')}</div>` : '';
}
function leaksHtml(i) {
  const leaks = i.leaks || [];
  if (!leaks.length) return '';
  if (isBlind()) return `<div class="text-warning">Fora do modo · ${leaks.length} ${leaks.length === 1 ? 'item' : 'itens'}</div>`;
  let mcps = 0, plugs = 0, sks = 0, other = 0;
  for (const l of leaks) {
    if (/^MCP\s/i.test(l)) mcps++;
    else if (/^plugin\s/i.test(l)) plugs++;
    else if (/^skill\s/i.test(l)) sks++;
    else other++;
  }
  const parts = [
    mcps ? `${mcps} MCP` : '',
    plugs ? `${plugs} ${plugs === 1 ? 'plugin' : 'plugins'}` : '',
    sks ? `${sks} ${sks === 1 ? 'skill' : 'skills'}` : '',
    other ? `${other} outros` : '',
  ].filter(Boolean);
  const head = `Fora do modo · ${leaks.length} ${leaks.length === 1 ? 'item' : 'itens'}${parts.length ? ` (${parts.join(', ')})` : ''}`;
  return `<details class="leak-box"><summary><span>${esc(head)}</span><svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4 4-4"/></svg></summary><div class="leak-list">${leaks.map((l) => `<span class="leak-chip">${esc(l)}</span>`).join('')}</div></details>`;
}
let runViewMode = 'cards';
let arenaState = null;
let arenaRevealed = false;
let arenaContentMode = 'preview';
let arenaDeviceWidth = '100%';
let arenaCurrentPair = null;
let repeatsK = 1;
function applyRunViewMode() {
  const hasArena = (currentRun?.instances?.length || 0) >= 2;
  $('#runArenaTabBtn')?.classList.toggle('hidden', !hasArena);
  if (runViewMode === 'arena' && !hasArena) runViewMode = 'cards';
  if ($('#runView')) $('#runView').dataset.view = runViewMode;
  $$('#runViewSeg button[data-run-view]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.runView === runViewMode)));
  $('#runViewSeg')?._mm?.sync?.(false);
  $('#cards').classList.toggle('hidden', runViewMode !== 'cards');
  $('#comparePanel').classList.toggle('hidden', runViewMode !== 'table');
  $('#repeatsPanel').classList.toggle('hidden', runViewMode !== 'table' || !currentRun?.instances?.some((i) => i.repTotal > 1));
  $('#compareTabView').classList.toggle('hidden', runViewMode !== 'compare');
  $('#arenaTabView')?.classList.toggle('hidden', runViewMode !== 'arena');
  if (runViewMode === 'cards') { scaleThumbs(); window.CrucibleGlyph?.mountAll($('#cards')); }
  else window.CrucibleGlyph?.disposeAll($('#cards'));
  if (runViewMode === 'compare') renderCompareSide();
  if (runViewMode === 'arena') loadArenaState();
  else {
    if ($('#arenaLeftStage')) $('#arenaLeftStage').innerHTML = '';
    if ($('#arenaRightStage')) $('#arenaRightStage').innerHTML = '';
  }
}
const EYE_OPEN = '<svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 8s2.5-4.5 6.5-4.5S14.5 8 14.5 8s-2.5 4.5-6.5 4.5S1.5 8 1.5 8z"/><circle cx="8" cy="8" r="2"/></svg>';
const EYE_OFF = '<svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 8s2.5-4.5 6.5-4.5S14.5 8 14.5 8s-2.5 4.5-6.5 4.5S1.5 8 1.5 8z"/><circle cx="8" cy="8" r="2"/><path d="M2.5 13.5L13.5 2.5"/></svg>';
function renderBlindBtn(animate = false) {
  const btn = $('#blindBtn');
  if (!btn) return;
  const blind = !!isBlind();
  const label = blind ? 'Mostrar nomes' : 'Avaliação às cegas';
  btn.setAttribute('aria-pressed', String(blind));
  btn.setAttribute('aria-label', label);
  btn.dataset.tip = label;
  btn.classList.toggle('is-active', blind);
  btn.innerHTML = `<span class="ico-swap${animate ? ' is-swapping' : ''}">${blind ? EYE_OFF : EYE_OPEN}</span>`;
  if (animate) requestAnimationFrame(() => btn.querySelector('.ico-swap')?.classList.remove('is-swapping'));
}
const orderedInstances = () => [...currentRun.instances].sort((a, b) => (isBlind() ? a.blindOrder - b.blindOrder : 0));
function visibleRunInstances() {
  const q = ($('#runSearch')?.value || '').trim().toLowerCase();
  const blind = isBlind();
  const base = orderedInstances().filter((i) => !q || (blind ? `${instTitle(i)} ${instSub(i)} ${MODE_LABEL[i.mode]}` : `${instTitle(i)} ${instSub(i)} ${i.model} ${i.providerLabel} ${MODE_LABEL[i.mode]}`).toLowerCase().includes(q));
  return sortedRows(base);
}
const fileUrl = (i, p) => `/runs/${encodeURIComponent(currentRun.id)}/${encodeURIComponent(i.id)}/${p.split('/').map(encodeURIComponent).join('/')}`;
// Origem separada para HTML gerado pelo modelo (CR-01): iframes e "Abrir aba" usam previewOrigin; leitura de texto continua na origem do app.
const previewUrl = (i, p) => ((typeof config !== 'undefined' && config && config.previewOrigin) || '') + fileUrl(i, p);
const getText = (i) => (p) => fetch(fileUrl(i, p)).then((r) => { if (!r.ok) throw new Error(r.statusText); return r.text(); });
const viewOf = (i) => {
  const v = MMOut.defaultView(i);
  if (currentRun?.workspacePurged) return v?.kind === 'report' ? v : null;
  return v;
};
const hasVerify = () => !!currentRun?.promptRef?.verify;

// Cota consumida por instância: só em execução sequencial (leitura no início da próxima menos a desta).
function quotaDeltas(run) {
  const out = {};
  if (run.settings?.schedule !== 'sequential') return out;
  const seq = run.instances.filter((i) => i.provider === 'claude' && i.quotaStart).sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  seq.forEach((inst, k) => {
    const next = seq[k + 1]?.quotaStart || (run.quota?.endSource === 'leitura final' ? run.quota.end : null);
    if (!next) return;
    const a = inst.quotaStart.windows?.five_hour, b = next.windows?.five_hour;
    if (!a || !b) return;
    out[inst.id] = { d: deltaPP(a.utilization, b.utilization), reset: a.resetsAt !== b.resetsAt };
  });
  return out;
}

// Versão de cada CLI usada no run. Se a mesma ferramenta rodou em versões diferentes
// (ex.: atualização no meio do run, reexecução de instância), avisa que a comparação pode não ser justa.
function cliVersionRows(run) {
  const by = {};
  run.instances.forEach((i) => { if (i.cliVersion) (by[i.provider] ||= new Set()).add(i.cliVersion); });
  return Object.entries(by).map(([prov, set]) => {
    const label = esc(config.providers[prov]?.label || prov);
    const vs = [...set].map(esc);
    return [`CLI ${label}`, vs.length > 1
      ? `<span class="text-warning">${vs.join(' e ')}: versões diferentes no mesmo benchmark</span>`
      : vs[0]];
  });
}

async function showRun(id) {
  showView('run');
  try { currentRun = await api(`/api/runs/${id}`); } catch { location.hash = '#/'; return; }
  markHistory();
  if ($('#runSearch')) $('#runSearch').value = '';
  sortState = null;
  if ($('#runSort')) $('#runSort').value = '';
  arenaState = null;
  arenaRevealed = false;
  arenaCurrentPair = null;
  repeatsK = 1;
  runViewMode = 'cards';
  applyRunViewMode();
  $('#runTitle').textContent = runName(currentRun);
  $('#runDate').textContent = fmtDate(currentRun.createdAt);
  renderTagBar($('#runTagsBar'), 'runs', currentRun.id, currentRun.tags || []);
  $('#runPromptText').textContent = currentRun.prompt;
  $('#runFollowUps').innerHTML = (currentRun.followUps || []).map((t, k) => `<div class="follow-turn"><h3>Turno ${k + 2}</h3><pre class="prompt-text prompt-open">${esc(t)}</pre></div>`).join('');
  const s = currentRun.settings || {};
  const pr = currentRun.promptRef;
  const suiteName = currentRun.suiteId ? (await api(`/api/suites/${encodeURIComponent(currentRun.suiteId)}`).catch(() => null))?.name : null;
  $('#runConfig').innerHTML = [
    ...(suiteName ? [['Suíte', `<a href="#/suite/${esc(currentRun.suiteId)}">${esc(suiteName)}</a>`]] : []),
    ['Prompt', pr ? `${esc(pr.title)}${pr.modified ? ' <span class="text-warning">(modificado)</span>' : ''}` : 'Prompt livre'],
    ...(currentRun.followUps?.length ? [['Conversa', `${currentRun.followUps.length + 1} turnos na mesma sessão`]] : []),
    ['Tipo', pr ? esc(config.types?.[pr.type || 'web']?.label || pr.type) : 'Detectado pelas saídas'],
    ['Verificação', pr?.verify ? 'Testes automáticos ao fim de cada instância' : 'Manual (nota e checklist)'],
    ...(pr?.fixtures?.length ? [['Arquivos de entrada', esc(pr.fixtures.length > 4 ? `${pr.fixtures.length} arquivos` : pr.fixtures.join(', '))]] : []),
    ['Instâncias', String(currentRun.instances.length)],
    ...(s.repeats > 1 ? [['Repetições', `${s.repeats} por configuração`]] : []),
    ['Execução', s.schedule === 'sequential' ? 'Sequencial, em ordem aleatória' : s.maxParallel > 0 ? `Paralela, até ${s.maxParallel} ao mesmo tempo, em ordem aleatória` : 'Paralela'],
    ['Permissões', s.permissions === 'edits' ? 'Só editar arquivos' : 'Total'],
    ['Tempo limite', `${s.timeoutMin} min`],
    ['Iniciado em', esc(fmtDateTime(currentRun.createdAt))],
    ...cliVersionRows(currentRun),
  ].map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
  renderBlindBtn();
  if (!currentRun.workspacePurged) {
    await Promise.all(currentRun.instances.filter((i) => !viewOf(i)).map(async (i) => {
      const txt = await api(`/api/runs/${id}/${i.id}/log`).catch(() => '');
      logTails[i.id] = txt.trim().split('\n').slice(-8);
    }));
  }
  renderCards(true);
  // Voltando de Configurações depois de conectar a Cloudflare: reabre o Compartilhar.
  if (reopenShare === id) { reopenShare = null; $('#shareBtn').click(); }
}

// ---------------- ESTATÍSTICA POR CONFIGURAÇÃO ----------------
// Média, desvio-padrão amostral, melhor e pior de uma lista de números (ignora vazios).
function stats(vals, better = 'high') {
  const v = vals.filter((x) => typeof x === 'number' && Number.isFinite(x));
  if (!v.length) return null;
  const n = v.length, mean = v.reduce((a, b) => a + b, 0) / n;
  const sd = n > 1 ? Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1)) : null;
  const hi = Math.max(...v), lo = Math.min(...v);
  return { n, mean, sd, best: better === 'high' ? hi : lo, worst: better === 'high' ? lo : hi };
}
const ckFrac = (i, total) => (i.checkScore != null && total ? i.checkScore / total : null);
const fmtStat = (s, f) => (s ? `${f(s.mean)}${s.sd != null ? ` <span class="c3">±${f(s.sd)}</span>` : ''}` : '—');
const fmtRange = (s, f) => (s && s.n > 1 ? `${f(s.best)} / ${f(s.worst)}` : '—');

function stripPlotSvg(vals, meanVal) {
  const clean = (vals || []).filter((v) => typeof v === 'number' && Number.isFinite(v));
  if (clean.length < 2) return '';
  let lo = Math.min(...clean);
  let hi = Math.max(...clean);
  if (hi - lo < 1e-9) { lo -= 1; hi += 1; }
  const xOf = (v) => 8 + ((v - lo) / (hi - lo)) * 104;
  const meanX = meanVal != null ? xOf(meanVal) : null;
  const dots = clean.map((v) => `<circle cx="${xOf(v).toFixed(1)}" cy="10" r="2.6" fill="var(--text)" fill-opacity="0.72"/>`).join('');
  const tick = meanX != null ? `<line x1="${meanX.toFixed(1)}" y1="3" x2="${meanX.toFixed(1)}" y2="17" stroke="var(--text)" stroke-width="1.5"/>` : '';
  return `<svg class="strip-plot" viewBox="0 0 120 20" aria-hidden="true"><line x1="8" y1="10" x2="112" y2="10" stroke="var(--border-strong)" stroke-width="1"/>${dots}${tick}</svg>`;
}

function renderRepeats() {
  const panel = $('#repeatsPanel');
  const kSeg = $('#repeatsKSeg');
  const flakyBox = $('#repeatsFlakiness');
  const groups = new Map();
  for (const i of currentRun.instances) { const k = i.group || i.id; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(i); }
  const multi = [...groups.values()].filter((g) => g.length > 1);
  if (!multi.length || runViewMode !== 'table') {
    kSeg?.classList.add('hidden');
    flakyBox?.classList.add('hidden');
    return panel.classList.add('hidden');
  }
  panel.classList.remove('hidden');
  if (isBlind()) {
    $('#repeatsNote').textContent = '';
    kSeg?.classList.add('hidden');
    if (flakyBox) { flakyBox.innerHTML = ''; flakyBox.classList.add('hidden'); }
    $('#repeatsTable').innerHTML = '<tbody><tr class="empty-row"><td>Oculto na avaliação às cegas, para não revelar quais cartões são o mesmo modelo.</td></tr></tbody>';
    return;
  }

  const cons = currentRun.consistency || window.MMStats?.analyzeRunConsistency(currentRun);
  const consGroups = cons?.groups || [];
  if (!consGroups.length || !window.MMStats) {
    kSeg?.classList.add('hidden');
    if (flakyBox) flakyBox.classList.add('hidden');
    return panel.classList.add('hidden');
  }

  const maxN = Math.max(2, cons.maxN || 2);
  const kOptions = [...new Set([1, 2, 3, 5, maxN].filter((k) => k >= 1 && k <= maxN))].sort((a, b) => a - b);
  if (!kOptions.includes(repeatsK)) repeatsK = kOptions[Math.min(1, kOptions.length - 1)] || 1;
  if (kSeg) {
    kSeg.innerHTML = kOptions.map((k) => `<button type="button" data-rep-k="${k}" aria-pressed="${k === repeatsK}">k = ${k}</button>`).join('');
    kSeg.classList.toggle('hidden', kOptions.length < 2);
    if (!kSeg._mm) MMUI.enhanceSegmented(kSeg);
    else kSeg._mm.sync(false);
    $$('button[data-rep-k]', kSeg).forEach((b) => {
      b.onclick = () => {
        repeatsK = Number(b.dataset.repK) || 1;
        renderRepeats();
      };
    });
  }

  const fmtRate = (v) => (v == null ? '—' : `${Math.round(v * 100)}%`);
  const fmtCi = (ci) => (ci ? `${Math.round(ci.low * 100)}–${Math.round(ci.high * 100)}%` : '—');
  const fmtVarStat = (st, f, { showCv = false, rawVals = null } = {}) => {
    if (!st || st.mean == null) return '—';
    const cvStr = showCv && st.cv != null ? ` <span class="c3">· CV ${dec((st.cv * 100).toFixed(0))}%</span>` : '';
    const sdStr = st.sd != null ? ` <span class="c3">±${f(st.sd)}</span>` : '';
    const plot = rawVals ? stripPlotSvg(rawVals, st.mean) : '';
    if (plot) {
      return `<div class="rep-metric-cell">${plot}<span>${f(st.mean)}${sdStr}${cvStr}</span></div>`;
    }
    return `${f(st.mean)}${sdStr}${cvStr}`;
  };

  $('#repeatsNote').textContent = `pass@k (chance de ao menos 1 acerto), pass^k (todas k) e dispersão (IC 95% Wilson)`;
  $('#repeatsTable').innerHTML = `<thead><tr><th>Modelo</th><th class="r">Aprovadas</th><th class="r">pass@1 (IC 95%)</th><th class="r">pass@${repeatsK}</th><th class="r">pass^${repeatsK}</th><th class="r">Tempo (média ± σ · CV)</th><th class="r">Custo (média ± σ)</th><th class="r">Nota (média ± σ)</th></tr></thead><tbody>` +
    consGroups.map((g) => {
      const pAtK = window.MMStats.passAtK(g.n, g.passCount, repeatsK);
      const pPowK = window.MMStats.passPowK(g.n, g.passCount, repeatsK);
      const label = g.variantLabel || `${g.modelLabel || g.model}${g.effort ? ' · ' + g.effort : ''}`;
      return `<tr>
        <td class="strong">${esc(label)} <span class="c3">${esc(MODE_LABEL[g.mode] || g.mode)}</span></td>
        <td class="r num">${g.passCount}/${g.n}</td>
        <td class="r num">${fmtRate(g.passAt?.['1'])} <span class="c3">(${fmtCi(g.ci95)})</span></td>
        <td class="r num">${fmtRate(pAtK)}</td>
        <td class="r num">${fmtRate(pPowK)}</td>
        <td class="r num">${fmtVarStat(g.duration, (x) => fmtDur(x), { showCv: true, rawVals: g.rawDurations })}</td>
        <td class="r num">${fmtVarStat(g.cost, fmtUsd, { rawVals: g.rawCosts })}</td>
        <td class="r num">${fmtVarStat(g.score, fmtScore)}</td>
      </tr>`;
    }).join('') + '</tbody>';

  if (flakyBox) {
    const groupsWithChecks = consGroups.filter((g) => Array.isArray(g.checks) && g.checks.length > 0);
    if (!groupsWithChecks.length) {
      flakyBox.innerHTML = '';
      flakyBox.classList.add('hidden');
    } else {
      const rowsHtml = groupsWithChecks.flatMap((g) => {
        const gTitle = g.variantLabel || `${g.modelLabel || g.model}${g.effort ? ' · ' + g.effort : ''}`;
        return g.checks.map((chk) => {
          const sqs = chk.results.map((r, rIdx) => {
            const cls = r === 'pass' ? 'is-pass' : r === 'fail' ? 'is-fail' : 'is-missing';
            const lbl = r === 'pass' ? 'passou' : r === 'fail' ? 'falhou' : 'sem leitura';
            return `<span class="flaky-sq ${cls}" title="Rep ${rIdx + 1}: ${lbl}"></span>`;
          }).join('');
          return `<div class="flaky-row">
            <span class="flaky-name"><span class="strong-text">${esc(gTitle)}</span> · ${esc(chk.name)}</span>
            <span class="flaky-squares">${sqs}<span class="t-caption c3 num" style="margin-left:6px">${chk.passed}/${chk.total}</span>${chk.flaky ? '<span class="flaky-tag text-warning">instável</span>' : ''}</span>
          </div>`;
        });
      });
      flakyBox.innerHTML = `<span class="strong-text t-small">Estabilidade por check nas repetições</span><div class="flaky-list">${rowsHtml.join('')}</div>`;
      flakyBox.classList.remove('hidden');
    }
  }
}

function renderRunTotals() {
  const insts = currentRun.instances;
  const hasArena = insts.length >= 2;
  $('#runArenaTabBtn')?.classList.toggle('hidden', !hasArena);
  $('#runViewSeg')?._mm?.sync?.(false);
  const running = insts.some((i) => i.status === 'running' || i.status === 'queued');
  const sum = (f) => insts.reduce((a, i) => a + (f(i) || 0), 0);
  const costs = insts.map(costOf).filter(Boolean);
  const anyEst = costs.some((c) => !c.exact);
  const unpriced = insts.filter((i) => i.tokensOut && !costOf(i)).length;
  const maxRep = Math.max(1, ...insts.map((i) => i.repTotal || 1));
  const consGo = !isBlind() && maxRep > 1
    ? `<button type="button" class="btn btn-text" style="padding:0;height:auto;font-size:var(--caption-size)" data-go-repeats>Consistência · ${maxRep} repetições</button>`
    : '';
  const q = currentRun.quota || {};
  const w5a = q.start?.windows?.five_hour, w5b = q.end?.windows?.five_hour;
  const w7a = q.start?.windows?.seven_day, w7b = q.end?.windows?.seven_day;
  let quotaCtx = '', quotaDelta = '';
  if (w5a || w5b) {
    const reset = w5a && w5b && w5a.resetsAt !== w5b.resetsAt;
    const d = deltaPP(w5a?.utilization, w5b?.utilization);
    quotaDelta = reset ? 'reiniciou' : d != null ? `${d > 0 ? '+' : ''}${d} pp` : '';
    quotaCtx = reset ? 'Janela reiniciou no meio' : d != null ? `${d > 0 ? '+' : ''}${d} pp neste benchmark` : running ? 'Aguardando leitura final' : '';
    if (w7a || w7b) quotaCtx += `${quotaCtx ? ' · ' : ''}7 dias: ${fromTo(w7a?.utilization, w7b?.utilization)}`;
  }
  const w5u = w5b?.utilization ?? w5a?.utilization;
  const hasClaude = insts.some((i) => i.provider === 'claude');
  const hasAgy = insts.some((i) => i.provider === 'antigravity');
  const aq = currentRun.agyQuota || {};
  const only3p = hasAgy && insts.some((i) => i.provider === 'antigravity' && /^(claude-|gpt-oss-)/.test(i.model)) && !insts.some((i) => i.provider === 'antigravity' && /^gemini-/.test(i.model));
  const pool5 = only3p ? '3p-5h' : 'gemini-5h';
  const pool7 = only3p ? '3p-weekly' : 'gemini-weekly';
  const remToU = (rem) => (rem == null ? null : Math.max(0, Math.min(1, 1 - rem)));
  const a5a = aq.start?.pools?.[pool5], a5b = aq.end?.pools?.[pool5];
  const a7a = aq.start?.pools?.[pool7], a7b = aq.end?.pools?.[pool7];
  const au5a = remToU(a5a?.remaining_fraction), au5b = remToU(a5b?.remaining_fraction);
  const au7a = remToU(a7a?.remaining_fraction), au7b = remToU(a7b?.remaining_fraction);
  let agyCtx = '', agyDelta = '';
  if (au5a != null || au5b != null) {
    const reset = a5a && a5b && a5a.resetsAt && a5b.resetsAt && a5a.resetsAt !== a5b.resetsAt;
    const d = deltaPP(au5a, au5b);
    agyDelta = reset ? 'reiniciou' : d != null ? `${d > 0 ? '+' : ''}${d} pp` : '';
    agyCtx = reset ? 'Janela reiniciou no meio' : d != null ? `${d > 0 ? '+' : ''}${d} pp neste benchmark` : running ? 'Aguardando leitura final' : '';
    if (au7a != null || au7b != null) agyCtx += `${agyCtx ? ' · ' : ''}Semanal: ${fromTo(au7a, au7b)}`;
  }
  const au5u = au5b ?? au5a;

  const quotaPages = [];
  if (hasClaude || w5a || w5b) {
    quotaPages.push({
      key: 'claude',
      label: hasAgy ? 'Cota 5h · Claude' : 'Cota 5 horas',
      value: w5a || w5b ? fromTo(w5a?.utilization, w5b?.utilization) : '—',
      ctx: quotaCtx || 'Sem leitura ainda',
      delta: quotaDelta,
      bar: w5u != null ? { pct: Math.round(w5u * 100), over: w5u > 0.8 } : null,
    });
  }
  if (hasAgy || au5a != null || au5b != null) {
    quotaPages.push({
      key: 'antigravity',
      label: hasClaude ? 'Cota 5h · Antigravity' : 'Cota 5h · Antigravity',
      value: au5a != null || au5b != null ? fromTo(au5a, au5b) : '—',
      ctx: agyCtx || 'Sem leitura ainda',
      delta: agyDelta,
      bar: au5u != null ? { pct: Math.round(au5u * 100), over: au5u > 0.8 } : null,
    });
  }

  const costGo = blindMask().cost ? '' : '<button type="button" class="metric-go" data-go-cost aria-label="Ver custo na tabela" title="Ver custo na tabela"><svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M5.5 10.5l5-5M6 5.5h4.5V10"/></svg></button>';
  const doneCount = insts.filter((i) => i.status === 'done').length;
  const maxDur = Math.max(0, ...insts.map((i) => i.durationMs ?? (i.startedAt ? Date.now() - new Date(i.startedAt) : 0)));
  let fourthTile = '';
  if (quotaPages.length === 0) {
    fourthTile = metricHtml('Tempo da rodada', maxDur ? fmtDur(maxDur) : '—', `${doneCount}/${insts.length} concluídas`, { topRight: consGo });
  } else if (quotaPages.length === 1) {
    const p = quotaPages[0];
    fourthTile = metricHtml(p.label, p.value, p.ctx, { topRight: `${consGo}${p.delta ? `<span class="c3 num">${esc(p.delta)}</span>` : ''}`, bar: p.bar });
  } else {
    if (quotaCardPage >= quotaPages.length) quotaCardPage = 0;
    const cur = quotaPages[quotaCardPage];
    const slides = quotaPages.map((p) => {
      const scale = p.bar ? (Math.max(0, Math.min(100, p.bar.pct)) / 100).toFixed(3) : 0;
      const bar = p.bar ? `<div class="quota-bar" aria-hidden="true" title="${esc(p.ctx)}"><i class="${p.bar.over ? 'over' : ''}" style="transform:scaleX(${scale})"></i></div>` : `<span class="ctx" title="${esc(p.ctx)}">${esc(p.ctx)}</span>`;
      return `<div class="metric-slide" data-quota-slide="${p.key}"><span class="value">${p.value}</span>${bar}</div>`;
    }).join('');
    fourthTile = `<div class="metric metric-pager" data-quota-pages="${quotaPages.length}">
      <div class="metric-top">
        <span class="label" id="quotaPageLabel">${esc(cur.label)}</span>
        <span class="metric-top-right">
          ${consGo}
          <span class="c3 num" id="quotaPageDelta">${esc(cur.delta || '')}</span>
          <span class="metric-nav-group">
            <button type="button" class="metric-nav" data-quota-dir="-1" aria-label="Cota anterior" title="Anterior"><svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3.5L5.5 8 10 12.5"/></svg></button>
            <button type="button" class="metric-nav" data-quota-dir="1" aria-label="Próxima cota" title="Próxima"><svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3.5L10.5 8 6 12.5"/></svg></button>
          </span>
        </span>
      </div>
      <div class="metric-viewport"><div class="metric-track" style="transform:translateX(-${quotaCardPage * 100}%)">${slides}</div></div>
    </div>`;
  }
  $('#runTotals').dataset.quotaMeta = JSON.stringify(quotaPages.map((p) => ({ label: p.label, delta: p.delta || '' })));
  $('#runTotals').innerHTML =
    metricHtml(running ? 'Tokens de entrada, ao vivo' : 'Tokens de entrada', fmtTok(sum((i) => i.tokensIn)), `${fmtTok(sum((i) => i.usage?.cacheRead))} lidos do cache`) +
    metricHtml('Tokens de saída', fmtTok(sum((i) => i.tokensOut)), `${sum((i) => i.usage?.calls)} chamadas`) +
    metricHtml('Custo', costs.length ? (anyEst ? '~' : '') + fmtUsd(costs.reduce((a, c) => a + c.v, 0)) : '—',
      unpriced ? `${unpriced} sem preço em pricing.json` : anyEst ? 'Parte estimada' : currentRun.probe?.costUsd ? `Inclui leitura de cota de ${fmtUsd(currentRun.probe.costUsd)}` : 'Informado pelos CLIs',
      { topRight: costGo }) +
    fourthTile;
}

const ACTIVE_ST = new Set(['running', 'queued']);
// Resultado da verificação automática em texto (DNA: status só com texto).
function testsText(i) {
  const v = i.verify;
  if (!v) return '—';
  if (v.status === 'running') return 'rodando';
  if (v.status === 'error') return `<span class="text-danger" title="${esc(v.error || '')}">erro</span>`;
  return `${v.passed}/${v.total}`;
}
function thumbContentHtml(i, view, prefs) {
  const runningGlyph = i.status === 'running' && prefs.runningGlyphAnim;
  if (runningGlyph) {
    return '<div class="glyph-bg" data-glyph-bg data-glyph-rest="0.06" data-glyph-haze="0.34" data-glyph-hover-ink="0.45"></div>';
  }
  if (!view) {
    if (currentRun?.workspacePurged) {
      return '<div class="thumb-placeholder"><strong>Arquivos do workspace limpos</strong><span>Métricas, custos e notas seguem preservados.</span></div>';
    }
    if (blindMask().inspect) {
      return `<div class="thumb-placeholder"><strong>${i.status === 'done' ? 'Nenhuma saída visualizável' : 'Aguardando…'}</strong><span>Log oculto no modo às cegas.</span></div>`;
    }
    return `<div class="tail">${esc((logTails[i.id] || []).join('\n') || (i.status === 'done' ? 'Nenhuma saída visualizável. Veja os arquivos.' : 'Aguardando…'))}</div>`;
  }
  if (!prefs.previewRealtime) {
    return `<div class="thumb-placeholder"><strong>Preview em tempo real desativado</strong><span>${esc(MMOut.KIND_LABEL[view.kind] || 'Saída')}${view.path ? ` · ${esc(view.path)}` : ''} · clique para abrir</span></div>`;
  }
  if (prefs.previewHover) {
    return `<div class="thumb-placeholder"><strong>Passe o mouse para carregar</strong><span>${esc(MMOut.KIND_LABEL[view.kind] || 'Saída')}${view.path ? ` · ${esc(view.path)}` : ''}</span></div>`;
  }
  return MMOut.thumbHtml(i, (p) => previewUrl(i, p));
}
function cardHtml(i, deltas) {
  const view = viewOf(i);
  const prefs = getPrefs();
  const m = blindMask();
  const runningGlyph = i.status === 'running' && prefs.runningGlyphAnim;
  const showView = view && !runningGlyph;
  const lazyAttr = showView && prefs.previewRealtime && prefs.previewHover ? ' data-lazy-thumb="1"' : '';
  const glyphAttr = runningGlyph ? ' data-glyph-running="1"' : '';
  const thumb = thumbContentHtml(i, view, prefs);
  const running = ACTIVE_ST.has(i.status);
  const dq = deltas[i.id];
  const ck = currentRun.promptRef?.checklist?.length;
  const tabPath = view?.path; // relatório de testes não tem arquivo para abrir em outra aba
  const flags = [
    i.verify?.status === 'error' ? `<div class="text-danger" title="${esc(i.verify.error || '')}">Verificação automática falhou</div>` : '',
    i.permissionDenials ? `<div class="text-warning">${i.permissionDenials} ${i.permissionDenials > 1 ? 'ações bloqueadas' : 'ação bloqueada'} por permissão</div>` : '',
    i.askedQuestion ? '<div class="text-warning">Perguntou em vez de concluir</div>' : '',
    leaksHtml(i),
  ].join('');
  const cacheTip = m.active ? '' : ` title="Inclui cache: ${fmtTok(i.usage?.cacheRead)} lidos, ${fmtTok((i.usage?.cacheWrite5m || 0) + (i.usage?.cacheWrite1h || 0))} gravados"`;
  const statItems = [
    !m.time ? `<div><span class="k">Tempo</span><span class="v" data-timer>${fmtDur(i.durationMs ?? (i.startedAt ? Date.now() - new Date(i.startedAt) : null))}</span></div>` : '',
    !m.tokens ? `<div${cacheTip}><span class="k">Entrada</span><span class="v">${fmtTok(i.tokensIn)}</span></div>` : '',
    !m.tokens ? `<div><span class="k">Saída</span><span class="v">${fmtTok(i.tokensOut)}</span></div>` : '',
    !m.cost ? `<div><span class="k">Custo</span><span class="v">${fmtCost(i)}</span></div>` : '',
    !m.activity ? `<div><span class="k">Turnos</span><span class="v">${i.turns ?? '—'}</span></div>` : '',
    !m.activity ? `<div><span class="k">Arquivos</span><span class="v">${i.fileCount ?? '—'}</span></div>` : '',
    !m.active && dq ? `<div><span class="k">Cota 5h</span><span class="v">${fmtDelta(dq.d, dq.reset)}</span></div>` : '',
    ck ? `<div><span class="k">Checklist</span><span class="v">${i.checkScore ?? 0}/${ck}</span></div>` : '',
    hasVerify() ? `<div><span class="k">Testes</span><span class="v">${testsText(i)}</span></div>` : '',
    i.turnTotal > 1 ? `<div><span class="k">Conversa</span><span class="v">${running ? `turno ${i.turn}/${i.turnTotal}` : `${i.turnTotal} turnos`}</span></div>` : '',
    !m.activity && i.toolStats ? `<div title="Chamadas de ferramenta registradas na linha do tempo"><span class="k">Ferramentas</span><span class="v">${i.toolStats.calls}</span></div>` : '',
    i.gitResult ? `<div><span class="k">Git diff</span><span class="v">+${i.gitResult.insertions} −${i.gitResult.deletions} · ${i.gitResult.filesChanged} arq.</span></div>` : '',
  ].filter(Boolean);
  const hasGit = !!(i.git?.isWorktree || i.gitResult || currentRun?.settings?.gitRepo);
  return `<article class="panel icard" data-id="${i.id}">
    <div class="icard-head">
      <div><div class="icard-title">${instTitleHtml(i)}</div><div class="icard-sub">${esc(instSub(i))}</div></div>
      ${statusHtml(i.status)}
    </div>
    ${instTagsHtml(i)}
    <div class="thumb" data-act="preview" data-view="${esc(showView ? `${view.kind}|${view.path || ''}` : '')}"${lazyAttr}${glyphAttr}${showView ? ' role="button" aria-label="Abrir preview" tabindex="0"' : ''}>${thumb}${showView ? '<span class="thumb-cta" aria-hidden="true"><svg class="ico" viewBox="0 0 16 16"><path d="M9.5 3H13v3.5M6.5 13H3V9.5M13 3L8.5 7.5M3 13l4.5-4.5"/></svg>Expandir preview</span>' : ''}</div>
    ${statItems.length ? `<div class="stats">${statItems.join('')}</div>` : ''}
    ${flags ? `<div class="flags">${flags}</div>` : ''}
    <div class="icard-actions">
      ${tabPath ? `<a class="btn btn-text" href="${previewUrl(i, tabPath)}" target="_blank" rel="noopener">${ICON_EXT}Abrir aba</a>` : ''}
      ${i.verify && view?.kind !== 'report' ? '<button type="button" class="btn btn-text" data-act="tests">Ver testes</button>' : ''}
      ${ck ? '<button type="button" class="btn btn-text" data-act="checklist">Avaliar</button>' : ''}
      ${m.inspect ? '' : `<button type="button" class="btn btn-text" data-act="log"${currentRun?.workspacePurged ? ' disabled title="Arquivos limpos"' : ''}>Ver log</button>`}
      ${m.inspect ? '' : `<button type="button" class="btn btn-text" data-act="timeline"${currentRun?.workspacePurged ? ' disabled title="Arquivos limpos"' : ''}>Linha do tempo</button>`}
      ${m.inspect ? '' : `<button type="button" class="btn btn-text" data-act="files"${currentRun?.workspacePurged ? ' disabled title="Arquivos limpos"' : ''}>Ver arquivos</button>`}
      ${m.inspect ? '' : `<button type="button" class="btn btn-text" data-act="open"${currentRun?.workspacePurged ? ' disabled title="Arquivos limpos"' : ''}>Abrir pasta</button>`}
      ${!m.inspect && hasGit ? `<button type="button" class="btn btn-text" data-act="git-diff">Git diff</button>` : ''}
      ${!m.inspect && hasGit ? `<button type="button" class="btn btn-text" data-act="git-patch">Baixar .patch</button>` : ''}
      ${!m.inspect && hasGit && !running ? `<button type="button" class="btn btn-text" data-act="git-apply"${currentRun?.workspacePurged ? ' disabled title="Arquivos limpos"' : ''}>${i.gitAppliedBranch ? esc(`Branch: ${i.gitAppliedBranch}`) : 'Criar branch'}</button>` : ''}
      ${running ? '<button type="button" class="btn btn-text danger push" data-act="cancel">Cancelar</button>'
        : i.status === 'interrupted' ? '<button type="button" class="btn btn-text push" data-act="rerun" title="Roda esta instância do zero, na mesma pasta">Retomar</button>'
        : '<button type="button" class="btn btn-text push" data-act="retry" title="Nova repetição da mesma configuração. Esta execução fica guardada">Rodar de novo</button>'}
    </div>
    <div class="rating">
      <input type="number" min="0" max="10" step="0.5" placeholder="Nota" aria-label="Nota de 0 a 10" value="${i.score ?? ''}" data-score>
      <input type="text" placeholder="Observações" aria-label="Observações" value="${esc(i.notes || '')}" data-notes>
    </div>
  </article>`;
}

function groupAbStats(list) {
  const testRates = list.map((i) => (i.verify?.status === 'done' && i.verify.total ? (i.verify.passed / i.verify.total) * 100 : null)).filter((v) => v != null);
  const costs = list.map((i) => costOf(i)?.v).filter((v) => v != null && Number.isFinite(v));
  const durs = list.map((i) => i.durationMs).filter((v) => v != null && Number.isFinite(v));
  const scores = list.map((i) => i.score).filter((v) => v != null && Number.isFinite(v));
  const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  return {
    inst: list[0],
    testPct: avg(testRates),
    cost: avg(costs),
    durMs: avg(durs),
    score: avg(scores),
  };
}

function renderAbSummary() {
  const panel = $('#abSummaryPanel');
  if (!panel || !currentRun) return;
  const exp = currentRun.settings?.experiment;
  if (isBlind() || !exp || exp.type !== 'ab' || currentRun.instances.length < 2) {
    panel.classList.add('hidden');
    return;
  }
  const byGrp = new Map();
  for (const i of currentRun.instances) {
    const k = i.group || i.id;
    if (!byGrp.has(k)) byGrp.set(k, []);
    byGrp.get(k).push(i);
  }
  const groups = [...byGrp.values()];
  if (groups.length < 2) { panel.classList.add('hidden'); return; }
  const ctrlIdx = groups.findIndex((g) => g.some((i) => i.id === exp.controlInstanceId || i.group === exp.controlInstanceId));
  const ctrlList = groups[ctrlIdx >= 0 ? ctrlIdx : 0];
  const ctrl = groupAbStats(ctrlList);
  const variants = groups.filter((_, idx) => idx !== (ctrlIdx >= 0 ? ctrlIdx : 0)).map(groupAbStats);
  if (!variants.length) { panel.classList.add('hidden'); return; }

  const axisNames = { skills: 'Skills', rules: 'Regras', prompt: 'Prompt', mcp: 'MCP', custom: 'Variantes' };
  $('#abSummaryNote').textContent = `Controle: ${ctrl.inst.variantLabel || instTitle(ctrl.inst)} · Eixo: ${axisNames[exp.axis] || 'Variantes'}`;
  const fmtSignedUsd = (d) => `${d >= 0 ? '+' : '-'}${fmtUsd(Math.abs(d))}`;
  const fmtSignedSec = (ms) => { const s = Math.round(ms / 1000); return `${s >= 0 ? '+' : '-'}${Math.abs(s)}s`; };
  panel.classList.remove('hidden');
  $('#abSummaryBody').innerHTML = `<table>
    <thead><tr><th>Variante</th><th class="r">Testes</th><th class="r">Custo</th><th class="r">Tempo</th><th class="r">Nota</th></tr></thead>
    <tbody>${variants.map((v) => {
      const tCell = ctrl.testPct != null && v.testPct != null
        ? `${Math.round(ctrl.testPct)} > ${Math.round(v.testPct)}% <span class="c3">(${v.testPct - ctrl.testPct >= 0 ? '+' : ''}${Math.round(v.testPct - ctrl.testPct)} pp)</span>`
        : '—';
      const cCell = ctrl.cost != null && v.cost != null
        ? `${fmtUsd(ctrl.cost)} > ${fmtUsd(v.cost)} <span class="c3">(${fmtSignedUsd(v.cost - ctrl.cost)})</span>`
        : '—';
      const dCell = ctrl.durMs != null && v.durMs != null
        ? `${fmtDur(ctrl.durMs)} > ${fmtDur(v.durMs)} <span class="c3">(${fmtSignedSec(v.durMs - ctrl.durMs)})</span>`
        : '—';
      const sCell = ctrl.score != null && v.score != null
        ? `${fmtScore(ctrl.score)} > ${fmtScore(v.score)} <span class="c3">(${v.score - ctrl.score >= 0 ? '+' : ''}${fmtScore(v.score - ctrl.score)})</span>`
        : '—';
      return `<tr><td class="strong">${esc(v.inst.variantLabel || instTitle(v.inst))}</td><td class="r num">${tCell}</td><td class="r num">${cCell}</td><td class="r num">${dCell}</td><td class="r num">${sCell}</td></tr>`;
    }).join('')}</tbody>
  </table>`;
}

function renderRunPromptVariants() {
  const box = $('#runPromptVariants');
  if (!box || !currentRun) return;
  if (isBlind()) { box.innerHTML = ''; return; }
  const seen = new Set();
  const blocks = [];
  for (const i of currentRun.instances) {
    const k = i.group || i.id;
    if (seen.has(k)) continue;
    seen.add(k);
    const label = i.variantLabel || instTitle(i);
    if (i.promptOverride && i.promptOverride.trim() !== (currentRun.prompt || '').trim()) {
      const diff = myersDiff(splitLines(currentRun.prompt || ''), splitLines(i.promptOverride));
      const changed = diff.filter((d) => d.op !== ' ');
      const linesHtml = diff.slice(0, 120).map((d) => {
        const cls = d.op === '+' ? 'd-add' : d.op === '-' ? 'd-del' : 'c3';
        return `<div class="${cls}">${d.op} ${esc(d.line)}</div>`;
      }).join('');
      blocks.push(`<div class="ab-diff-box"><div class="strong-text t-small">Prompt · ${esc(label)} (${changed.length} alterações)</div><div class="ab-diff-pre">${linesHtml}</div></div>`);
    }
    if (i.rulesOverride != null && i.rulesOverride.trim() !== (currentRun.rules || '').trim()) {
      const diff = myersDiff(splitLines(currentRun.rules || ''), splitLines(i.rulesOverride));
      const changed = diff.filter((d) => d.op !== ' ');
      const linesHtml = diff.slice(0, 120).map((d) => {
        const cls = d.op === '+' ? 'd-add' : d.op === '-' ? 'd-del' : 'c3';
        return `<div class="${cls}">${d.op} ${esc(d.line)}</div>`;
      }).join('');
      blocks.push(`<div class="ab-diff-box"><div class="strong-text t-small">Regras (CLAUDE.md) · ${esc(label)} (${changed.length} alterações)</div><div class="ab-diff-pre">${linesHtml}</div></div>`);
    }
  }
  box.innerHTML = blocks.join('');
}

const STAGGER_MS = [0, 45, 80, 105, 125, 140];
function renderCards(animate = false) {
  syncRunSort();
  const deltas = quotaDeltas(currentRun);
  const list = visibleRunInstances();
  window.CrucibleGlyph?.disposeAll($('#cards'));
  $('#cards').innerHTML = list.length
    ? list.map((i, idx) => {
        const html = cardHtml(i, deltas);
        return animate ? html.replace('<article class="panel icard"', `<article class="panel icard anim-in" style="--d:${STAGGER_MS[Math.min(idx, STAGGER_MS.length - 1)]}ms"`) : html;
      }).join('')
    : '<section class="panel"><p class="c3">Nenhuma instância corresponde ao filtro atual.</p></section>';
  hydrateThumbs();
  if (runViewMode === 'cards') window.CrucibleGlyph?.mountAll($('#cards'));
  scaleThumbs();
  renderAbSummary();
  renderRunPromptVariants();
  renderCompare();
  // Fora da aba Comparar, descarta a versão antiga (escondida): ela guardaria nomes e ícones de antes de ligar as cegas.
  if (runViewMode === 'compare') renderCompareSide(); else $('#compareSide').innerHTML = '';
  renderRepeats();
  renderRunTotals();
  renderNotice();
  renderRegressionBanner();
  if (runViewMode === 'arena') renderArenaTab();
  syncShareBtn();
}
function hydrateThumbs() {
  for (const card of $$('#cards .icard')) {
    const inst = currentRun.instances.find((i) => i.id === card.dataset.id);
    if (inst) MMOut.hydrate(card, getText(inst));
  }
}
function updateCard(inst) {
  const el = $(`.icard[data-id="${CSS.escape(inst.id)}"]`);
  if (!el) return renderCards();
  const active = document.activeElement;
  if (!(active && el.contains(active) && active.matches('input, textarea, select'))) {
    // Mantém a miniatura quando a saída exibida é a mesma (evita piscar a cada atualização de tokens).
    // Também preserva a animação de glifos contínua enquanto a instância segue rodando.
    // O relatório de testes sempre redesenha, porque o conteúdo muda com a verificação.
    const tmp = document.createElement('div');
    tmp.innerHTML = cardHtml(inst, quotaDeltas(currentRun));
    const fresh = tmp.firstElementChild;
    const oldThumb = $('.thumb', el), newThumb = $('.thumb', fresh);
    const keepView = oldThumb.dataset.view && oldThumb.dataset.view === newThumb.dataset.view && !oldThumb.dataset.view.startsWith('report|');
    const keepGlyph = !oldThumb.dataset.view && !newThumb.dataset.view && oldThumb.dataset.glyphRunning === '1' && newThumb.dataset.glyphRunning === '1';
    if (keepView || keepGlyph) {
      newThumb.replaceWith(oldThumb);
    } else {
      window.CrucibleGlyph?.disposeAll(oldThumb);
    }
    el.replaceWith(fresh);
    MMOut.hydrate(fresh, getText(inst));
    if (runViewMode === 'cards') window.CrucibleGlyph?.mountAll(fresh);
    scaleThumbs();
  }
  renderAbSummary();
  renderCompare();
  renderRepeats();
  renderRunTotals();
  renderNotice();
  syncShareBtn();
  // Preview aberto nesta instância: atualiza o relatório quando a verificação termina.
  if (!$('#previewModal').classList.contains('hidden') && preview.inst?.id === inst.id) {
    preview.inst = inst;
    if (preview.view?.kind === 'report') renderPreviewStage();
    fillPreviewViews();
  }
}
function scaleThumbs() {
  $$('.thumb iframe').forEach((f) => { const w = f.parentElement.clientWidth; f.style.transform = `scale(${w / 1280})`; });
}

function alertsText(i) {
  const a = [];
  if (i.askedQuestion) a.push('perguntou');
  if (i.permissionDenials) a.push(`${i.permissionDenials} bloqueio${i.permissionDenials > 1 ? 's' : ''}`);
  if (i.leaks?.length) a.push(`${i.leaks.length} fora do modo`);
  return a.length ? `<span class="text-warning">${a.join(', ')}</span>` : '<span class="c3">—</span>';
}

// Ordenação da tabela comparativa. Ciclo por coluna: crescente, decrescente, ordem original.
const SORT_KEYS = {
  tempo: { label: 'Tempo', get: (i) => i.durationMs },
  entrada: { label: 'Entrada', get: (i) => i.tokensIn },
  saida: { label: 'Saída', get: (i) => i.tokensOut },
  custo: { label: 'Custo', get: (i) => costOf(i)?.v },
  nota: { label: 'Nota', get: (i) => i.score },
  testes: { label: 'Testes', get: (i) => (i.verify?.status === 'done' && i.verify.total ? i.verify.passed / i.verify.total : null) },
  turnos: { label: 'Turnos', get: (i) => i.turns },
  arquivos: { label: 'Arquivos', get: (i) => i.fileCount },
  ferramentas: { label: 'Ferramentas', get: (i) => i.toolStats?.calls },
  porTeste: { label: 'Custo por teste', get: (i) => costPerPoint(i, 'tests') },
  porItem: { label: 'Custo por item', get: (i) => costPerPoint(i, 'check') },
};
// Custo por ponto: custo dividido pelos testes que passaram (ou pelos itens do checklist marcados). Sem ponto, não há valor.
function costPerPoint(i, by) {
  const c = costOf(i)?.v;
  const pts = by === 'tests' ? (i.verify?.status === 'done' ? i.verify.passed : null) : i.checkScore;
  return c != null && pts ? c / pts : null;
}
const fmtPerPoint = (i, by) => { const v = costPerPoint(i, by); return v == null ? '—' : `${costOf(i).exact ? '' : '~'}${fmtUsd(v)}`; };
let sortState = null; // { key, dir: 1 | -1 }
function sortedRows(rows) {
  if (!sortState || !isSortAllowed(sortState.key)) return rows;
  const { key, dir } = sortState, get = SORT_KEYS[key].get;
  const val = (i) => { const v = get(i); return typeof v === 'number' && Number.isFinite(v) ? v : null; };
  // Valores vazios ficam sempre no fim, em qualquer direção. sort() é estável: empates mantêm a ordem original.
  return [...rows].sort((a, b) => { const x = val(a), y = val(b); if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1; return (x - y) * dir; });
}
const SORT_ICON = '<svg class="ico" viewBox="0 0 12 12" aria-hidden="true"><path d="__D__"/></svg>';
function sortTh(key) {
  const s = sortState?.key === key ? sortState.dir : 0;
  const aria = s === 1 ? 'ascending' : s === -1 ? 'descending' : 'none';
  const d = s === -1 ? 'M2.5 4.5L6 8l3.5-3.5' : 'M2.5 7.5L6 4l3.5 3.5'; // seta para baixo = decrescente; para cima = crescente
  const next = s === 0 ? 'crescente' : s === 1 ? 'decrescente' : 'a ordem original';
  return `<th class="r" aria-sort="${aria}"><button type="button" class="th-sort" data-sort="${key}" title="Ordenar: ${next}">${SORT_KEYS[key].label}${SORT_ICON.replace('__D__', d)}</button></th>`;
}
function renderCompareSide() {
  if (!currentRun) return;
  const list = visibleRunInstances();
  const m = blindMask();
  const ck = currentRun.promptRef?.checklist?.length;
  $('#compareSideNote').textContent = `${list.length} ${list.length === 1 ? 'instância' : 'instâncias'}`;
  $('#compareSide').innerHTML = list.map((i) => {
    const view = viewOf(i);
    return `<div class="cmp-col" data-id="${i.id}">
      <div class="cmp-head">
        <div><div class="icard-title">${instTitleHtml(i)}</div><div class="icard-sub">${esc(instSub(i))}</div></div>
        ${statusHtml(i.status)}
      </div>
      ${instTagsHtml(i)}
      <div class="cmp-kv">
        ${m.time ? '' : `<div><span class="k">Tempo</span><span class="v">${fmtDur(i.durationMs)}</span></div>`}
        ${m.cost ? '' : `<div><span class="k">Custo</span><span class="v">${fmtCost(i)}</span></div>`}
        ${m.tokens ? '' : `<div><span class="k">Entrada</span><span class="v">${fmtTok(i.tokensIn)}</span></div>`}
        ${m.tokens ? '' : `<div><span class="k">Saída</span><span class="v">${fmtTok(i.tokensOut)}</span></div>`}
        ${hasVerify() ? `<div><span class="k">Testes</span><span class="v">${testsText(i)}</span></div>` : ''}
        ${ck ? `<div><span class="k">Checklist</span><span class="v">${i.checkScore ?? 0}/${ck}</span></div>` : ''}
        <div><span class="k">Nota</span><span class="v">${i.score ?? '—'}</span></div>
        <div><span class="k">Isolamento</span><span class="v">${esc(ISO_LABEL[i.isolation] || i.isolation)}</span></div>
      </div>
      ${i.notes ? `<div class="t-small c2">${esc(i.notes)}</div>` : ''}
      ${view ? `<div><button type="button" class="btn btn-secondary" data-cmp-preview="${i.id}">Abrir preview</button></div>` : ''}
    </div>`;
  }).join('') || '<p class="c3">Nenhuma instância corresponde ao filtro atual.</p>';
}
$('#compareSide').addEventListener('click', (e) => {
  const b = e.target.closest('[data-cmp-preview]');
  if (!b) return;
  const inst = currentRun?.instances.find((i) => i.id === b.dataset.cmpPreview);
  if (inst && viewOf(inst)) openPreview(inst, viewOf(inst));
});
function renderCompare() {
  const rows = visibleRunInstances();
  const m = blindMask();
  const blind = m.active;
  const deltas = quotaDeltas(currentRun);
  const hasDelta = !blind && Object.keys(deltas).length > 0;
  const ckTotal = currentRun.promptRef?.checklist?.length;
  $('#compare').innerHTML = `<thead><tr>
      <th>Modelo</th>${blind ? '' : '<th>Ferramenta</th>'}<th>Modo</th><th>Status</th><th>Alertas</th>
      ${hasVerify() ? sortTh('testes') : ''}${ckTotal ? '<th class="r">Checklist</th>' : ''}
      ${m.time ? '' : sortTh('tempo')}${m.tokens ? '' : sortTh('entrada')}${blind ? '' : '<th class="r">Cache lido</th>'}${m.tokens ? '' : sortTh('saida')}${m.cost ? '' : sortTh('custo')}
      ${!m.cost && hasVerify() ? sortTh('porTeste') : ''}${!m.cost && ckTotal ? sortTh('porItem') : ''}${hasDelta ? '<th class="r">Cota 5h</th>' : ''}
      ${m.activity ? '' : sortTh('turnos')}${m.activity ? '' : sortTh('ferramentas')}${m.activity ? '' : sortTh('arquivos')}${sortTh('nota')}<th>Isolamento</th>${blind ? '' : '<th>CLI</th>'}
    </tr></thead><tbody>${rows.map((i) => `<tr>
      <td class="strong">${instTitleHtml(i)}</td>
      ${blind ? '' : `<td>${esc(i.providerLabel)}</td>`}
      <td class="c2">${MODE_LABEL[i.mode]}</td><td>${statusHtml(i.status)}</td><td>${alertsText(i)}</td>
      ${hasVerify() ? `<td class="r">${testsText(i)}</td>` : ''}${ckTotal ? `<td class="r">${i.checkScore != null ? `${i.checkScore}/${ckTotal}` : '—'}</td>` : ''}
      ${m.time ? '' : `<td class="r">${fmtDur(i.durationMs)}</td>`}${m.tokens ? '' : `<td class="r">${fmtTok(i.tokensIn)}</td>`}${blind ? '' : `<td class="r">${fmtTok(i.usage?.cacheRead)}</td>`}
      ${m.tokens ? '' : `<td class="r">${fmtTok(i.tokensOut)}</td>`}${m.cost ? '' : `<td class="r">${fmtCost(i)}</td>`}
      ${!m.cost && hasVerify() ? `<td class="r">${fmtPerPoint(i, 'tests')}</td>` : ''}${!m.cost && ckTotal ? `<td class="r">${fmtPerPoint(i, 'check')}</td>` : ''}
      ${hasDelta ? `<td class="r">${deltas[i.id] ? fmtDelta(deltas[i.id].d, deltas[i.id].reset) : '—'}</td>` : ''}
      ${m.activity ? '' : `<td class="r">${i.turns ?? '—'}</td>`}${m.activity ? '' : `<td class="r">${i.toolStats?.calls ?? '—'}</td>`}${m.activity ? '' : `<td class="r">${i.fileCount ?? '—'}</td>`}<td class="r">${i.score ?? '—'}</td>
      <td class="c2" title="${blind ? '' : esc(i.leaks?.join(', ') || '')}">${ISO_LABEL[i.isolation] || esc(i.isolation)}${i.mode === 'full' ? '' : i.isolationVerified ? ', verificado' : ', não verificável'}</td>
      ${blind ? '' : `<td class="c3">${esc(i.cliVersion || '')}</td>`}
    </tr>`).join('')}</tbody>`;
}

$('#compare').addEventListener('click', (e) => {
  const b = e.target.closest('[data-sort]');
  if (!b) return;
  const key = b.dataset.sort;
  sortState = sortState?.key !== key ? { key, dir: 1 } : sortState.dir === 1 ? { key, dir: -1 } : null;
  if ($('#runSort')) $('#runSort').value = sortState?.key || '';
  renderCompare();
  const wrap = $('#compare').parentElement, left = wrap.scrollLeft;
  const again = $(`#compare [data-sort="${key}"]`); if (again) again.focus({ preventScroll: true }); // mantém o foco sem rolar a tabela
  wrap.scrollLeft = left;
});

// Renomear o benchmark: edição no próprio título. Enter salva, Esc cancela, vazio volta ao nome padrão.
$('#renameBtn').onclick = () => {
  $('#main').scrollTo({ top: 0, behavior: 'smooth' });
  const h = $('#runTitle');
  if ($('#renameInput')) return;
  const input = document.createElement('input');
  input.id = 'renameInput'; input.type = 'text'; input.className = 'rename-input'; input.maxLength = 80;
  input.setAttribute('aria-label', 'Nome do benchmark');
  input.value = runName(currentRun); input.placeholder = 'Nome do benchmark';
  h.hidden = true; h.after(input); input.focus(); input.select();
  let done = false;
  const finish = async (save) => {
    if (done) return; done = true;
    const name = input.value.replace(/\s+/g, ' ').trim();
    input.remove(); h.hidden = false;
    if (!save || name === runName(currentRun)) return;
    try {
      const r = await api(`/api/runs/${currentRun.id}/rename`, { method: 'POST', body: { name } });
      if (r.name) currentRun.name = r.name; else delete currentRun.name;
      h.textContent = runName(currentRun);
      loadHistory();
      toast('Nome atualizado');
    } catch (e) { toast(`Não foi possível renomear: ${e.message}`, 'error'); }
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); finish(true); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); } });
  input.addEventListener('blur', () => finish(true));
};

$('#cards').addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-act]');
  if (!btn || btn.disabled) return;
  const id = btn.closest('.icard').dataset.id;
  const inst = currentRun.instances.find((i) => i.id === id);
  const base = `/api/runs/${currentRun.id}/${id}`;
  switch (btn.dataset.act) {
    case 'preview': if (viewOf(inst)) openPreview(inst, viewOf(inst)); break;
    case 'tests': openPreview(inst, { kind: 'report', path: null }); break;
    case 'checklist': openChecklist(orderedInstances().indexOf(inst)); break;
    case 'log': openText(`Log · ${instTitle(inst)}`, await api(`${base}/log`), { runId: currentRun.id, instId: id }); break;
    case 'files': {
      const files = await api(`${base}/files`);
      openText(`Arquivos · ${instTitle(inst)}`, files.map((f) => `${f.path}  ${dec((f.size / 1024).toFixed(1))} KB`).join('\n') || 'Nenhum arquivo.');
      break;
    }
    case 'open': api(`${base}/open`, { method: 'POST' }); break;
    case 'cancel': api(`${base}/cancel`, { method: 'POST' }); break;
    case 'timeline': openTimeline(inst); break;
    case 'rerun': if (armConfirm(btn, 'Confirmar?')) { logTails[id] = []; await api(`${base}/rerun`, { method: 'POST' }); toast('Instância reiniciada'); } break;
    case 'retry': if (armConfirm(btn, 'Nova repetição?')) { try { await api(`${base}/retry`, { method: 'POST' }); await refreshRunQuiet(); toast('Repetição criada; a anterior fica guardada'); } catch (err) { toast(err.message, 'error'); } } break;
    case 'git-diff': await openGitDiff(inst); break;
    case 'git-patch': {
      try {
        const res = await api(`${base}/git-diff`);
        if (!res.patch) { toast('Nenhuma alteração Git para exportar.'); break; }
        const blob = new Blob([res.patch], { type: 'text/x-patch;charset=utf-8' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `${currentRun.id}-${id}.patch`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
        toast('Arquivo .patch baixado');
      } catch (err) { toast(err.message, 'error'); }
      break;
    }
    case 'git-apply': {
      const cleanSlug = (currentRun.id + '-' + (inst.modelLabel || inst.model || inst.id)).toLowerCase().replace(/[^a-z0-9._-]+/g, '-').slice(0, 56);
      const suggested = `crucible/${cleanSlug}`;
      if (armConfirm(btn, `Criar ${suggested}?`)) {
        btn.disabled = true;
        try {
          const applied = await api(`${base}/git-apply`, { method: 'POST', body: { branchName: suggested } });
          inst.gitAppliedBranch = applied.branch;
          updateCard(inst);
          toast(`Branch criada: ${applied.branch}`);
        } catch (err) {
          toast(err.message, 'error');
          btn.disabled = false;
        }
      }
      break;
    }
  }
});
// Recarrega o benchmark aberto (instâncias novas, retomadas) sem trocar de tela.
async function refreshRunQuiet() {
  if (!currentRun) return;
  try { currentRun = await api(`/api/runs/${currentRun.id}`); } catch { return; }
  if (!$('#runTagsBar .tag-add-input:focus')) {
    renderTagBar($('#runTagsBar'), 'runs', currentRun.id, currentRun.tags || []);
  }
  renderCards();
}
function renderNotice() {
  const box = $('#runNotice');
  const n = currentRun.instances.filter((i) => i.status === 'interrupted').length;
  let html = '';
  if (currentRun.held && currentRun.settings?.holdReason === 'budget_exceeded') {
    html = `<span class="text-danger">${esc(currentRun.settings.holdMessage || 'Fila pausada: teto de custo ou cota atingido.')}</span>
      <button type="button" class="btn btn-text" id="resumeIgnoreBudgetBtn">Retomar ignorando teto</button>`;
  } else if (currentRun.held && (currentRun.settings?.holdReason === 'waiting_quota' || currentRun.settings?.holdReason === 'waiting_window')) {
    html = `<span class="text-warning">${esc(currentRun.settings.holdMessage || 'Execução agendada aguardando janela ou reinício de cota.')}</span>`;
  } else if (currentRun.held) {
    html = '<span>Na fila da suíte: começa quando o benchmark anterior terminar.</span>';
  } else if (currentRun.workspacePurged) {
    html = '<span>Arquivos de workspace e logs foram limpos para economizar espaço. Métricas, notas, custos e histórico seguem preservados.</span>';
  } else if (n) {
    html = `<span class="text-warning">${n} ${n > 1 ? 'instâncias foram interrompidas' : 'instância foi interrompida'} quando o servidor reiniciou.</span>
    <button type="button" class="btn btn-text" id="resumeRunBtn">Retomar interrompidas</button>`;
  }
  box.innerHTML = html;
  box.classList.toggle('hidden', !html);
}
$('#runNotice').addEventListener('click', async (e) => {
  const bIgnore = e.target.closest('#resumeIgnoreBudgetBtn');
  if (bIgnore && currentRun) {
    bIgnore.disabled = true;
    try {
      await api(`/api/runs/${currentRun.id}/resume`, { method: 'POST', body: { ignoreBudget: true } });
      await refreshRunQuiet();
      toast('Execução retomada ignorando teto.');
    } catch (err) {
      alert(err.message);
      bIgnore.disabled = false;
    }
    return;
  }
  const b = e.target.closest('#resumeRunBtn');
  if (!b || !currentRun) return;
  if (!confirm('Rodar do zero as instâncias interrompidas? Os arquivos parciais delas são apagados.')) return;
  b.disabled = true;
  try { await api(`/api/runs/${currentRun.id}/resume`, { method: 'POST' }); await refreshRunQuiet(); } catch (err) { alert(err.message); b.disabled = false; }
});

function renderRegressionBanner() {
  const panel = $('#regressionPanel');
  const body = $('#regressionBody');
  const note = $('#regressionNote');
  if (!panel || !body || !currentRun) return;
  if (isBlind()) {
    panel.classList.add('hidden');
    body.innerHTML = '';
    return;
  }
  const list = (currentRun.regressions || []).filter((a) => !a.acknowledged);
  if (!list.length) {
    panel.classList.add('hidden');
    body.innerHTML = '';
    return;
  }
  if (note) note.textContent = `${list.length} ${list.length === 1 ? 'alerta comparado' : 'alertas comparados'} à mediana/baseline`;
  body.innerHTML = list.map((a) => `<div class="reg-row">
    <div class="reg-msg">
      <span class="st ${a.severity === 'danger' ? 'err' : 'wait'}">${a.severity === 'danger' ? 'Crítico' : 'Aviso'}</span>
      <span>${esc(a.message)}</span>
    </div>
    <div class="reg-actions">
      ${a.instanceId ? `<button type="button" class="btn btn-text" data-pin-baseline="${esc(a.instanceId)}">Fixar como nova baseline</button>` : ''}
      <button type="button" class="btn btn-text" data-ack-alert="${esc(a.id)}">Ignorar</button>
    </div>
  </div>`).join('');
  panel.classList.remove('hidden');
}
$('#regressionBody')?.addEventListener('click', async (e) => {
  const pin = e.target.closest('[data-pin-baseline]');
  if (pin && currentRun) {
    pin.disabled = true;
    try {
      await api('/api/baselines', { method: 'POST', body: { runId: currentRun.id, instanceId: pin.dataset.pinBaseline } });
      await refreshRunQuiet();
      toast('Baseline atualizada.');
    } catch (err) { alert(err.message); pin.disabled = false; }
    return;
  }
  const ack = e.target.closest('[data-ack-alert]');
  if (ack && currentRun) {
    ack.disabled = true;
    try {
      await api(`/api/alerts/${encodeURIComponent(ack.dataset.ackAlert)}/ack`, { method: 'POST' });
      await refreshRunQuiet();
    } catch (err) { alert(err.message); ack.disabled = false; }
  }
});
$('#cards').addEventListener('keydown', (e) => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.thumb[data-act]')) { e.preventDefault(); e.target.click(); }
});
let rateTimer;
$('#cards').addEventListener('input', (e) => {
  if (!e.target.matches('[data-score],[data-notes]')) return;
  const card = e.target.closest('.icard');
  clearTimeout(rateTimer);
  rateTimer = setTimeout(() => {
    const v = $('[data-score]', card).value;
    api(`/api/runs/${currentRun.id}/${card.dataset.id}/rate`, { method: 'POST', body: { score: v === '' ? null : Number(v), notes: $('[data-notes]', card).value } });
  }, 400);
});
function hydrateLazyThumb(thumbEl) {
  if (!thumbEl || !thumbEl.dataset.lazyThumb) return;
  delete thumbEl.dataset.lazyThumb;
  const card = thumbEl.closest('.icard');
  const inst = currentRun?.instances.find((i) => i.id === card?.dataset.id);
  if (!inst || !viewOf(inst)) return;
  const cta = $('.thumb-cta', thumbEl);
  thumbEl.innerHTML = `<div class="thumb-live">${MMOut.thumbHtml(inst, (p) => previewUrl(inst, p))}</div>`;
  if (cta) thumbEl.appendChild(cta);
  MMOut.hydrate(card, getText(inst));
  scaleThumbs();
}
$('#cards').addEventListener('pointerover', (e) => { const t = e.target.closest('.thumb[data-lazy-thumb="1"]'); if (t) hydrateLazyThumb(t); });
$('#cards').addEventListener('focusin', (e) => { const t = e.target.closest('.thumb[data-lazy-thumb="1"]'); if (t) hydrateLazyThumb(t); });
$('#blindBtn').onclick = () => {
  if (!currentRun) return;
  const next = !isBlind();
  store.set(`mm.blindOn.${currentRun.id}`, next);
  renderBlindBtn(true);
  renderCards(true);
  toast(next ? 'Avaliação às cegas ativada' : 'Nomes exibidos');
};
(function initHoldDelete() {
  const btn = $('#deleteRunBtn');
  const HOLD_MS = 1400;
  let timer = null, startAt = 0, active = false;
  const reset = () => {
    clearTimeout(timer); timer = null;
    if (!active) return;
    active = false;
    btn.classList.remove('is-holding');
    btn.dataset.tip = 'Segure para excluir';
  };
  const commit = async () => {
    clearTimeout(timer); timer = null; active = false;
    btn.classList.remove('is-holding');
    btn.dataset.tip = 'Segure para excluir';
    if (!currentRun) return;
    try {
      await api(`/api/runs/${currentRun.id}`, { method: 'DELETE' });
      location.hash = '#/';
      loadHistory();
      toast('Benchmark excluído');
    } catch (e) { toast(`Não foi possível excluir: ${e.message}`, 'error'); }
  };
  const begin = () => {
    if (active || !currentRun) return;
    active = true; startAt = Date.now();
    btn.classList.add('is-holding');
    btn.dataset.tip = 'Segurando… solte para cancelar';
    timer = setTimeout(commit, HOLD_MS);
  };
  const cancel = () => {
    if (!active) return;
    const held = Date.now() - startAt;
    reset();
    if (held < 260) toast('Segure o botão para excluir');
  };
  btn.addEventListener('pointerdown', (e) => { if (e.button === 0) { begin(); try { btn.setPointerCapture?.(e.pointerId); } catch {} } });
  btn.addEventListener('pointerup', cancel);
  btn.addEventListener('pointercancel', reset);
  btn.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { e.preventDefault(); begin(); } });
  btn.addEventListener('keyup', (e) => { if (e.key === 'Enter' || e.key === ' ') cancel(); });
  btn.addEventListener('blur', reset);
})();
(function initQuotaPopovers() {
  const box = $('#quotaBox');
  let openTimer = null, closeTimer = null;
  box.addEventListener('pointerover', (e) => {
    if (!e.target.closest('.ring-item')) return;
    clearTimeout(closeTimer);
    if (!box.dataset.instant && !openTimer) {
      openTimer = setTimeout(() => { box.dataset.instant = '1'; openTimer = null; }, 500);
    }
  });
  box.addEventListener('pointerleave', () => {
    clearTimeout(openTimer); openTimer = null;
    closeTimer = setTimeout(() => { delete box.dataset.instant; }, 180);
  });
})();
(function initDockTooltips() {
  const dock = $('#runDock');
  let openTimer = null, closeTimer = null;
  dock.addEventListener('pointerover', (e) => {
    if (!e.target.closest('.round')) return;
    clearTimeout(closeTimer);
    if (!dock.dataset.instant && !openTimer) {
      openTimer = setTimeout(() => { dock.dataset.instant = '1'; openTimer = null; }, 230);
    }
  });
  dock.addEventListener('pointerleave', () => {
    clearTimeout(openTimer); openTimer = null;
    closeTimer = setTimeout(() => { delete dock.dataset.instant; }, 180);
  });
})();
$('#reuseBtn').onclick = () => {
  const r = currentRun;
  location.hash = '#/';
  showNew({
    prompt: r.prompt, promptId: r.promptRef?.id, rules: r.rules, settings: r.settings, followUps: r.followUps || [],
    experiment: r.settings?.experiment || null,
    instances: r.instances.filter((i) => !i.rep || i.rep === 1).map((i) => ({
      provider: i.provider, model: i.model, effort: i.effort, mode: i.mode, skills: i.skills,
      options: i.options, ...(Array.isArray(i.plugins) ? { plugins: i.plugins } : {}),
      ...(i.variantLabel ? { variantLabel: i.variantLabel } : {}),
      ...(i.promptOverride != null ? { promptOverride: i.promptOverride } : {}),
      ...(i.rulesOverride != null ? { rulesOverride: i.rulesOverride } : {}),
      ...(i.mcpConfig ? { mcpConfig: i.mcpConfig } : {}),
    })),
  });
};
$('#runCsvBtn').onclick = () => {
  if (!currentRun) return;
  const m = blindMask();
  const cols = m.active
    ? [
        'label', 'mode', 'status',
        ...(m.time ? [] : ['durationMs']),
        ...(m.activity ? [] : ['turns']),
        ...(m.tokens ? [] : ['tokensIn', 'tokensOut']),
        'verifyPassed', 'verifyTotal', 'checkScore', 'score',
      ]
    : ['provider', 'model', 'effort', 'mode', 'status', 'durationMs', 'turns', 'tokensIn', 'cacheRead', 'tokensOut', 'costUsd', 'costEstimate', 'verifyPassed', 'verifyTotal', 'checkScore', 'score', 'cliVersion'];
  const val = (i, c) => c === 'label' ? instTitle(i)
    : c === 'cacheRead' ? i.usage?.cacheRead
    : c === 'verifyPassed' ? i.verify?.passed
    : c === 'verifyTotal' ? i.verify?.total
    : i[c];
  const csv = [cols.join(','), ...visibleRunInstances().map((i) => cols.map((c) => { const v = val(i, c); return v == null ? '' : `"${String(v).replace(/"/g, '""')}"`; }).join(','))].join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }));
  a.download = `crucible-${currentRun.id}.csv`;
  a.click();
  toast('CSV baixado');
};
$('#runTotals').addEventListener('click', (e) => {
  const nav = e.target.closest('[data-quota-dir]');
  if (nav) {
    const pager = nav.closest('[data-quota-pages]');
    const n = Number(pager?.dataset.quotaPages || 0);
    if (n > 1) {
      quotaCardPage = (quotaCardPage + Number(nav.dataset.quotaDir) + n) % n;
      const meta = JSON.parse($('#runTotals').dataset.quotaMeta || '[]')[quotaCardPage];
      if (meta) {
        $('#quotaPageLabel').textContent = meta.label;
        $('#quotaPageDelta').textContent = meta.delta;
      }
      const track = pager.querySelector('.metric-track');
      if (track) track.style.transform = `translateX(-${quotaCardPage * 100}%)`;
    }
    return;
  }
  const goRep = e.target.closest('[data-go-repeats]');
  if (goRep && !isBlind()) {
    runViewMode = 'table';
    applyRunViewMode();
    renderCompare();
    renderRepeats();
    $('#repeatsPanel')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    return;
  }
  if (!e.target.closest('[data-go-cost]') || blindMask().cost) return;
  runViewMode = 'table';
  sortState = { key: 'custo', dir: 1 };
  if ($('#runSort')) $('#runSort').value = 'custo';
  applyRunViewMode();
  renderCompare();
  $('#comparePanel')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
});
$('#runSearch').addEventListener('input', renderCards);
$('#runSort').addEventListener('change', (e) => {
  const key = e.target.value;
  sortState = key && isSortAllowed(key) ? { key, dir: key === 'nota' || key === 'testes' ? -1 : 1 } : null;
  renderCards(true);
});
$$('#runViewSeg button[data-run-view]').forEach((b) => b.onclick = () => {
  runViewMode = b.dataset.runView;
  if (runViewMode === 'arena' && currentRun && !isBlind()) {
    store.set(`mm.blindOn.${currentRun.id}`, true);
    renderBlindBtn(true);
    renderCards();
  }
  applyRunViewMode();
});

// ---------------- HISTÓRICO E USO ----------------
let historyData = null;
let arenaLeaderboardData = null;
async function refreshArenaLeaderboard() {
  try {
    const qs = new URLSearchParams();
    const prov = $('#hProvider')?.value;
    const days = $('#hPeriod')?.value;
    const cat = $('#hCategory')?.value;
    const tag = $('#hTag')?.value;
    if (prov) qs.set('provider', prov);
    if (days) qs.set('period', days);
    if (cat) qs.set('category', cat);
    if (tag) qs.set('tag', tag);
    arenaLeaderboardData = await api(`/api/arena/leaderboard?${qs.toString()}`);
  } catch {
    arenaLeaderboardData = { leaderboard: [], headToHead: {}, totalVotes: 0 };
  }
  renderGlobalArenaLeaderboard();
}
function renderGlobalArenaLeaderboard() {
  const panel = $('#hArenaPanel');
  const tbl = $('#hArenaTable');
  const h2hBox = $('#hArenaH2hBox');
  const note = $('#hArenaNote');
  if (!panel || !tbl) return;
  const lb = arenaLeaderboardData?.leaderboard || [];
  const totalVotes = arenaLeaderboardData?.totalVotes || 0;
  if (!lb.length || totalVotes === 0) {
    panel.classList.add('hidden');
    tbl.innerHTML = '';
    if (h2hBox) { h2hBox.innerHTML = ''; h2hBox.classList.add('hidden'); }
    return;
  }
  panel.classList.remove('hidden');
  if (note) note.textContent = `${totalVotes} ${totalVotes === 1 ? 'voto registrado' : 'votos registrados'}`;
  tbl.innerHTML = `<thead><tr><th class="r">Posição</th><th>Modelo</th><th>Ferramenta e modo</th><th class="r">Elo (± IC 95%)</th><th class="r">Batalhas</th><th class="r">V / E / D</th><th class="r">Win rate</th></tr></thead><tbody>` +
    lb.map((e, idx) => `<tr>
      <td class="r num">${idx + 1}</td>
      <td class="strong">${esc(e.modelLabel || e.model || e.id)}${e.effort ? ` <span class="c3">${esc(e.effort)}</span>` : ''}</td>
      <td class="has-note">${esc(e.providerLabel || e.provider || '—')}<span class="cell-note c2">${esc(MODE_LABEL[e.mode] || e.mode || '')}</span></td>
      <td class="r num">${e.elo}${e.ciHalf ? ` <span class="c3">±${e.ciHalf}</span>` : ''}</td>
      <td class="r num">${e.battles}</td>
      <td class="r num">${e.wins} / ${e.ties} / ${e.losses}${e.bothBad ? ` <span class="c3">(${e.bothBad} ruins)</span>` : ''}</td>
      <td class="r num">${e.winRate != null ? `${Math.round(e.winRate * 100)}%` : '—'}</td>
    </tr>`).join('') + '</tbody>';
  if (h2hBox && !h2hBox.classList.contains('hidden')) renderH2hTableHtml(h2hBox, lb, arenaLeaderboardData.headToHead);
}
function renderH2hTableHtml(box, lb, headToHead) {
  if (!box || !lb?.length) return;
  const short = (e) => `${e.modelLabel || e.model || e.id}${e.effort ? ` ${e.effort}` : ''}`;
  box.innerHTML = `<table><thead><tr><th>Confronto</th>${lb.map((e) => `<th class="r">${esc(short(e))}</th>`).join('')}</tr></thead><tbody>` +
    lb.map((row) => `<tr><td class="strong">${esc(short(row))}</td>${lb.map((col) => {
      if (row.id === col.id) return '<td class="r c3">—</td>';
      const cell = headToHead?.[row.id]?.[col.id];
      if (!cell || (!cell.wins && !cell.ties && !cell.losses && !cell.bothBad)) return '<td class="r c3">0</td>';
      return `<td class="r num">${cell.wins}-${cell.ties}-${cell.losses}</td>`;
    }).join('')}</tr>`).join('') + '</tbody></table>';
}
async function showHistory() {
  showView('history');
  currentRun = null; markHistory();
  historyData = await api('/api/history');
  const provs = [...new Set(historyData.rows.map((r) => r.provider))];
  const sel = $('#hProvider'), cur = sel.value;
  sel.innerHTML = '<option value="">Todas as ferramentas</option>' + provs.map((p) => `<option value="${p}" ${p === cur ? 'selected' : ''}>${esc(config.providers[p]?.label || p)}</option>`).join('');
  const cats = [...new Set(historyData.rows.map((r) => r.category).filter(Boolean))];
  const cSel = $('#hCategory'), cCur = cSel.value;
  cSel.innerHTML = '<option value="">Todos os tipos</option>' + cats.map((c) => `<option ${c === cCur ? 'selected' : ''}>${esc(c)}</option>`).join('');
  const ps = [...new Set(historyData.rows.map(promptKey))];
  const pSel = $('#hPrompt'), pCur = pSel.value;
  pSel.innerHTML = '<option value="">Todos os prompts</option>' + ps.map((t) => `<option ${t === pCur ? 'selected' : ''}>${esc(t)}</option>`).join('');
  const tSel = $('#hTag');
  if (tSel) {
    const tCur = tSel.value;
    const tagSet = new Set(tagsData.map((t) => t.name));
    for (const r of historyData.rows) for (const t of (r.tags || [])) tagSet.add(t);
    tSel.innerHTML = '<option value="">Todas as etiquetas</option>' +
      [...tagSet].sort().map((t) => `<option value="${esc(t)}" ${t === tCur ? 'selected' : ''}>${esc(t)}</option>`).join('');
  }
  const wSel = $('#hWinner');
  if (wSel) {
    const wCur = wSel.value;
    const winners = new Map();
    for (const r of (historyData.runs || [])) {
      if (store.get(`mm.blindOn.${r.id}`, false)) continue;
      if (r.winner?.model && !winners.has(r.winner.model)) winners.set(r.winner.model, r.winner.modelLabel || r.winner.model);
    }
    wSel.innerHTML = '<option value="">Qualquer vencedor</option>' +
      [...winners.entries()].map(([m, lbl]) => `<option value="${esc(m)}" ${m === wCur ? 'selected' : ''}>${esc(lbl)}</option>`).join('');
  }
  await refreshArenaLeaderboard();
  renderHistory();
}
// Chave do prompt: título da biblioteca, ou o começo do texto quando é prompt livre (para não juntar prompts diferentes).
const promptKey = (r) => r.promptTitle || `Livre: ${shortTitle(r.prompt, 8)}`;
function filteredRows() {
  const q = $('#hSearch').value.trim().toLowerCase(), prov = $('#hProvider').value, days = Number($('#hPeriod').value), pt = $('#hPrompt').value, cat = $('#hCategory').value;
  const tag = $('#hTag')?.value || '', st = $('#hStatus')?.value || '', win = $('#hWinner')?.value || '', onlyErr = !!$('#hOnlyErrors')?.checked;
  const since = days ? Date.now() - days * 86400000 : 0;
  const winnerByRun = new Map();
  if (win) {
    for (const r of (historyData.runs || [])) {
      if (!store.get(`mm.blindOn.${r.id}`, false) && r.winner?.model) winnerByRun.set(r.id, r.winner.model);
    }
  }
  return historyData.rows.filter((r) => (!prov || r.provider === prov) && (!since || new Date(r.createdAt) >= since) &&
    (!pt || promptKey(r) === pt) && (!cat || r.category === cat) &&
    (!tag || (r.tags || []).includes(tag)) &&
    (!st || (st === 'error' ? (r.status === 'error' || r.status === 'timeout') : r.status === st)) &&
    (!win || winnerByRun.get(r.runId) === win) &&
    (!onlyErr || r.status === 'error' || r.status === 'timeout' || r.status === 'interrupted') &&
    (!q || `${r.prompt} ${r.modelLabel} ${r.model} ${r.providerLabel} ${(r.tags || []).join(' ')}`.toLowerCase().includes(q)));
}
function renderHistory() {
  if (!historyData) return;
  const rows = filteredRows();
  const runIds = new Set(rows.map((r) => r.runId));
  const sum = (f) => rows.reduce((a, r) => a + (f(r) || 0), 0);
  const costs = rows.map(costOf).filter(Boolean);
  const anyEst = costs.some((c) => !c.exact);
  const probeCost = historyData.runs.filter((r) => runIds.has(r.id)).reduce((a, r) => a + (r.probe?.costUsd || 0), 0);
  const q = config.quota?.claude;
  const w5 = q?.windows?.five_hour, w7 = q?.windows?.seven_day;
  $('#hTiles').innerHTML =
    metricHtml('Benchmarks', String(runIds.size), `${rows.length} instâncias`) +
    metricHtml('Tokens de entrada', fmtTok(sum((r) => r.tokensIn)), `${fmtTok(sum((r) => r.tokensOut))} de saída`) +
    metricHtml('Custo', costs.length ? (anyEst ? '~' : '') + fmtUsd(costs.reduce((a, c) => a + c.v, 0) + probeCost) : '—', anyEst ? 'Inclui estimativas' : 'Informado pelos CLIs') +
    metricHtml('Cota 5 horas agora', w5 ? pct(w5.utilization) : '—', w5 ? `${w7 ? `7 dias: ${pct(w7.utilization)} · ` : ''}${fmtReset(w5.resetsAt)}` : 'Sem leitura ainda',
      { topRight: w5 && w7 ? `<span class="c3 num">7d ${pct(w7.utilization)}</span>` : '', bar: w5 ? { pct: Math.round((w5.utilization ?? 0) * 100), over: (w5.utilization ?? 0) > 0.8 } : null });

  // Ranking: uma linha por configuração (ferramenta, modelo, esforço, modo, skills), agregando todos os benchmarks do filtro.
  // Cada repetição conta como uma amostra, então o desvio mostra a instabilidade do modelo.
  const rg = {};
  for (const r of rows) {
    const ck = r.configKey || `${r.provider}|${r.model}|${r.effort}|${r.mode}|${(r.skills || []).slice().sort().join(',')}`;
    (rg[ck] ||= []).push(r);
  }
  const eloByConfig = new Map((arenaLeaderboardData?.leaderboard || []).map((e) => [e.id, e]));
  const rankBy = $('#hRankBy').value;
  const entries = Object.entries(rg).map(([ck, g]) => {
    const fin = g.filter((r) => r.status === 'done');
    const settled = g.filter((r) => !['running', 'queued'].includes(r.status));
    const passCount = settled.filter((r) => {
      if (r.passed != null) return !!r.passed;
      if (r.verifyTotal > 0) return r.verifyPassed === r.verifyTotal;
      if (r.score != null) return r.status === 'done' && r.score >= 7;
      return r.status === 'done';
    }).length;
    const pass1 = settled.length && window.MMStats ? window.MMStats.passAtK(settled.length, passCount, 1) : null;
    const passPow3 = settled.length >= 3 && window.MMStats ? window.MMStats.passPowK(settled.length, passCount, 3) : null;
    const eloEntry = eloByConfig.get(ck) || null;
    return { g, configKey: ck, n: g.length, ok: fin.length, pass1, passPow3, elo: eloEntry?.elo ?? null, eloEntry,
      score: stats(g.map((r) => r.score)), ck: stats(g.map((r) => ckFrac(r, r.checkTotal))),
      cost: stats(fin.map((r) => costOf(r)?.v), 'low'), time: stats(fin.map((r) => r.durationMs), 'low'), prompts: new Set(g.map(promptKey)).size, est: fin.some((r) => costOf(r) && !costOf(r).exact),
      tests: stats(g.map((r) => (r.verifyTotal ? r.verifyPassed / r.verifyTotal : null))), passed: stats(fin.map((r) => (r.verifyTotal ? r.verifyPassed : null))) };
  });
  // Custo por teste: custo médio dividido pelos testes que passam em média (só execuções concluídas com verificação).
  for (const e of entries) e.costPerTest = e.cost && e.passed?.mean > 0 ? e.cost.mean / e.passed.mean : null;
  const anyTests = entries.some((e) => e.tests);
  const showConsCol = rankBy === 'pass1' || rankBy === 'passPow3';
  const showEloCol = rankBy === 'elo' || entries.some((e) => e.elo != null);
  const key = {
    score: (e) => e.score?.mean,
    check: (e) => e.ck?.mean,
    tests: (e) => e.tests?.mean,
    pass1: (e) => e.pass1,
    passPow3: (e) => e.passPow3,
    elo: (e) => e.elo,
    costPerTest: (e) => e.costPerTest,
    cost: (e) => e.cost?.mean,
    time: (e) => e.time?.mean,
  }[rankBy];
  const dir = ['cost', 'time', 'costPerTest'].includes(rankBy) ? 1 : -1;
  entries.sort((a, b) => { const x = key(a), y = key(b); if (x == null && y == null) return b.n - a.n; if (x == null) return 1; if (y == null) return -1; return (x - y) * dir || b.n - a.n; });
  // Modo e aviso vão como segunda linha (Ferramenta e Modelo) e o total de amostras é o denominador de Sucesso: a tabela cabe a partir de 1280px.
  $('#hRank').innerHTML = `<thead><tr><th class="r">Posição</th><th>Modelo</th><th>Ferramenta e modo</th><th class="r">Sucesso</th>
    ${showConsCol ? '<th class="r">pass@1 / pass^3</th>' : ''}${showEloCol ? '<th class="r">Elo</th>' : ''}${anyTests ? '<th class="r">Testes</th>' : ''}<th class="r">Nota</th><th class="r">Checklist</th><th class="r">Custo</th><th class="r">Tempo</th></tr></thead><tbody>` +
    (entries.map((e, idx) => { const r0 = e.g[0];
      const note = [e.n < 3 ? 'poucas amostras' : '', e.prompts > 1 ? `mistura ${e.prompts} prompts` : ''].filter(Boolean).join(', ');
      const consTxt = e.pass1 != null ? `${Math.round(e.pass1 * 100)}%${e.passPow3 != null ? ` / ${Math.round(e.passPow3 * 100)}%` : ''}` : '—';
      const eloTxt = e.elo != null ? `${e.elo}${e.eloEntry?.ciHalf ? ` ±${e.eloEntry.ciHalf}` : ''}` : '—';
      return `<tr><td class="r">${key(e) != null ? idx + 1 : '—'}</td>
      <td class="strong${note ? ' has-note' : ''}">${esc(r0.modelLabel)}${r0.effort ? ` <span class="c3">${esc(r0.effort)}</span>` : ''}${note ? `<span class="cell-note text-warning">${note}</span>` : ''}</td><td class="has-note">${esc(r0.providerLabel)}<span class="cell-note c2">${MODE_LABEL[r0.mode]}</span></td>
      <td class="r">${e.ok}/${e.n}</td>${showConsCol ? `<td class="r num">${consTxt}</td>` : ''}${showEloCol ? `<td class="r num">${eloTxt}</td>` : ''}${anyTests ? `<td class="r">${fmtStat(e.tests, fmtPctN)}</td>` : ''}<td class="r">${fmtStat(e.score, fmtScore)}</td><td class="r">${fmtStat(e.ck, fmtPctN)}</td>
      <td class="r${e.costPerTest != null ? ' has-note' : ''}">${e.cost && e.est ? '~' : ''}${fmtStat(e.cost, fmtUsd)}${e.costPerTest != null ? `<span class="cell-note c2">${e.est ? '~' : ''}${fmtUsd(e.costPerTest)} por teste</span>` : ''}</td><td class="r">${fmtStat(e.time, (x) => fmtDur(x))}</td></tr>`; }).join('') ||
      '<tr class="empty-row"><td colspan="11">Nenhuma instância no filtro atual.</td></tr>') + '</tbody>';
  renderScatter(entries);
  renderGlobalArenaLeaderboard();

  const groups = {};
  for (const r of rows) (groups[`${r.provider}|${r.model}|${r.effort}|${r.mode}`] ||= []).push(r);
  const avg = (arr, f) => { const v = arr.map(f).filter((x) => x != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  const byModel = Object.values(groups).sort((a, b) => b.length - a.length);
  $('#hByModel').innerHTML = `<thead><tr><th>Ferramenta</th><th>Modelo</th><th>Esforço</th><th>Modo</th><th class="r">Execuções</th><th class="r">Sucesso</th>
    <th class="r">Tempo médio</th><th class="r">Entrada média</th><th class="r">Saída média</th><th class="r">Custo médio</th><th class="r">Custo total</th><th class="r">Testes médio</th><th class="r">Checklist médio</th><th class="r">Nota média</th><th class="r">Perguntou</th></tr></thead><tbody>` +
    (byModel.map((g) => {
      const r0 = g[0];
      const c = g.map(costOf).filter(Boolean);
      const est = c.some((x) => !x.exact) ? '~' : '';
      const score = avg(g, (r) => r.score);
      const ckPct = avg(g, (r) => (r.checkScore != null && r.checkTotal ? r.checkScore / r.checkTotal : null));
      const vPct = avg(g, (r) => (r.verifyTotal ? r.verifyPassed / r.verifyTotal : null));
      return `<tr><td>${esc(r0.providerLabel)}</td><td class="strong">${esc(r0.modelLabel)}</td><td class="c2">${esc(r0.effort || '—')}</td><td class="c2">${MODE_LABEL[r0.mode]}</td>
        <td class="r">${g.length}</td><td class="r">${g.filter((r) => r.status === 'done').length}/${g.length}</td>
        <td class="r">${fmtDur(avg(g, (r) => r.durationMs))}</td><td class="r">${fmtTok(avg(g, (r) => r.tokensIn))}</td><td class="r">${fmtTok(avg(g, (r) => r.tokensOut))}</td>
        <td class="r">${c.length ? est + fmtUsd(c.reduce((a, x) => a + x.v, 0) / c.length) : '—'}</td><td class="r">${c.length ? est + fmtUsd(c.reduce((a, x) => a + x.v, 0)) : '—'}</td>
        <td class="r">${vPct != null ? Math.round(vPct * 100) + '%' : '—'}</td><td class="r">${ckPct != null ? Math.round(ckPct * 100) + '%' : '—'}</td><td class="r">${score != null ? dec(score.toFixed(1)) : '—'}</td><td class="r">${g.filter((r) => r.askedQuestion).length || '—'}</td></tr>`;
    }).join('') || '<tr class="empty-row"><td colspan="15">Nenhuma instância no filtro atual.</td></tr>') + '</tbody>';

  const qRuns = historyData.runs.filter((r) => runIds.has(r.id) && (r.quota?.start || r.quota?.end));
  $('#hQuota').innerHTML = `<thead><tr><th>Data</th><th>Prompt</th><th>Execução</th><th class="r">5 horas</th><th class="r">Variação</th><th class="r">7 dias</th><th class="r">Variação</th><th>Fim lido</th></tr></thead><tbody>` +
    (qRuns.map((r) => {
      const w = (k, s) => r.quota?.[s]?.windows?.[k];
      const cell = (k) => {
        const a = w(k, 'start'), b = w(k, 'end');
        return `<td class="r">${fromTo(a?.utilization, b?.utilization)}</td><td class="r">${fmtDelta(deltaPP(a?.utilization, b?.utilization), a && b && a.resetsAt !== b.resetsAt)}</td>`;
      };
      return `<tr><td class="c2">${esc(fmtDateTime(r.createdAt))}</td><td><a href="#/run/${r.id}">${esc(runName(r))}</a></td><td class="c2">${r.schedule === 'sequential' ? 'Sequencial' : 'Paralela'}</td>${cell('five_hour')}${cell('seven_day')}<td class="c2">${esc(r.quota?.endSource || '—')}</td></tr>`;
    }).join('') || '<tr class="empty-row"><td colspan="8">Nenhuma leitura de cota ainda.</td></tr>') + '</tbody>';

  $('#hRows').innerHTML = `<thead><tr><th>Data</th><th>Prompt</th><th>Ferramenta</th><th>Modelo</th><th>Esforço</th><th>Modo</th><th>Status</th><th>Alertas</th>
    <th class="r">Tempo</th><th class="r">Entrada</th><th class="r">Cache lido</th><th class="r">Saída</th><th class="r">Custo</th><th class="r">Cota 5h no início</th><th class="r">Testes</th><th class="r">Checklist</th><th class="r">Nota</th></tr></thead><tbody>` +
    (rows.map((r) => {
      const alertsCell = [
        r.regressionsCount > 0 ? '<span class="text-danger">regressão</span>' : '',
        r.askedQuestion ? '<span class="text-warning">perguntou</span>' : '',
      ].filter(Boolean).join(' · ') || '<span class="c3">—</span>';
      return `<tr><td class="c2">${esc(fmtDateTime(r.createdAt))}</td><td><a href="#/run/${r.runId}">${esc(runName({ name: r.runName, title: r.promptTitle, prompt: r.prompt }))}</a></td>
      <td>${esc(r.providerLabel)}</td><td class="strong">${esc(r.modelLabel)}</td><td class="c2">${esc(r.effort || '—')}</td><td class="c2">${MODE_LABEL[r.mode]}</td>
      <td>${statusHtml(r.status)}</td><td>${alertsCell}</td>
      <td class="r">${fmtDur(r.durationMs)}</td><td class="r">${fmtTok(r.tokensIn)}</td><td class="r">${fmtTok(r.usage?.cacheRead)}</td><td class="r">${fmtTok(r.tokensOut)}</td>
      <td class="r">${fmtCost(r)}</td><td class="r">${pct(r.quotaStart?.windows?.five_hour?.utilization)}</td>
      <td class="r">${r.verifyTotal != null ? `${r.verifyPassed}/${r.verifyTotal}` : '—'}</td>
      <td class="r">${r.checkScore != null ? `${r.checkScore}/${r.checkTotal}` : '—'}</td><td class="r">${r.score ?? '—'}</td></tr>`;
    }).join('') ||
      '<tr class="empty-row"><td colspan="17">Nenhuma instância no filtro atual.</td></tr>') + '</tbody>';
}
['hSearch', 'hProvider', 'hPeriod', 'hPrompt', 'hCategory', 'hRankBy', 'hQualityAxis', 'hTag', 'hStatus', 'hWinner'].forEach((id) => $('#' + id)?.addEventListener('input', () => {
  if (['hProvider', 'hPeriod', 'hCategory', 'hTag'].includes(id)) refreshArenaLeaderboard();
  renderHistory();
}));
['hTag', 'hStatus', 'hWinner', 'hOnlyErrors'].forEach((id) => $('#' + id)?.addEventListener('change', () => {
  if (id === 'hTag') refreshArenaLeaderboard();
  renderHistory();
}));
$('#csvBtn').onclick = () => {
  if (!historyData) return;
  const cols = ['createdAt', 'runId', 'promptTitle', 'type', 'verifyPassed', 'verifyTotal', 'checkScore', 'checkTotal', 'prompt', 'provider', 'model', 'effort', 'mode', 'status', 'durationMs', 'turns', 'tokensIn', 'cacheRead', 'tokensOut', 'costUsd', 'costEstimate', 'billing', 'quota5hStart', 'quota7dStart', 'score', 'askedQuestion', 'cliVersion'];
  const val = (r, c) => c === 'cacheRead' ? r.usage?.cacheRead : c === 'quota5hStart' ? r.quotaStart?.windows?.five_hour?.utilization : c === 'quota7dStart' ? r.quotaStart?.windows?.seven_day?.utilization : r[c];
  const csv = [cols.join(','), ...filteredRows().map((r) => cols.map((c) => { const v = val(r, c); return v == null ? '' : `"${String(v).replace(/"/g, '""')}"`; }).join(','))].join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
  a.download = `crucible-historico-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  toast('CSV baixado');
};

// ---------------- CHECKLIST ----------------
let checkIdx = 0;
function openChecklist(idx) {
  const list = orderedInstances();
  const ck = currentRun.promptRef?.checklist || [];
  if (!list.length || !ck.length) return;
  checkIdx = (idx + list.length) % list.length;
  const inst = list[checkIdx];
  $('#checkTitle').textContent = `${instTitle(inst)} · ${instSub(inst)} · ${checkIdx + 1} de ${list.length}`;
  const view = viewOf(inst); // a mesma saída principal da miniatura
  const stage = $('#checkStage');
  if (stage.dataset.for !== `${inst.id}|${view?.kind}|${view?.path}`) {
    stage.dataset.for = `${inst.id}|${view?.kind}|${view?.path}`;
    MMOut.renderStage(stage, inst, view, (p) => previewUrl(inst, p), getText(inst), { fmtDateTime });
  }
  const checks = inst.checks || [];
  $('#checkList').innerHTML = '<p class="hint" style="padding: var(--s2)">Marque o que o resultado cumpre. Redimensione a janela e interaja com o preview ao lado.</p>' +
    ck.map((item, k) => `<label class="check-item ${checks[k] ? 'on' : ''}"><input type="checkbox" data-k="${k}" ${checks[k] ? 'checked' : ''}><span>${esc(item)}</span></label>`).join('');
  $('#checkScore').textContent = `${checks.filter(Boolean).length}/${ck.length}`;
  $('#checkModal').classList.remove('hidden');
}
$('#checkList').addEventListener('change', async (e) => {
  if (!e.target.matches('input[data-k]')) return;
  const inst = orderedInstances()[checkIdx];
  const checks = $$('#checkList input[data-k]').map((x) => x.checked);
  e.target.closest('.check-item').classList.toggle('on', e.target.checked);
  $('#checkScore').textContent = `${checks.filter(Boolean).length}/${checks.length}`;
  await api(`/api/runs/${currentRun.id}/${inst.id}/rate`, { method: 'POST', body: { checks } });
});
$('#checkPrev').onclick = () => openChecklist(checkIdx - 1);
$('#checkNext').onclick = () => openChecklist(checkIdx + 1);

// ---------------- MODAIS ----------------
// Preview: uma instância por vez, com seletor da saída exibida (testes, página, imagem, vídeo, tabela…).
// Setas trocam de instância mantendo o mesmo tipo de saída quando a outra instância também tem.
const preview = { inst: null, view: null, width: '100%' };
const previewList = () => orderedInstances().filter((i) => MMOut.viewsOf(i).length);
const viewKey = (v) => (v ? `${v.kind}|${v.path || ''}` : '');
function fillPreviewViews() {
  const views = MMOut.viewsOf(preview.inst);
  $('#previewView').innerHTML = views.map((v) => `<option value="${esc(viewKey(v))}">${esc(v.kind === 'report' ? v.label : `${MMOut.KIND_LABEL[v.kind]} · ${v.label}`)}</option>`).join('');
  $('#previewView').value = viewKey(preview.view);
  $('#previewView').closest('.select')?.classList.toggle('hidden', views.length < 2);
}
function renderPreviewStage() {
  const { inst, view } = preview;
  const isHtml = view?.kind === 'html';
  $('#deviceSeg').classList.toggle('hidden', !isHtml);
  $('#previewNewTab').classList.toggle('hidden', !view?.path);
  if (view?.path) $('#previewNewTab').href = previewUrl(inst, view.path);
  MMOut.renderStage($('#previewStage'), inst, view, (p) => previewUrl(inst, p), getText(inst), { width: preview.width, reverify: hasVerify(), fmtDateTime });
}
function openPreview(inst, view) {
  const list = previewList();
  if (!list.length || !inst) return;
  const views = MMOut.viewsOf(inst);
  preview.inst = inst;
  preview.view = views.find((v) => MMOut.sameView(v, view)) || views.find((v) => v.kind === view?.kind) || viewOf(inst) || views[0];
  const k = list.indexOf(inst);
  $('#previewTitle').textContent = `${instTitle(inst)} · ${instSub(inst)} · ${k + 1} de ${list.length}`;
  fillPreviewViews();
  renderPreviewStage();
  $('#previewModal').classList.remove('hidden');
}
function stepPreview(d) {
  const list = previewList();
  if (!list.length) return;
  const k = list.indexOf(preview.inst);
  openPreview(list[(k + d + list.length) % list.length], preview.view);
}
$('#prevBtn').onclick = () => stepPreview(-1);
$('#nextBtn').onclick = () => stepPreview(1);
$('#previewView').addEventListener('change', (e) => {
  preview.view = MMOut.viewsOf(preview.inst).find((v) => viewKey(v) === e.target.value) || preview.view;
  renderPreviewStage();
});
$$('#deviceSeg button').forEach((b) => b.onclick = () => {
  $$('#deviceSeg button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  preview.width = b.dataset.w;
  const f = $('#previewStage iframe'); if (f) f.style.width = b.dataset.w;
});
$('#previewStage').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-reverify]');
  if (!b || !preview.inst) return;
  b.disabled = true; b.textContent = 'Verificando…';
  try { await api(`/api/runs/${currentRun.id}/${preview.inst.id}/verify`, { method: 'POST' }); }
  catch (err) { b.disabled = false; b.textContent = 'Verificar de novo'; toast(err.message, 'error'); }
});
function openText(title, body, logRef = null) {
  $('#textTitle').textContent = title;
  $('#textBody').textContent = body;
  openLog = logRef;
  $('#textModal').classList.remove('hidden');
  $('#textBody').scrollTop = 1e9;
}
function closeModals() {
  $$('.modal, .dialog-backdrop').forEach((m) => m.classList.add('hidden'));
  // Esvazia os palcos: para vídeo e descarrega a página.
  $('#previewStage').innerHTML = ''; $('#checkStage').innerHTML = ''; delete $('#checkStage').dataset.for;
  preview.inst = null;
  openLog = null;
  $('#timelineBody').innerHTML = ''; $('#diffView').innerHTML = ''; $('#diffFiles').innerHTML = '';
}
$$('[data-close]').forEach((b) => b.onclick = closeModals);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !e.defaultPrevented && !e.target.closest('.select, .combo')) closeModals();
  const tag = e.target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') return;
  if (!$('#previewModal').classList.contains('hidden') && !e.target.closest('.select, .combo, video')) {
    if (e.key === 'ArrowRight') stepPreview(1);
    if (e.key === 'ArrowLeft') stepPreview(-1);
  }
});

// ---------------- EVENTOS AO VIVO ----------------
function connectEvents() {
  const es = new EventSource('/api/events');
  es.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.type === 'instance') {
      if (currentRun?.id === msg.runId) {
        const idx = currentRun.instances.findIndex((i) => i.id === msg.instance.id);
        if (idx >= 0) { currentRun.instances[idx] = msg.instance; updateCard(msg.instance); }
      }
      if (['done', 'error', 'cancelled', 'timeout'].includes(msg.instance.status)) loadHistory();
      if (currentSuite?.runIds?.includes(msg.runId)) refreshSuiteSoon();
    } else if (msg.type === 'folders') {
      loadHistory();
    } else if (msg.type === 'tags') {
      loadHistory();
      if (currentRun) refreshRunQuiet();
      if (currentSuite) refreshSuiteSoon();
    } else if (msg.type === 'presets') {
      loadPresets();
    } else if (msg.type === 'prompts') {
      reloadPromptsData();
    } else if (msg.type === 'runs') {
      loadHistory();
      if (currentRun && (!msg.runId || currentRun.id === msg.runId)) refreshRunQuiet();
      if (currentSuite) refreshSuiteSoon();
    } else if (msg.type === 'run') {
      if (currentRun?.id === msg.runId) {
        if (msg.quota !== undefined) currentRun.quota = msg.quota;
        if (msg.agyQuota !== undefined) currentRun.agyQuota = msg.agyQuota;
        if (msg.probe !== undefined) currentRun.probe = msg.probe;
        if (msg.held !== undefined) currentRun.held = msg.held;
        if (msg.settings !== undefined) currentRun.settings = msg.settings;
        renderCards();
      }
    } else if (msg.type === 'guardrail_alert' && msg.alert) {
      if (!isBlind() && msg.alert.message) {
        toast(msg.alert.message, msg.alert.severity === 'danger' ? 'danger' : 'warning');
      }
      if (currentRun?.id === msg.alert.runId) refreshRunQuiet();
      if (currentSuite?.runIds?.includes(msg.alert.runId)) refreshSuiteSoon();
      loadHistory();
    } else if (msg.type === 'guardrails' && msg.config) {
      if (config) config.guardrails = msg.config;
      updateEstimate();
      if (typeof renderGuardrailsSettings === 'function') renderGuardrailsSettings();
    } else if (msg.type === 'baselines') {
      if (typeof loadBaselines === 'function') loadBaselines();
    } else if (msg.type === 'arena') {
      if (currentRun?.id === msg.runId && runViewMode === 'arena') loadArenaState();
    } else if (msg.type === 'schedules') {
      if (Array.isArray(msg.jobs)) renderSchedulesList(msg.jobs);
      else if (typeof loadSchedules === 'function') loadSchedules();
      if (currentSuite) refreshSuiteSoon();
    } else if (msg.type === 'voice' && msg.status) {
      if (typeof updateVoiceStatus === 'function') updateVoiceStatus(msg.status);
    } else if (msg.type === 'git_repos') {
      if (typeof loadGitRepos === 'function') loadGitRepos();
    } else if (msg.type === 'quota') {
      config.quota[msg.provider] = msg.quota; renderQuotaBox();
    } else if (msg.type === 'models') {
      if (config?.providers?.[msg.provider] && Array.isArray(msg.models) && msg.models.length) {
        config.providers[msg.provider].models = msg.models;
        if (Array.isArray(msg.efforts) && msg.efforts.length) config.providers[msg.provider].efforts = msg.efforts;
        for (const row of $$('#instances .inst-row')) {
          if ($('.f-provider', row)?.value === msg.provider) row._syncModels?.();
        }
      }
    } else if (msg.type === 'reload') {
      api('/api/config').then((c) => {
        config = { ...c, prompts: config.prompts };
        config.quota ||= {};
        store.hydrate(config.settings || {});
        renderQuotaBox();
        loadHistory();
        route();
      }).catch(() => {});
    } else if (msg.type === 'log') {
      (logTails[msg.instanceId] ||= []).push(msg.line);
      if (logTails[msg.instanceId].length > 8) logTails[msg.instanceId].shift();
      if (currentRun?.id === msg.runId) {
        const tail = $(`.icard[data-id="${CSS.escape(msg.instanceId)}"] .tail`);
        if (tail) tail.textContent = logTails[msg.instanceId].join('\n');
      }
      if (openLog && openLog.runId === msg.runId && openLog.instId === msg.instanceId) {
        const b = $('#textBody'); const atEnd = b.scrollTop + b.clientHeight >= b.scrollHeight - 20;
        b.textContent += '\n' + msg.line; if (atEnd) b.scrollTop = 1e9;
      }
    } else if (msg.type === 'remote_status' && msg.remote) {
      handleRemoteStatusPush(msg.remote);
    }
  };
  es.onerror = () => { es.close(); setTimeout(connectEvents, 2000); };
}
setInterval(() => {
  if (currentRun) for (const i of currentRun.instances) if (i.status === 'running' && i.startedAt) {
    const t = $(`.icard[data-id="${CSS.escape(i.id)}"] [data-timer]`);
    if (t) t.textContent = fmtDur(Date.now() - new Date(i.startedAt));
  }
}, 1000);
setInterval(() => config && renderQuotaBox(), 60000);
window.addEventListener('resize', scaleThumbs);
// O gráfico do histórico é desenhado na largura real do painel: redesenha quando a janela muda.
let scatterResize = null;
window.addEventListener('resize', () => { clearTimeout(scatterResize); scatterResize = setTimeout(() => { if (historyData && !$('#historyView').classList.contains('hidden')) renderHistory(); }, 200); });

// ---------------- COMPARTILHAR ----------------
function renderShareList() {
  const shares = currentRun?.shares || [];
  $('#shareList').innerHTML = shares.length ? [...shares].reverse().map((s) => {
    const left = s.expiresAt ? new Date(s.expiresAt) - Date.now() : null;
    const state = s.revoked ? 'Revogado' : left != null && left <= 0 ? 'Expirado' : left == null ? 'Sem validade' : `Expira em ${left >= 86400000 ? Math.ceil(left / 86400000) + ' d' : Math.max(1, Math.ceil(left / 3600000)) + ' h'}`;
    const live = s.url && !s.revoked && !(left != null && left <= 0);
    const act = s.url
      ? `<span class="row">${live ? `<button type="button" class="btn btn-text" data-copy="${esc(s.url)}">Copiar link</button><a class="btn btn-text" href="${esc(s.url)}" target="_blank" rel="noopener">Abrir</a><button type="button" class="btn btn-text danger" data-revoke="${s.id}">Revogar</button>` : ''}${s.voting ? `<button type="button" class="btn btn-text" data-votes="${s.id}">Ver votos</button>` : ''}</span>`
      : `<button type="button" class="btn btn-text" data-open="${esc(s.file || s.folder)}">Mostrar na pasta</button>`;
    return `<li><span>${esc(fmtDateTime(s.createdAt))} · ${s.blind ? 'Cego' : 'Identificado'} · ${s.url ? (s.voting ? 'Link com votação' : 'Link') : 'Zip'}${s.url ? ` · <span class="${live ? '' : 'c3'}">${state}</span>` : ''}</span>${act}</li>`;
  }).join('') : '<li class="c3">Nenhum pacote gerado ainda.</li>';
}
async function refreshRun() { currentRun = await api(`/api/runs/${currentRun.id}`); renderCards(); renderShareList(); }

// O Compartilhar só fica ativo (e metálico) quando todas as instâncias terminaram: nada na fila, rodando,
// verificando, nem o benchmark esperando a vez na suíte (held). Antes disso fica visível, cinza e sem shader.
// enhance() move o botão para dentro das camadas do efeito; o onclick e o id continuam no mesmo elemento.
const SHARE_WAIT_TITLE = 'Disponível quando todas as instâncias terminarem';
function runFinished(run) {
  if (!run || run.held) return false;
  return run.instances.every((i) => !ACTIVE_ST.has(i.status) && i.verify?.status !== 'running');
}
function syncShareBtn() {
  const b = $('#shareBtn');
  if (!b) return;
  const purged = !!currentRun?.workspacePurged;
  const ready = runFinished(currentRun) && !purged;
  b.disabled = !ready;
  if (ready) { b.removeAttribute('aria-disabled'); b.removeAttribute('title'); }
  else { b.setAttribute('aria-disabled', 'true'); b.title = purged ? 'Os arquivos deste workspace foram limpos' : SHARE_WAIT_TITLE; }
  if (ready && !b._metallic) window.CrucibleMetallic?.enhance(b);
  else if (!ready && b._metallic) b._metallic.destroy(); // libera o contexto WebGL e desfaz o wrap
  const diff = $('#diffBtn');
  if (diff) { diff.disabled = purged; diff.title = purged ? 'Os arquivos deste workspace foram limpos' : ''; }
  const purge = $('#purgeWsBtn');
  if (purge) {
    purge.classList.toggle('hidden', !currentRun || purged);
    purge.disabled = !runFinished(currentRun);
  }
}

(function initPurgeWorkspace() {
  const btn = $('#purgeWsBtn');
  if (!btn) return;
  let timer = null;
  const disarm = () => {
    clearTimeout(timer); timer = null;
    delete btn.dataset.armed;
    btn.classList.remove('is-armed');
    btn.dataset.tip = 'Limpar arquivos';
  };
  btn.addEventListener('blur', disarm);
  btn.onclick = async () => {
    if (!currentRun || currentRun.workspacePurged || !runFinished(currentRun)) return;
    if (btn.dataset.armed !== '1') {
      btn.dataset.armed = '1';
      btn.classList.add('is-armed');
      btn.dataset.tip = 'Clique de novo para confirmar';
      toast('Clique de novo para limpar workspaces e logs (métricas e custos continuam salvos)');
      clearTimeout(timer);
      timer = setTimeout(disarm, 4500);
      return;
    }
    disarm();
    btn.disabled = true;
    try {
      await api(`/api/runs/${currentRun.id}/purge-workspace`, { method: 'POST' });
      await refreshRunQuiet();
      loadHistory();
      toast('Arquivos do workspace limpos; métricas preservadas');
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      syncShareBtn();
    }
  };
})();

let cloud = { configured: false };
let settingsReturn = null, reopenShare = null; // benchmark de onde o usuário veio para configurar a Cloudflare
const cloudOk = () => !!cloud.configured;
const via = () => $('input[name="shareVia"]:checked').value;
enhanceSelect($('#shareDays'));
$('#shareList').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-revoke]');
  if (!b || !armConfirm(b, 'Confirmar?')) return;
  b.disabled = true; b.textContent = 'Revogando…';
  try { await api(`/api/runs/${currentRun.id}/shares/${b.dataset.revoke}/revoke`, { method: 'POST' }); $('#shareResult').textContent = 'Link revogado.'; toast('Link revogado'); await refreshRun(); }
  catch (err) { $('#shareResult').innerHTML = `<span class="text-danger">${esc(err.message)}</span>`; b.disabled = false; b.textContent = 'Revogar'; }
});
function syncShareUi() {
  const link = via() === 'link';
  $('#daysField').classList.toggle('hidden', !link || !cloudOk());
  $('#cloudSetup').classList.toggle('hidden', !link || cloudOk());
  $('#cloudWhere').classList.toggle('hidden', !link || !cloudOk());
  $('#shareGo').disabled = link && !cloudOk();
  $('#shareVotingRow').classList.toggle('hidden', !link); // o zip abre offline, sem servidor para guardar votos
  if (cloudOk()) {
    const host = (cloud.baseUrl || '').replace(/^https:\/\//, '');
    $('#cloudWhere').innerHTML = `<span>Publica em <span class="strong-text">${esc(host)}</span>${cloud.accountName ? `, conta ${esc(cloud.accountName)}` : ''}.</span><button type="button" class="btn btn-text" id="cloudChangeBtn">Alterar</button>`;
  }
}
$('#shareBtn').onclick = async () => {
  if (!runFinished(currentRun)) return;
  $('#shareResult').textContent = ''; renderShareList(); $('#shareModal').classList.remove('hidden');
  try { cloud = await api('/api/cloud/status'); } catch { cloud = { configured: false }; }
  syncShareUi();
};
$$('input[name="shareVia"]').forEach((r) => r.onchange = syncShareUi);
// Configurar ou alterar a Cloudflare leva à tela de Configurações, lembrando de qual benchmark o usuário veio.
const goCloudSettings = () => { settingsReturn = currentRun?.id || null; location.hash = '#/settings/connections'; };
$('#cloudGoSettings').onclick = goCloudSettings;
$('#cloudWhere').addEventListener('click', (e) => { if (e.target.closest('#cloudChangeBtn')) goCloudSettings(); });

// ---------------- CONFIGURAÇÕES ----------------
let cfEditing = false;
enhanceSelect($('#cfAccount'));
function renderSettings() {
  const ok = cloudOk(), form = !ok || cfEditing;
  $('#cfConnected').classList.toggle('hidden', form);
  $('#cfForm').classList.toggle('hidden', !form);
  $('#cfCancel').classList.toggle('hidden', !ok);
  // Token salvo: o campo pode ficar vazio para manter o atual.
  $('#cfToken').placeholder = cloud.hasToken ? 'Token salvo. Deixe vazio para manter' : '';
  if (ok) {
    $('#cfSummary').innerHTML = [
      ['Conta', esc(cloud.accountName || cloud.accountId)],
      ['Projeto', esc(cloud.projectName)],
      ['Endereço dos links', `<a href="${esc(cloud.baseUrl)}" target="_blank" rel="noopener">${esc(cloud.baseUrl.replace(/^https:\/\//, ''))}</a>`],
    ].map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
  }
}
function renderPerfPrefs() {
  const prefs = getPrefs();
  const qMode = prefs.quotaDisplayMode === 'used' ? 'used' : 'free';
  $$('#prefQuotaModeSeg button[data-quota-mode]').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.quotaMode === qMode));
  });
  $('#prefQuotaModeSeg')?._mm?.sync?.(false);
  $('#prefPreviewRealtime').checked = prefs.previewRealtime;
  $('#prefPreviewHover').checked = prefs.previewHover;
  $('#prefPreviewHover').disabled = !prefs.previewRealtime;
  $('#prefPreviewHoverRow').classList.toggle('is-disabled', !prefs.previewRealtime);
  $('#prefRunningGlyph').checked = prefs.runningGlyphAnim;
  $('#prefShowExperimental').checked = prefs.showExperimental;
  $('#prefBlindHideTime').checked = !!prefs.blindHideTime;
  $('#prefBlindHideTokens').checked = !!prefs.blindHideTokens;
  $('#prefBlindHideActivity').checked = !!prefs.blindHideActivity;
  $('#prefBlindHideInspect').checked = !!prefs.blindHideInspect;
}
$$('#prefQuotaModeSeg button[data-quota-mode]').forEach((b) => b.onclick = () => {
  setPrefs({ quotaDisplayMode: b.dataset.quotaMode === 'used' ? 'used' : 'free' });
  renderPerfPrefs();
  renderQuotaBox();
  toast('Preferência salva');
});
$('#prefPreviewRealtime').onchange = (e) => { setPrefs({ previewRealtime: e.target.checked }); renderPerfPrefs(); toast('Preferência salva'); };
$('#prefPreviewHover').onchange = (e) => { setPrefs({ previewHover: e.target.checked }); renderPerfPrefs(); toast('Preferência salva'); };
$('#prefRunningGlyph').onchange = (e) => { setPrefs({ runningGlyphAnim: e.target.checked }); renderPerfPrefs(); toast('Preferência salva'); };
$('#prefShowExperimental').onchange = (e) => {
  setPrefs({ showExperimental: e.target.checked }); renderPerfPrefs();
  // Atualiza as listas de CLI das linhas de instância já abertas, mantendo a escolha de cada uma.
  for (const sel of $$('.f-provider')) { const v = sel.value; sel.innerHTML = providerOptions(v); sel.value = v; }
  toast('Preferência salva');
};
for (const [id, key] of [
  ['#prefBlindHideTime', 'blindHideTime'],
  ['#prefBlindHideTokens', 'blindHideTokens'],
  ['#prefBlindHideActivity', 'blindHideActivity'],
  ['#prefBlindHideInspect', 'blindHideInspect'],
]) {
  $(id).onchange = (e) => { setPrefs({ [key]: e.target.checked }); renderPerfPrefs(); toast('Preferência salva'); };
}
const SETTINGS_SECTIONS = ['interface', 'benchmarks', 'connections', 'data', 'system'];
let activeSettingsSection = 'interface';

function setSettingsSection(section, { updateHash = true } = {}) {
  const next = SETTINGS_SECTIONS.includes(section) ? section : 'interface';
  activeSettingsSection = next;
  $$('#settingsView [data-settings-panel]').forEach((el) => {
    el.classList.toggle('hidden', el.dataset.settingsPanel !== next);
  });
  $$('#settingsNav [data-settings-section]').forEach((btn) => {
    const on = btn.dataset.settingsSection === next;
    btn.classList.toggle('active', on);
    if (on) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  });
  if (next === 'interface') {
    requestAnimationFrame(() => {
      renderThemeSeg(true);
      $('#prefQuotaModeSeg')?._mm?.sync?.(true);
    });
  } else if (next === 'connections') {
    requestAnimationFrame(() => $('#remoteRelaySeg')?._mm?.sync?.(true));
  }
  if (updateHash && location.hash !== `#/settings/${next}`) {
    history.replaceState(null, '', `#/settings/${next}`);
  }
  $('#main').scrollTop = 0;
}

$('#settingsNav')?.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-settings-section]');
  if (!btn) return;
  setSettingsSection(btn.dataset.settingsSection, { updateHash: true });
});

async function showSettings(section) {
  const target = section
    ? (SETTINGS_SECTIONS.includes(section) ? section : 'interface')
    : activeSettingsSection;
  showView('settings');
  currentRun = null; markHistory();
  setSettingsSection(target, { updateHash: false });
  renderThemeSeg(true);
  renderPerfPrefs();
  requestAnimationFrame(() => $('#prefQuotaModeSeg')?._mm?.sync?.(true));
  renderPricingSyncStatus();
  loadStorageInfo();
  loadGuardrailsSettings();
  loadBaselines();
  renderUpdatesCard();
  loadRemoteStatus();
  if (typeof loadVoiceStatus === 'function') loadVoiceStatus();
  cfEditing = false; $('#cfResult').textContent = ''; $('#cfToken').value = ''; $('#cfAccountField').classList.add('hidden');
  try { cloud = await api('/api/cloud/status'); } catch { cloud = { configured: false }; }
  $('#cfProject').value = cloud.projectName || 'crucible-shares';
  renderSettings();
}
function renderPricingSyncStatus() {
  const s = config?.pricing?.sync;
  const el = $('#pricingSyncStatus');
  if (!el) return;
  el.textContent = s?.syncedAt
    ? `Última sincronização: ${fmtDateTime(s.syncedAt)} · ${s.count} entradas em cache.`
    : 'Nenhuma sincronização realizada ainda.';
}
$('#pricingSyncBtn').onclick = async () => {
  const b = $('#pricingSyncBtn'); b.disabled = true; b.textContent = 'Atualizando…';
  try {
    const res = await api('/api/pricing/sync', { method: 'POST' });
    config.pricing = res.pricing;
    renderPricingSyncStatus();
    toast(`Preços atualizados (${res.synced?.count || 0} entradas)`);
  } catch (e) { toast(e.message, 'error'); }
  finally { b.disabled = false; b.textContent = 'Atualizar preços agora'; }
};


async function loadStorageInfo() {
  const summary = $('#storageSummary');
  if (!summary) return;
  const isDesk = !!window.crucibleDesktop?.isDesktop;
  $('#storageOpenDirBtn')?.classList.toggle('hidden', !isDesk);
  $('#storageChangeDirBtn')?.classList.toggle('hidden', !isDesk);
  try {
    const st = await api('/api/storage');
    const rows = [
      ['Pasta ativa', `<span class="storage-path">${esc(st.dataDir)}</span>`],
      ['Banco SQLite', `<span class="num">${esc(fmtBytes(st.sizes.db))}</span> · ${st.counts.runs} benchmarks (${st.counts.purgedRuns} com arquivos limpos)`],
      ['Workspaces e logs', `<span class="num">${esc(fmtBytes((st.sizes.workspaces || 0) + (st.sizes.logs || 0)))}</span>`],
      ['Shares, verify e backups', `<span class="num">${esc(fmtBytes((st.sizes.shares || 0) + (st.sizes.verify || 0) + (st.sizes.backups || 0)))}</span>`],
    ];
    if (st.sizes.whisper > 0) {
      rows.push(['Whisper local (voz)', `<span class="num">${esc(fmtBytes(st.sizes.whisper))}</span>`]);
    }
    rows.push(['Total em disco', `<span class="num strong-text">${esc(fmtBytes(st.sizes.total))}</span>`]);
    summary.innerHTML = rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
  } catch (e) {
    summary.innerHTML = `<dt>Erro</dt><dd class="text-danger">${esc(e.message)}</dd>`;
  }
}

$('#storageOpenDirBtn')?.addEventListener('click', () => { window.crucibleDesktop?.openDataDir?.(); });
$('#storageChangeDirBtn')?.addEventListener('click', async () => {
  if (!window.crucibleDesktop?.changeDataDir) return;
  const b = $('#storageChangeDirBtn');
  b.disabled = true; b.textContent = 'Movendo dados…';
  $('#storageResult').textContent = 'Validando integridade e copiando dados para a nova pasta…';
  try {
    const res = await window.crucibleDesktop.changeDataDir();
    if (res?.cancelled) { $('#storageResult').textContent = ''; return; }
    if (res?.error) throw new Error(res.error);
    $('#storageResult').innerHTML = `Pasta alterada para <span class="storage-path">${esc(res.dataDir)}</span>.`;
    toast('Pasta de dados alterada');
    await loadStorageInfo();
  } catch (e) {
    $('#storageResult').innerHTML = `<span class="text-danger">${esc(e.message)}</span>`;
    toast(e.message, 'error');
  } finally {
    b.disabled = false; b.textContent = 'Alterar pasta…';
  }
});

$('#storageBackupBtn')?.addEventListener('click', async () => {
  const b = $('#storageBackupBtn');
  const includeWorkspaces = !!$('#storageBackupIncludeWs')?.checked;
  let destPath;
  if (window.crucibleDesktop?.saveBackupFile) {
    const pick = await window.crucibleDesktop.saveBackupFile(includeWorkspaces);
    if (!pick || pick.cancelled) return;
    destPath = pick.filePath;
  }
  b.disabled = true; b.textContent = 'Exportando…';
  $('#storageResult').textContent = 'Gerando backup consistente…';
  try {
    const res = await api('/api/storage/backup', { method: 'POST', body: { destPath, includeWorkspaces } });
    $('#storageResult').innerHTML = `Backup salvo em <span class="storage-path">${esc(res.path)}</span> (${esc(fmtBytes(res.bytes))}).`;
    toast('Backup exportado');
    loadStorageInfo();
  } catch (e) {
    $('#storageResult').innerHTML = `<span class="text-danger">${esc(e.message)}</span>`;
    toast(e.message, 'error');
  } finally {
    b.disabled = false; b.textContent = 'Exportar backup';
  }
});

$('#storageRestoreBtn')?.addEventListener('click', async () => {
  if (window.crucibleDesktop?.pickBackupFile) {
    const pick = await window.crucibleDesktop.pickBackupFile();
    if (!pick || pick.cancelled || !pick.filePath) return;
    $('#storageRestorePath').value = pick.filePath;
  }
  $('#storageRestoreBox')?.classList.remove('hidden');
  $('#storageMigrateBox')?.classList.add('hidden');
  $('#storageRestorePath')?.focus();
});
$('#storageRestoreCancel')?.addEventListener('click', () => { $('#storageRestoreBox')?.classList.add('hidden'); });
$('#storageRestoreGo')?.addEventListener('click', async () => {
  const sourcePath = ($('#storageRestorePath')?.value || '').trim();
  if (!sourcePath) { toast('Informe o caminho do backup', 'error'); return; }
  const b = $('#storageRestoreGo');
  b.disabled = true; b.textContent = 'Restaurando…';
  $('#storageResult').textContent = 'Verificando integridade e restaurando banco…';
  try {
    const res = await api('/api/storage/restore', { method: 'POST', body: { sourcePath } });
    $('#storageRestoreBox')?.classList.add('hidden');
    $('#storageResult').innerHTML = `Backup restaurado. Snapshot anterior salvo em <span class="storage-path">${esc(res.preRestoreBackup)}</span>.`;
    toast('Backup restaurado');
    await loadStorageInfo();
    loadHistory();
  } catch (e) {
    $('#storageResult').innerHTML = `<span class="text-danger">${esc(e.message)}</span>`;
    toast(e.message, 'error');
  } finally {
    b.disabled = false; b.textContent = 'Confirmar restauração';
  }
});

async function runLegacyMigration(sourceDir) {
  $('#storageResult').textContent = 'Importando dados antigos (somente leitura na origem)…';
  const res = await api('/api/storage/migrate-legacy', { method: 'POST', body: { sourceDir } });
  const imp = res.imported || {};
  const sk = res.skipped || {};
  $('#storageResult').textContent = `Importados: ${imp.runs || 0} benchmarks (${sk.runs || 0} já existiam), ${imp.suites || 0} suítes, ${imp.folders || 0} pastas, ${imp.quotaEntries || 0} leituras de cota.`;
  toast('Importação concluída');
  await loadStorageInfo();
  loadHistory();
}

$('#storageMigrateBtn')?.addEventListener('click', async () => {
  if (window.crucibleDesktop?.pickFolder) {
    const pick = await window.crucibleDesktop.pickFolder('Escolha a pasta antiga do Crucible (com runs/, suites/ ou data/)');
    if (!pick || pick.cancelled || !pick.folderPath) return;
    try { await runLegacyMigration(pick.folderPath); } catch (e) {
      $('#storageResult').innerHTML = `<span class="text-danger">${esc(e.message)}</span>`;
      toast(e.message, 'error');
    }
    return;
  }
  $('#storageMigrateBox')?.classList.remove('hidden');
  $('#storageRestoreBox')?.classList.add('hidden');
  $('#storageMigratePath')?.focus();
});
$('#storageMigrateCancel')?.addEventListener('click', () => { $('#storageMigrateBox')?.classList.add('hidden'); });
$('#storageMigrateGo')?.addEventListener('click', async () => {
  const sourceDir = ($('#storageMigratePath')?.value || '').trim();
  if (!sourceDir) { toast('Informe o caminho da pasta legada', 'error'); return; }
  const b = $('#storageMigrateGo');
  b.disabled = true; b.textContent = 'Importando…';
  try {
    await runLegacyMigration(sourceDir);
    $('#storageMigrateBox')?.classList.add('hidden');
  } catch (e) {
    $('#storageResult').innerHTML = `<span class="text-danger">${esc(e.message)}</span>`;
    toast(e.message, 'error');
  } finally {
    b.disabled = false; b.textContent = 'Importar agora';
  }
});
let currentUpdateState = { status: 'idle' };

function renderReleaseNotesHtml(rawText, { maxItems = 0 } = {}) {
  const txt = String(rawText || '').trim();
  if (!txt) return '<p class="rn-p c3">Nenhuma nota de versão disponível.</p>';
  const inlineMd = (s) => esc(s)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/`([^`]+)`/g, '<code>$1</code>');

  const lines = txt.split(/\r?\n/);
  const out = [];
  let inList = false;
  let inSubList = false;
  let itemsCount = 0;
  let truncated = false;

  const closeLists = () => {
    if (inSubList) { out.push('</ul>'); inSubList = false; }
    if (inList) { out.push('</ul>'); inList = false; }
  };

  for (const raw of lines) {
    const line = raw.replace(/\t/g, '  ');
    const trimmed = line.trim();
    if (!trimmed) {
      closeLists();
      continue;
    }
    const hm = trimmed.match(/^#{1,4}\s+(.+)$/);
    if (hm) {
      if (maxItems > 0 && itemsCount >= maxItems) { truncated = true; break; }
      closeLists();
      out.push(`<h4 class="rn-section">${inlineMd(hm[1])}</h4>`);
      continue;
    }
    const subM = line.match(/^\s{2,}[-*]\s+(.+)$/);
    if (subM) {
      if (maxItems > 0 && itemsCount >= maxItems) { truncated = true; continue; }
      if (!inList) { out.push('<ul class="rn-list">'); inList = true; }
      if (!inSubList) { out.push('<ul class="rn-sublist">'); inSubList = true; }
      out.push(`<li>${inlineMd(subM[1])}</li>`);
      continue;
    }
    const liM = trimmed.match(/^[-*]\s+(.+)$/);
    if (liM) {
      if (maxItems > 0 && itemsCount >= maxItems) { truncated = true; break; }
      if (inSubList) { out.push('</ul>'); inSubList = false; }
      if (!inList) { out.push('<ul class="rn-list">'); inList = true; }
      out.push(`<li>${inlineMd(liM[1])}</li>`);
      itemsCount++;
      continue;
    }
    if (maxItems > 0 && itemsCount >= maxItems) { truncated = true; break; }
    closeLists();
    out.push(`<p class="rn-p">${inlineMd(trimmed)}</p>`);
  }
  closeLists();
  if (truncated) out.push('<p class="rn-p c3">Toque em Ver tudo para ler todas as notas.</p>');
  return out.join('');
}

function activeUpdateNotesContext(st = currentUpdateState) {
  const s = st || {};
  const bi = config?.buildInfo;
  if (['available', 'downloading', 'downloaded'].includes(s.status) && s.releaseNotes) {
    return {
      title: `Novidades da versão ${s.version || ''}`.trim(),
      badge: s.version ? `v${s.version}` : '',
      notes: s.releaseNotes,
      url: s.releaseUrl || null,
      readyToInstall: s.status === 'downloaded',
    };
  }
  if (bi?.releaseNotes) {
    return {
      title: `Novidades da versão instalada${bi.version ? ` (v${bi.version})` : ''}`,
      badge: bi.version ? `v${bi.version}` : '',
      notes: bi.releaseNotes,
      url: bi.version ? `https://github.com/KillanovX/crucible/releases/tag/v${bi.version}` : null,
      readyToInstall: false,
    };
  }
  return null;
}

async function openReleaseNotesModal({ history = false } = {}) {
  const modal = $('#releaseNotesModal');
  if (!modal) return;
  const titleEl = $('#rnModalTitle');
  const verEl = $('#rnModalVersion');
  const bodyEl = $('#rnModalBody');
  const ghEl = $('#rnModalGithub');
  const instEl = $('#rnModalInstallBtn');

  modal.classList.remove('hidden');
  instEl?.classList.add('hidden');
  ghEl?.classList.add('hidden');

  if (!history) {
    const ctx = activeUpdateNotesContext();
    if (titleEl) titleEl.textContent = ctx?.title || 'Notas da versão';
    if (verEl) verEl.textContent = ctx?.badge || '';
    if (bodyEl) bodyEl.innerHTML = renderReleaseNotesHtml(ctx?.notes || '');
    if (ctx?.url && /^https:\/\/github\.com\//.test(ctx.url) && ghEl) {
      ghEl.href = ctx.url;
      ghEl.classList.remove('hidden');
    }
    if (ctx?.readyToInstall) {
      instEl?.classList.remove('hidden');
      if (instEl) instEl.disabled = !!currentUpdateState.installOnIdle;
    }
    return;
  }

  const bi = config?.buildInfo;
  if (titleEl) titleEl.textContent = 'Notas das versões';
  if (verEl) verEl.textContent = bi?.version ? `Atual: v${bi.version}` : '';
  const blocks = [];
  if (currentUpdateState?.releaseNotes && currentUpdateState?.version) {
    blocks.push(
      `<div class="rn-history-item"><div class="rn-history-head"><span class="strong-text">Crucible v${esc(currentUpdateState.version)}</span><span class="t-caption c3">Disponível</span></div><div>${renderReleaseNotesHtml(currentUpdateState.releaseNotes)}</div></div>`
    );
  }
  if (bi?.releaseNotes) {
    blocks.push(
      `<div class="rn-history-item"><div class="rn-history-head"><span class="strong-text">Crucible v${esc(bi.version || '')}</span><span class="t-caption c3">Instalada</span></div><div>${renderReleaseNotesHtml(bi.releaseNotes)}</div></div>`
    );
  }
  if (bodyEl) bodyEl.innerHTML = (blocks.length ? blocks.join('') : '') + '<p class="t-small c3">Buscando histórico de versões no GitHub…</p>';

  let list = [];
  try {
    list = (await window.crucibleDesktop?.updates?.getHistory?.()) || [];
  } catch {}
  if (!bodyEl || modal.classList.contains('hidden')) return;

  const seenVersions = new Set();
  const historyCards = [];
  if (currentUpdateState?.releaseNotes && currentUpdateState?.version) {
    seenVersions.add(currentUpdateState.version);
    historyCards.push(
      `<div class="rn-history-item"><div class="rn-history-head"><span class="strong-text">Crucible v${esc(currentUpdateState.version)}</span><span class="t-caption c3">Disponível</span></div><div>${renderReleaseNotesHtml(currentUpdateState.releaseNotes)}</div></div>`
    );
  }
  if (bi?.releaseNotes && bi?.version) {
    seenVersions.add(bi.version);
    historyCards.push(
      `<div class="rn-history-item"><div class="rn-history-head"><span class="strong-text">Crucible v${esc(bi.version)}</span><span class="t-caption c3">Instalada</span></div><div>${renderReleaseNotesHtml(bi.releaseNotes)}</div></div>`
    );
  }
  for (const rel of list) {
    if (!rel || (rel.version && seenVersions.has(rel.version))) continue;
    if (rel.version) seenVersions.add(rel.version);
    const dt = rel.publishedAt ? fmtDateTime(rel.publishedAt) : '';
    const linkHtml = rel.htmlUrl && /^https:\/\/github\.com\//.test(rel.htmlUrl)
      ? `<div><a class="btn btn-text" href="${esc(rel.htmlUrl)}" target="_blank" rel="noopener">Ver no GitHub</a></div>`
      : '';
    historyCards.push(
      `<div class="rn-history-item"><div class="rn-history-head"><span class="strong-text">${esc(rel.name || rel.tagName || '')}</span><span class="t-caption c3">${esc(dt)}</span></div><div>${renderReleaseNotesHtml(rel.notes || '')}</div>${linkHtml}</div>`
    );
  }
  bodyEl.innerHTML = historyCards.length
    ? historyCards.join('')
    : '<p class="t-small c3">Nenhuma nota de versão encontrada no momento.</p>';
}

function renderUpdateState(st) {
  currentUpdateState = st || { status: 'idle' };
  const isDesk = !!window.crucibleDesktop?.isDesktop;
  const panel = $('#updatesPanel');
  const webPanel = $('#updatesWebPanel');
  const banner = $('#updateBanner');
  if (!isDesk) {
    panel?.classList.add('hidden');
    webPanel?.classList.remove('hidden');
    banner?.classList.add('hidden');
    const verEl = $('#updatesWebVersion');
    if (verEl) {
      const bi = config?.buildInfo;
      verEl.textContent = bi?.version ? `v${bi.version}` : 'Modo web';
    }
    return;
  }
  panel?.classList.remove('hidden');
  webPanel?.classList.add('hidden');

  const bi = config?.buildInfo;
  if ($('#updateVersionBadge')) {
    const ver = bi?.version ? `v${bi.version}` : 'desktop';
    const sha = bi?.shortSha ? ` · ${bi.shortSha}` : '';
    $('#updateVersionBadge').textContent = `${ver}${sha}`;
  }
  if ($('#updateBuildMeta')) {
    $('#updateBuildMeta').textContent = bi?.builtAt
      ? `Compilado em ${fmtDateTime(bi.builtAt)}${bi.commitMessage ? ` — ${bi.commitMessage}` : ''}`
      : '';
  }
  if ($('#prefAutoUpdate')) {
    $('#prefAutoUpdate').checked = store.get('desktop.updates.autoCheck', true) !== false;
  }

  const s = currentUpdateState;
  const statusEl = $('#updateStatusText');
  if (statusEl) {
    let text = s.message || '';
    if (!text) {
      if (s.status === 'idle') text = 'Pronto para verificar atualizações.';
      else if (s.status === 'checking') text = 'Verificando atualizações…';
      else if (s.status === 'up-to-date') text = 'Você já está na versão mais recente.';
      else if (s.status === 'available') text = `Nova versão ${s.version || ''} disponível.`.trim();
      else if (s.status === 'downloading') text = `Baixando atualização (${s.progress ?? 0}%)…`;
      else if (s.status === 'downloaded') text = `Versão ${s.version || ''} baixada e pronta para instalar.`.trim();
      else if (s.status === 'dev') text = 'Modo desenvolvimento: verificações reais acontecem apenas na versão instalada.';
    }
    if (s.installOnIdle && s.status === 'downloaded') {
      text = `Versão ${s.version || ''} aguardando o término dos benchmarks em andamento para reiniciar e instalar.`.trim();
    }
    statusEl.textContent = text;
    statusEl.classList.toggle('text-danger', s.status === 'error');
  }

  const notesBox = $('#updateNotesBox');
  const notesCtx = activeUpdateNotesContext(s);
  if (notesBox) {
    notesBox.classList.toggle('hidden', !notesCtx);
    if (notesCtx) {
      if ($('#updateNotesTitle')) $('#updateNotesTitle').textContent = notesCtx.title;
      if ($('#updateNotesPreview')) $('#updateNotesPreview').innerHTML = renderReleaseNotesHtml(notesCtx.notes, { maxItems: 5 });
    }
  }

  const prog = $('#updateProgressBar');
  const fill = $('#updateProgressFill');
  const showProg = s.status === 'downloading' || (s.status === 'available' && s.progress != null);
  prog?.classList.toggle('hidden', !showProg);
  if (fill) fill.style.width = `${Math.max(0, Math.min(100, Number(s.progress) || 0))}%`;

  const chkBtn = $('#updateCheckBtn');
  if (chkBtn) chkBtn.disabled = s.status === 'checking' || s.status === 'downloading';

  const ready = s.status === 'downloaded';
  const instBtn = $('#updateInstallBtn');
  const cancelDeferBtn = $('#updateCancelDeferBtn');
  instBtn?.classList.toggle('hidden', !ready);
  if (instBtn) instBtn.textContent = s.installOnIdle ? 'Tentar reiniciar agora' : 'Reiniciar e atualizar';
  cancelDeferBtn?.classList.toggle('hidden', !(ready && s.installOnIdle));

  if (banner) {
    banner.classList.toggle('hidden', !ready);
    if (ready) {
      $('#updateBannerLabel').textContent = s.installOnIdle ? 'Atualização agendada' : `Versão ${s.version || ''} pronta`;
      $('#updateBannerSub').textContent = s.installOnIdle ? 'Instala ao terminar' : 'Clique para atualizar';
      $('#updateBannerBtn').textContent = s.installOnIdle ? 'Aguardando' : 'Atualizar';
      $('#updateBannerBtn').disabled = !!s.installOnIdle;
      $('#updateBannerNotesBtn')?.classList.toggle('hidden', !s.releaseNotes);
    }
  }
}

async function renderUpdatesCard() {
  if (!window.crucibleDesktop?.isDesktop) {
    renderUpdateState({ status: 'idle' });
    return;
  }
  try {
    const st = await window.crucibleDesktop.updates.getState();
    renderUpdateState(st);
  } catch {}
}

async function triggerUpdateInstall() {
  if (!window.crucibleDesktop?.updates) return;
  const res = await window.crucibleDesktop.updates.installNow();
  if (res?.deferred) {
    toast('Há benchmark rodando: a atualização será instalada automaticamente quando terminar');
  } else if (res && res.ok === false && res.error) {
    toast(res.error, 'error');
  }
  await renderUpdatesCard();
}

$('#prefAutoUpdate')?.addEventListener('change', (e) => {
  store.set('desktop.updates.autoCheck', e.target.checked);
  toast('Preferência salva');
});
$('#updateCheckBtn')?.addEventListener('click', async () => {
  const b = $('#updateCheckBtn');
  b.disabled = true;
  try {
    const st = await window.crucibleDesktop?.updates?.checkNow();
    renderUpdateState(st);
  } finally {
    b.disabled = false;
  }
});
$('#updateInstallBtn')?.addEventListener('click', triggerUpdateInstall);
$('#updateBannerBtn')?.addEventListener('click', triggerUpdateInstall);
$('#updateBanner')?.addEventListener('click', (e) => {
  if (e.target.closest('button')) return;
  location.hash = '#/settings/system';
});
$('#updateNotesExpandBtn')?.addEventListener('click', () => openReleaseNotesModal({ history: false }));
$('#updateBannerNotesBtn')?.addEventListener('click', () => openReleaseNotesModal({ history: false }));
$('#updateHistoryBtn')?.addEventListener('click', () => openReleaseNotesModal({ history: true }));
$('#rnModalInstallBtn')?.addEventListener('click', () => {
  $('#releaseNotesModal')?.classList.add('hidden');
  triggerUpdateInstall();
});
$('#updateCancelDeferBtn')?.addEventListener('click', async () => {
  const st = await window.crucibleDesktop?.updates?.setInstallOnIdle(false);
  renderUpdateState(st);
  toast('Instalação automática cancelada');
});

$('#cfChange').onclick = () => { cfEditing = true; $('#cfResult').textContent = ''; renderSettings(); $('#cfToken').focus(); };
$('#cfCancel').onclick = () => { cfEditing = false; $('#cfResult').textContent = ''; $('#cfAccountField').classList.add('hidden'); renderSettings(); };
$('#cfDisconnect').onclick = async () => {
  const btn = $('#cfDisconnect');
  if (!armConfirm(btn, 'Confirmar desconexão?')) return;
  try { cloud = await api('/api/cloud/reset', { method: 'POST' }); $('#cfResult').textContent = 'Cloudflare desconectada.'; toast('Cloudflare desconectada'); }
  catch (e) { $('#cfResult').innerHTML = `<span class="text-danger">${esc(e.message)}</span>`; }
  renderSettings();
};
$('#cfConnect').onclick = async () => {
  const b = $('#cfConnect'); b.disabled = true; b.textContent = 'Conectando…';
  $('#cfResult').textContent = 'Criando o projeto e publicando na sua conta. Pode levar um minuto.';
  const accountShown = !$('#cfAccountField').classList.contains('hidden');
  try {
    cloud = await api('/api/cloud/config', { method: 'POST', body: {
      apiToken: $('#cfToken').value.trim() || undefined,
      accountId: accountShown ? $('#cfAccount').value : undefined,
      projectName: $('#cfProject').value.trim(),
    } });
    cfEditing = false; $('#cfToken').value = ''; $('#cfAccountField').classList.add('hidden');
    $('#cfResult').innerHTML = 'Cloudflare conectada.' + (settingsReturn ? ' <button type="button" class="btn btn-text" id="cfBack">Voltar ao benchmark</button>' : '');
  } catch (e) {
    if (e.status === 409 && e.data?.accounts?.length) {
      // Token com várias contas: o servidor já guardou o token, falta escolher a conta.
      $('#cfAccount').innerHTML = e.data.accounts.map((a) => `<option value="${esc(a.id)}">${esc(a.name)}</option>`).join('');
      $('#cfAccountField').classList.remove('hidden'); cloud.hasToken = true; $('#cfToken').value = '';
      $('#cfResult').textContent = 'Escolha a conta e conecte de novo.';
    } else $('#cfResult').innerHTML = `<span class="text-danger">${esc(e.message)}</span>`;
  } finally { b.disabled = false; b.textContent = 'Conectar Cloudflare'; renderSettings(); }
};
$('#cfResult').addEventListener('click', (e) => {
  if (!e.target.closest('#cfBack')) return;
  reopenShare = settingsReturn; location.hash = `#/run/${encodeURIComponent(settingsReturn)}`;
});
document.addEventListener('click', (e) => { const b = e.target.closest('[data-copy]'); if (b) { navigator.clipboard?.writeText(b.dataset.copy); b.textContent = 'Copiado'; toast('Link copiado'); setTimeout(() => (b.textContent = 'Copiar link'), 1500); } });
$$('[data-dialog-close]').forEach((b) => b.onclick = () => b.closest('.dialog-backdrop')?.classList.add('hidden'));
$$('input[name="shareType"]').forEach((r) => r.onchange = () => { const open = $('input[name="shareType"]:checked').value === 'open'; $('#shareLogs').disabled = !open; if (!open) $('#shareLogs').checked = false; });
$('#shareGo').onclick = async () => {
  const btn = $('#shareGo'); btn.disabled = true; btn.textContent = 'Gerando…';
  try {
    const s = await api(`/api/runs/${currentRun.id}/share`, { method: 'POST', body: { blind: $('input[name="shareType"]:checked').value === 'blind', includeLogs: $('#shareLogs').checked, publish: via() === 'link', voting: via() === 'link' && $('#shareVoting').checked, days: Number($('#shareDays').value) } });
    await refreshRun();
    if (s.url) {
      $('#shareResult').innerHTML = `Link gerado<button type="button" class="share-link" data-copy-link="${esc(s.url)}"><span class="url">${esc(s.url)}</span><span class="note">Clique para copiar</span></button>`;
      navigator.clipboard?.writeText(s.url).then(() => { const n = $('#shareResult .note'); if (n) n.textContent = 'Copiado'; }).catch(() => {});
    }
    else { $('#shareResult').innerHTML = `Pacote criado: <span class="num">${esc(s.file || s.folder)}</span>`; api('/api/shares/open', { method: 'POST', body: { name: s.file || s.folder } }); }
  } catch (e) { $('#shareResult').innerHTML = `<span class="text-danger">${esc(e.message)}</span>`; }
  finally { btn.disabled = false; btn.textContent = 'Gerar pacote'; }
};
$('#shareResult').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-copy-link]'); if (!b) return;
  const n = b.querySelector('.note');
  try { await navigator.clipboard.writeText(b.dataset.copyLink); n.textContent = 'Copiado'; toast('Link copiado'); } catch { n.textContent = 'Não foi possível copiar. Selecione e copie manualmente.'; }
});
$('#shareList').addEventListener('click', (e) => { const b = e.target.closest('[data-open]'); if (b) api('/api/shares/open', { method: 'POST', body: { name: b.dataset.open } }); });
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    $('#shareModal').classList.add('hidden');
    closeRemotePairModal(false);
  }
});

// ---------------- ACESSO REMOTO E APP MOBILE ----------------
let remoteState = null;
let remoteCfEditing = false;
let remotePairTimer = null;
let remotePairOfferId = null;

enhanceSelect($('#remoteKeepAwake'));
enhanceSelect($('#remoteCfAccount'));
enhanceSelect($('#remotePairLanSelect'));

function relayStateText(st) {
  if (!st || !st.enabled || !st.relayUrl) return 'Desativado';
  if (st.relayState === 'connected') return 'Conectado';
  if (st.relayState === 'connecting') return 'Conectando…';
  if (st.relayState === 'error') return st.relayError ? `Erro: ${st.relayError}` : 'Erro ao conectar';
  return 'Desativado';
}

function handleRemoteStatusPush(next) {
  const prevCount = remoteState?.devices?.length || 0;
  const hadOffer = !!remotePairOfferId && !$('#remotePairModal')?.classList.contains('hidden');
  remoteState = next;
  if (hadOffer && !next.activeOffer && (next.devices?.length || 0) > prevCount) {
    closeRemotePairModal(false);
    toast('Celular pareado com sucesso');
  }
  if (!$('#settingsView')?.classList.contains('hidden')) renderRemoteSettings();
}

async function loadRemoteStatus() {
  try {
    remoteState = await api('/api/remote/status');
  } catch {
    remoteState = { enabled: false, devices: [] };
  }
  renderRemoteSettings();
}

function renderRemoteSettings() {
  const st = remoteState;
  if (!st || !$('#remotePanel')) return;

  const isDesk = !!window.crucibleDesktop?.isDesktop;
  $('#remoteKeepAwakeField')?.classList.toggle('hidden', !isDesk);

  const head = $('#remoteHeadStatus');
  if (head) {
    if (!st.enabled) head.textContent = 'Desativado';
    else {
      const parts = [];
      if (st.lanListening) parts.push('LAN');
      if (st.relayUrl) parts.push(st.relayState === 'connected' ? 'Relay conectado' : 'Relay');
      if (st.connectedCount > 0) parts.push(`${st.connectedCount} online`);
      head.textContent = parts.join(' · ') || 'Ativo';
    }
  }

  $('#remoteEnabled').checked = !!st.enabled;
  $('#remoteBody')?.classList.toggle('hidden', !st.enabled);
  if (!st.enabled) return;

  if (document.activeElement !== $('#remoteMachineName')) {
    $('#remoteMachineName').value = st.machineName || '';
  }
  if ($('#remoteKeepAwake')) $('#remoteKeepAwake').value = st.keepAwake || 'always';

  const mode = st.relayMode || 'none';
  for (const b of $$('#remoteRelaySeg button')) {
    b.setAttribute('aria-pressed', String(b.dataset.relayMode === mode));
  }
  const modeHints = {
    none: 'Funciona no Wi-Fi de casa e via Tailscale sem precisar de relay na nuvem.',
    cloudflare: 'Publica um Worker com Durable Object SQLite na sua própria conta gratuita da Cloudflare.',
    custom: 'Conecta a qualquer URL de Crucible Relay (Cloudflare Worker ou node lib/relay-server.js).',
  };
  if ($('#remoteRelayModeHint')) $('#remoteRelayModeHint').textContent = modeHints[mode] || '';

  $('#remoteCfBox')?.classList.toggle('hidden', mode !== 'cloudflare');
  $('#remoteCustomBox')?.classList.toggle('hidden', mode !== 'custom');

  const cfRel = st.cloudflareRelay || {};
  const showCfForm = !cfRel.deployed || remoteCfEditing;
  $('#remoteCfDeployed')?.classList.toggle('hidden', showCfForm);
  $('#remoteCfForm')?.classList.toggle('hidden', !showCfForm);
  $('#remoteCfCancelBtn')?.classList.toggle('hidden', !cfRel.deployed);
  if ($('#remoteCfWorker') && document.activeElement !== $('#remoteCfWorker')) {
    $('#remoteCfWorker').value = cfRel.workerName || 'crucible-relay';
  }
  if (cfRel.deployed && $('#remoteCfSummary')) {
    $('#remoteCfSummary').innerHTML = [
      ['Conta', esc(cfRel.accountName || cfRel.accountId || '—')],
      ['Worker', esc(cfRel.workerName || 'crucible-relay')],
      ['Endereço', `<span class="num">${esc(cfRel.relayUrl || '')}</span>`],
    ].map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
  }
  if ($('#remoteCustomUrl') && document.activeElement !== $('#remoteCustomUrl')) {
    $('#remoteCustomUrl').value = st.customRelayUrl || '';
  }

  const lanList = (st.lanAddresses || []).filter((a) => a.url);
  const lanText = st.lanListening
    ? (lanList.length ? lanList.map((a) => `${esc(a.label)}: <span class="num">${esc(a.url)}</span>`).join('<br>') : `<span class="num">Porta ${esc(st.lanPort)}</span>`)
    : (st.lanError ? `<span class="text-danger">${esc(st.lanError)}</span>` : 'Inativo');
  const relayCls = st.relayState === 'error' ? 'text-danger' : (st.relayState === 'connected' ? 'strong-text' : 'c2');

  $('#remoteSummary').innerHTML = [
    ['Rede local', lanText],
    ['Relay (5G)', `<span class="${relayCls}">${esc(relayStateText(st))}</span>${st.relayUrl ? `<br><span class="t-caption c3 num">${esc(st.relayUrl)}</span>` : ''}`],
    ['Criptografia', 'AES-256-GCM ponta a ponta (chave fica só no PC e no celular)'],
  ].map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');

  const ul = $('#remoteDevicesList');
  if (ul) {
    const devs = st.devices || [];
    if (!devs.length) {
      ul.innerHTML = '<li class="t-small c3">Nenhum celular pareado ainda. Toque em Parear celular para gerar um QR code.</li>';
    } else {
      ul.innerHTML = devs.map((d) => {
        const subParts = [];
        if (d.model && d.model !== d.name) subParts.push(d.model);
        if (d.online) subParts.push(d.activeTransport === 'lan' ? 'Conectado via Wi-Fi local' : 'Conectado via relay');
        else if (d.lastSeenAt) subParts.push(`Visto em ${fmtDateTime(d.lastSeenAt)}`);
        else subParts.push('Offline');
        return `<li class="remote-device-row">
          <div class="remote-device-meta">
            <span class="remote-device-name">${esc(d.name)}</span>
            <span class="remote-device-sub">${esc(subParts.join(' · '))}</span>
          </div>
          <button type="button" class="btn btn-text danger" data-revoke-device="${esc(d.id)}">Revogar</button>
        </li>`;
      }).join('');
    }
  }
}

$('#remoteEnabled')?.addEventListener('change', async (e) => {
  const on = e.target.checked;
  $('#remoteResult').textContent = '';
  try {
    remoteState = await api('/api/remote/config', { method: 'POST', body: { enabled: on } });
    renderRemoteSettings();
    toast(on ? 'Acesso remoto ativado' : 'Acesso remoto desativado');
  } catch (err) {
    e.target.checked = !on;
    $('#remoteResult').innerHTML = `<span class="text-danger">${esc(err.message)}</span>`;
  }
});

$('#remoteSaveNameBtn')?.addEventListener('click', async () => {
  const name = ($('#remoteMachineName')?.value || '').trim();
  try {
    remoteState = await api('/api/remote/config', { method: 'POST', body: { machineName: name } });
    renderRemoteSettings();
    toast('Nome do computador salvo');
  } catch (err) {
    toast(err.message, 'error');
  }
});

$('#remoteKeepAwake')?.addEventListener('change', async (e) => {
  try {
    remoteState = await api('/api/remote/config', { method: 'POST', body: { keepAwake: e.target.value } });
    renderRemoteSettings();
    toast('Preferência de energia salva');
  } catch (err) {
    toast(err.message, 'error');
  }
});

$('#remoteRelaySeg')?.addEventListener('click', async (e) => {
  const btn = e.target.closest('button[data-relay-mode]');
  if (!btn) return;
  const mode = btn.dataset.relayMode;
  $('#remoteResult').textContent = '';
  remoteCfEditing = false;
  try {
    remoteState = await api('/api/remote/config', { method: 'POST', body: { relayMode: mode } });
    renderRemoteSettings();
  } catch (err) {
    $('#remoteResult').innerHTML = `<span class="text-danger">${esc(err.message)}</span>`;
  }
});

$('#remoteCfRedeployBtn')?.addEventListener('click', () => {
  remoteCfEditing = true;
  $('#remoteResult').textContent = '';
  renderRemoteSettings();
});
$('#remoteCfCancelBtn')?.addEventListener('click', () => {
  remoteCfEditing = false;
  $('#remoteCfAccountField')?.classList.add('hidden');
  renderRemoteSettings();
});
$('#remoteCfResetBtn')?.addEventListener('click', async () => {
  const btn = $('#remoteCfResetBtn');
  if (!armConfirm(btn, 'Confirmar remoção?')) return;
  try {
    remoteState = await api('/api/remote/relay/reset', { method: 'POST' });
    remoteCfEditing = false;
    renderRemoteSettings();
    toast('Relay da Cloudflare removido');
  } catch (err) {
    $('#remoteResult').innerHTML = `<span class="text-danger">${esc(err.message)}</span>`;
  }
});

$('#remoteCfDeployBtn')?.addEventListener('click', async () => {
  const btn = $('#remoteCfDeployBtn');
  btn.disabled = true;
  btn.textContent = 'Publicando…';
  $('#remoteResult').textContent = 'Publicando Worker e Durable Object SQLite na sua conta Cloudflare. Pode levar um minuto.';
  const accountShown = !$('#remoteCfAccountField')?.classList.contains('hidden');
  try {
    remoteState = await api('/api/remote/relay/deploy', {
      method: 'POST',
      body: {
        apiToken: $('#remoteCfToken').value.trim() || undefined,
        accountId: accountShown ? $('#remoteCfAccount').value : undefined,
        workerName: $('#remoteCfWorker').value.trim() || 'crucible-relay',
      },
    });
    remoteCfEditing = false;
    $('#remoteCfToken').value = '';
    $('#remoteCfAccountField')?.classList.add('hidden');
    $('#remoteResult').textContent = 'Relay publicado e conectado na sua conta Cloudflare.';
    toast('Relay Cloudflare pronto');
    renderRemoteSettings();
  } catch (err) {
    if (err.status === 409 && err.data?.accounts?.length) {
      $('#remoteCfAccount').innerHTML = err.data.accounts.map((a) => `<option value="${esc(a.id)}">${esc(a.name)}</option>`).join('');
      $('#remoteCfAccountField')?.classList.remove('hidden');
      $('#remoteCfToken').value = '';
      $('#remoteResult').textContent = 'Escolha a conta e clique em Publicar relay novamente.';
    } else {
      $('#remoteResult').innerHTML = `<span class="text-danger">${esc(err.message)}</span>`;
    }
  } finally {
    btn.disabled = false;
    btn.textContent = 'Publicar relay';
  }
});

$('#remoteCustomTestBtn')?.addEventListener('click', async () => {
  const url = ($('#remoteCustomUrl')?.value || '').trim();
  const btn = $('#remoteCustomTestBtn');
  btn.disabled = true;
  btn.textContent = 'Testando…';
  try {
    const r = await api('/api/remote/relay/test', { method: 'POST', body: { url } });
    $('#remoteResult').textContent = `Relay compatível respondendo em ${r.url} (v${r.version}).`;
    toast('Relay acessível');
  } catch (err) {
    $('#remoteResult').innerHTML = `<span class="text-danger">${esc(err.message)}</span>`;
  } finally {
    btn.disabled = false;
    btn.textContent = 'Testar relay';
  }
});

$('#remoteCustomSaveBtn')?.addEventListener('click', async () => {
  const url = ($('#remoteCustomUrl')?.value || '').trim();
  try {
    remoteState = await api('/api/remote/config', { method: 'POST', body: { relayMode: 'custom', customRelayUrl: url } });
    renderRemoteSettings();
    $('#remoteResult').textContent = url ? 'Endereço de relay salvo.' : 'Relay personalizado limpo.';
    toast('Relay salvo');
  } catch (err) {
    $('#remoteResult').innerHTML = `<span class="text-danger">${esc(err.message)}</span>`;
  }
});

$('#remoteDevicesList')?.addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-revoke-device]');
  if (!btn) return;
  if (!armConfirm(btn, 'Confirmar revogação?')) return;
  try {
    remoteState = await api(`/api/remote/devices/${encodeURIComponent(btn.dataset.revokeDevice)}/revoke`, { method: 'POST' });
    renderRemoteSettings();
    toast('Acesso do dispositivo revogado');
  } catch (err) {
    toast(err.message, 'error');
  }
});

function closeRemotePairModal(cancelOnServer = true) {
  if (remotePairTimer) { clearInterval(remotePairTimer); remotePairTimer = null; }
  remotePairOfferId = null;
  $('#remotePairModal')?.classList.add('hidden');
  if (cancelOnServer) api('/api/remote/pair/cancel', { method: 'POST' }).catch(() => {});
}

function updatePairExpiryLabel(expiresAt) {
  const el = $('#remotePairExpiry');
  if (!el) return;
  const leftSec = Math.max(0, Math.round((expiresAt - Date.now()) / 1000));
  if (leftSec <= 0) {
    el.textContent = 'Código expirado. Gere um novo código.';
    if (remotePairTimer) { clearInterval(remotePairTimer); remotePairTimer = null; }
    return;
  }
  const m = Math.floor(leftSec / 60);
  const s = leftSec % 60;
  el.textContent = `Expira em ${m}m${String(s).padStart(2, '0')}s`;
}

async function openRemotePairModal(lanAddress = '') {
  const lanList = remoteState?.lanAddresses || [];
  const lanField = $('#remotePairLanField');
  const lanSel = $('#remotePairLanSelect');
  if (lanField && lanSel) {
    lanField.classList.toggle('hidden', lanList.length <= 1);
    if (lanList.length > 0) {
      lanSel.innerHTML = lanList.map((a) => `<option value="${esc(a.address)}">${esc(`${a.label} — ${a.address}`)}</option>`).join('');
      if (lanAddress) lanSel.value = lanAddress;
      else if (remoteState?.preferredLanAddress) lanSel.value = remoteState.preferredLanAddress;
    }
  }

  try {
    const offer = await api('/api/remote/pair', {
      method: 'POST',
      body: { lanAddress: lanAddress || (lanList.length > 1 ? lanSel?.value : '') },
    });
    remotePairOfferId = offer.offerId;
    $('#remoteQrBox').innerHTML = offer.qrSvg;
    $('#remotePairCode').value = offer.uri;
    const paths = [];
    if (offer.lanUrls?.length) paths.push(`LAN (${offer.lanUrls.length})`);
    if (offer.relayUrl) paths.push('Relay 5G');
    $('#remotePairPathInfo').textContent = paths.length ? `Caminhos incluídos: ${paths.join(' + ')}` : '';
    $('#remotePairModal').classList.remove('hidden');
    updatePairExpiryLabel(offer.expiresAt);
    if (remotePairTimer) clearInterval(remotePairTimer);
    remotePairTimer = setInterval(() => updatePairExpiryLabel(offer.expiresAt), 1000);
  } catch (err) {
    $('#remoteResult').innerHTML = `<span class="text-danger">${esc(err.message)}</span>`;
    toast(err.message, 'error');
  }
}

$('#remotePairBtn')?.addEventListener('click', () => openRemotePairModal());
$('#remotePairClose')?.addEventListener('click', () => closeRemotePairModal(true));
$('#remotePairRegenBtn')?.addEventListener('click', () => openRemotePairModal($('#remotePairLanSelect')?.value || ''));
$('#remotePairLanSelect')?.addEventListener('change', (e) => {
  api('/api/remote/config', { method: 'POST', body: { preferredLanAddress: e.target.value } }).catch(() => {});
  openRemotePairModal(e.target.value);
});
$('#remotePairCopyBtn')?.addEventListener('click', async () => {
  const code = $('#remotePairCode')?.value || '';
  if (!code) return;
  try {
    await navigator.clipboard.writeText(code);
    toast('Código de pareamento copiado');
  } catch {
    $('#remotePairCode')?.select();
    toast('Selecione e copie o código manualmente', 'error');
  }
});

// ---------------- LINHA DO TEMPO ----------------
// Cada chamada de ferramenta com início, fim e categoria (leitura, escrita, shell...). O tempo "do modelo" é o que sobra fora das ferramentas.
const CAT_LABEL = { leitura: 'Leitura', escrita: 'Escrita', shell: 'Shell', web: 'Web', subagente: 'Subagente', planejamento: 'Planejamento', skill: 'Skill', outras: 'Outras' };
async function openTimeline(inst) {
  $('#timelineTitle').textContent = `Linha do tempo · ${instTitle(inst)}`;
  $('#timelineBody').innerHTML = '<p class="hint">Carregando…</p>';
  $('#timelineModal').classList.remove('hidden');
  let data;
  try { data = await api(`/api/runs/${currentRun.id}/${inst.id}/timeline`); } catch (e) { $('#timelineBody').innerHTML = `<p class="error">${esc(e.message)}</p>`; return; }
  const ev = data.events, sm = data.summary;
  if (!ev?.length || !sm) { $('#timelineBody').innerHTML = '<p class="hint">Sem linha do tempo: a instância rodou antes desta versão do ModelMark ou ainda não chamou nenhuma ferramenta.</p>'; return; }
  const total = sm.totalMs || 1;
  const cats = Object.entries(sm.byCat).sort((a, b) => b[1].ms - a[1].ms || b[1].n - a[1].n);
  const t0 = ev[0].t;
  const ends = new Map(ev.filter((e) => e.ev === 'end').map((e) => [e.id, e]));
  const multi = ev.some((e) => e.turn > 0);
  const rows = ev.filter((e) => e.ev === 'start' || e.ev === 'tool' || e.ev === 'text' || e.ev === 'turn-start').map((e) => {
    if (e.ev === 'turn-start') return multi ? `<tr><td class="r">${fmtClock(e.t - t0)}</td><td class="strong" colspan="4">Turno ${e.turn + 1}</td></tr>` : '';
    if (e.ev === 'text') return `<tr class="tl-ev"><td class="r">${fmtClock(e.t - t0)}</td><td class="c3">Modelo</td><td class="c2">mensagem</td><td class="detail" title="${esc(e.detail)}">${esc(e.detail)}</td><td class="r">—</td></tr>`;
    const end = e.ev === 'start' ? ends.get(e.id) : null;
    const dur = end ? end.t - e.t : null;
    return `<tr class="tl-ev"><td class="r">${fmtClock(e.t - t0)}</td><td>${CAT_LABEL[e.cat] || esc(e.cat)}</td><td>${esc(e.name)}${end?.error ? ' <span class="text-danger">erro</span>' : ''}${end?.unfinished ? ' <span class="c3">sem fim</span>' : ''}</td>
      <td class="detail" title="${esc(e.detail)}">${esc(e.detail || '')}</td><td class="r">${dur != null ? fmtDur(dur) : '—'}</td></tr>`;
  }).join('');
  $('#timelineBody').innerHTML = `
    <section class="metrics" aria-label="Resumo">
      ${metricHtml('Chamadas de ferramenta', String(sm.calls), sm.errors ? `${sm.errors} com erro` : 'Nenhuma com erro')}
      ${metricHtml('Tempo em ferramentas', fmtDur(sm.toolMs), `${Math.round((sm.toolMs / total) * 100)}% do total`)}
      ${metricHtml('Tempo do modelo', fmtDur(Math.max(0, total - sm.toolMs)), 'Pensando e escrevendo, fora das ferramentas')}
      ${metricHtml('Primeiro arquivo escrito', sm.firstWriteMs != null ? fmtClock(sm.firstWriteMs) : '—', 'Desde o início da instância')}
    </section>
    <section class="panel"><div class="panel-head"><h2>Por categoria</h2></div><div class="table-wrap"><table>
      <thead><tr><th>Categoria</th><th class="r">Chamadas</th><th class="r">Tempo</th><th style="width: 240px">Parte do tempo total</th></tr></thead><tbody>
      ${cats.map(([c, v]) => `<tr><td>${CAT_LABEL[c] || esc(c)}</td><td class="r">${v.n}</td><td class="r">${v.ms ? fmtDur(v.ms) : '—'}</td>
        <td><div class="meter" role="img" aria-label="${Math.round((v.ms / total) * 100)}% do tempo"><i style="width:${Math.min(100, (v.ms / total) * 100)}%"></i></div></td></tr>`).join('')}
      </tbody></table></div></section>
    <section class="panel"><div class="panel-head"><h2>Passo a passo</h2><span class="t-small c3">Tempo desde o início · duração da ferramenta</span></div><div class="table-wrap"><table>
      <thead><tr><th class="r">Tempo</th><th>Categoria</th><th>Ferramenta</th><th>Detalhe</th><th class="r">Duração</th></tr></thead><tbody>${rows}</tbody></table></div></section>`;
}

// ---------------- COMPARAR CÓDIGO ----------------
// Diff de linhas entre os arquivos de duas instâncias (algoritmo de Myers), arquivo por arquivo.
const DIFF_MAX_BYTES = 300 * 1024;
const TEXT_EXT = /\.(html?|css|js|mjs|cjs|ts|tsx|jsx|json|md|txt|py|sql|csv|tsv|svg|xml|ya?ml|toml|sh|ps1|bat|cmd|go|rs|java|rb|php|c|h|cpp|cs|kt|swift|vue|svelte|ini|env|gitignore)$/i;
const diffState = { files: [], current: null, a: null, b: null };
function myersDiff(a, b) {
  // Devolve [{op: ' ' | '-' | '+', line}] com o menor número de inserções e remoções.
  const n = a.length, m = b.length, max = n + m, off = max;
  const v = new Int32Array(2 * max + 2); const trace = [];
  for (let d = 0; d <= max; d++) {
    trace.push(v.slice());
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[off + k - 1] < v[off + k + 1]) ? v[off + k + 1] : v[off + k - 1] + 1;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) { x++; y++; }
      v[off + k] = x;
      if (x >= n && y >= m) {
        const out = [];
        for (let dd = d; dd > 0 || x > 0 || y > 0; dd--) {
          const vv = trace[dd]; const kk = x - y;
          const prevK = kk === -dd || (kk !== dd && vv[off + kk - 1] < vv[off + kk + 1]) ? kk + 1 : kk - 1;
          const px = dd > 0 ? vv[off + prevK] : 0, py = px - prevK;
          while (x > px && y > py) { out.push({ op: ' ', line: a[x - 1] }); x--; y--; }
          if (dd > 0) { if (x === px) out.push({ op: '+', line: b[y - 1] }); else out.push({ op: '-', line: a[x - 1] }); x = px; y = py; }
          if (dd <= 0) break;
        }
        return out.reverse();
      }
    }
  }
  return [];
}
const splitLines = (t) => t.replace(/\r\n/g, '\n').split('\n');
async function fetchText(inst, p) { const r = await fetch(fileUrl(inst, p)); if (!r.ok) throw new Error(`${r.status}`); return r.text(); }
function fillDiffSelects() {
  const list = orderedInstances();
  const opts = list.map((i) => `<option value="${esc(i.id)}"${isBlind() ? '' : ` data-icon="${esc(i.provider)}"`}>${esc(instTitle(i))}</option>`).join('');
  $('#diffA').innerHTML = opts; $('#diffB').innerHTML = opts;
  $('#diffA').value = diffState.a && list.some((i) => i.id === diffState.a) ? diffState.a : list[0]?.id || '';
  $('#diffB').value = diffState.b && list.some((i) => i.id === diffState.b) ? diffState.b : list[1]?.id || list[0]?.id || '';
}
function setDiffModalMode(gitMode) {
  diffState.gitMode = !!gitMode;
  const selA = $('#diffA')?.closest('.select') || $('#diffA');
  const selB = $('#diffB')?.closest('.select') || $('#diffB');
  const onlyWrap = $('#diffOnlyChanged')?.closest('label');
  selA?.classList.toggle('hidden', !!gitMode);
  selB?.classList.toggle('hidden', !!gitMode);
  onlyWrap?.classList.toggle('hidden', !!gitMode);
  $('#diffGitLabel')?.classList.toggle('hidden', !gitMode);
}
function parseUnifiedPatchByFile(patchText) {
  const byFile = new Map();
  if (!patchText) return byFile;
  const blocks = patchText.split(/^diff --git /m).filter(Boolean);
  for (const b of blocks) {
    const firstNl = b.indexOf('\n');
    const header = firstNl >= 0 ? b.slice(0, firstNl) : b;
    const m = header.match(/a\/(.+?) b\/(.+)$/);
    const rel = m ? m[2] : header.trim();
    byFile.set(rel, `diff --git ${b}`);
  }
  return byFile;
}
async function openGitDiff(inst) {
  if (!currentRun || !inst) return;
  diffState.current = null;
  diffState.gitInst = inst;
  setDiffModalMode(true);
  $('#diffModal').classList.remove('hidden');
  $('#diffFiles').innerHTML = '<p class="hint" style="padding: var(--s2)">Carregando…</p>';
  $('#diffView').innerHTML = '';
  try {
    const res = await api(`/api/runs/${currentRun.id}/${inst.id}/git-diff`);
    $('#diffGitLabel').textContent = `${res.branch || 'Git'} (${res.shortSha || 'HEAD'}) > ${instTitle(inst)}`;
    const patchMap = parseUnifiedPatchByFile(res.patch || '');
    diffState.files = (res.files || []).map((f) => ({
      path: f.path,
      state: f.binary ? 'binário' : f.tooLarge ? 'grande demais' : `+${f.insertions} −${f.deletions}`,
      patch: patchMap.get(f.path) || '',
      binary: !!f.binary,
      big: !!f.tooLarge,
    }));
    renderDiffFiles();
    const first = diffState.files[0];
    if (first) showDiffFile(first.path);
    else $('#diffView').innerHTML = '<p class="hint">Nenhuma alteração encontrada neste worktree em relação à base.</p>';
  } catch (e) {
    $('#diffFiles').innerHTML = '';
    $('#diffView').innerHTML = `<p class="error">${esc(e.message)}</p>`;
  }
}
async function openDiff() {
  if (!currentRun || currentRun.instances.length < 2) return toast('Comparar código precisa de ao menos duas instâncias.');
  setDiffModalMode(false);
  $('#diffModal').classList.remove('hidden');
  fillDiffSelects();
  await loadDiffFiles();
}
async function loadDiffFiles() {
  if (diffState.gitMode) return;
  const A = currentRun.instances.find((i) => i.id === $('#diffA').value), B = currentRun.instances.find((i) => i.id === $('#diffB').value);
  diffState.a = A?.id; diffState.b = B?.id;
  $('#diffFiles').innerHTML = '<p class="hint" style="padding: var(--s2)">Carregando…</p>'; $('#diffView').innerHTML = '';
  if (!A || !B) return;
  const [fa, fb] = await Promise.all([api(`/api/runs/${currentRun.id}/${A.id}/files`), api(`/api/runs/${currentRun.id}/${B.id}/files`)]);
  const fixtures = new Set(currentRun.promptRef?.fixtures || []);
  const map = new Map();
  for (const f of fa) map.set(f.path, { path: f.path, a: f.size });
  for (const f of fb) map.set(f.path, { ...(map.get(f.path) || { path: f.path }), b: f.size });
  const files = [...map.values()].filter((f) => TEXT_EXT.test(f.path)).sort((x, y) => x.path.localeCompare(y.path));
  // Compara o conteúdo (até o limite de tamanho) para mostrar o estado de cada arquivo na lista.
  await Promise.all(files.map(async (f) => {
    if (f.a == null) { f.state = 'só em B'; return; }
    if (f.b == null) { f.state = 'só em A'; return; }
    if (f.a > DIFF_MAX_BYTES || f.b > DIFF_MAX_BYTES) { f.state = f.a === f.b ? 'grande demais' : 'diferente'; f.big = true; return; }
    try {
      const [ta, tb] = await Promise.all([fetchText(A, f.path), fetchText(B, f.path)]);
      f.ta = ta; f.tb = tb;
      if (ta === tb) { f.state = 'igual'; return; }
      const d = myersDiff(splitLines(ta), splitLines(tb));
      f.add = d.filter((x) => x.op === '+').length; f.del = d.filter((x) => x.op === '-').length; f.diff = d;
      f.state = `+${f.add} −${f.del}`;
    } catch { f.state = 'não foi possível ler'; }
  }));
  for (const f of files) f.fixture = fixtures.has(f.path);
  diffState.files = files;
  renderDiffFiles();
  const first = diffState.files.find((f) => visibleDiffFile(f));
  if (first) showDiffFile(first.path); else $('#diffView').innerHTML = '<p class="hint">Nenhum arquivo de texto diferente entre as duas instâncias.</p>';
}
const visibleDiffFile = (f) => diffState.gitMode || !$('#diffOnlyChanged').checked || (f.state !== 'igual');
function renderDiffFiles() {
  const list = diffState.files.filter(visibleDiffFile);
  $('#diffFiles').innerHTML = list.map((f) => `<button type="button" data-path="${esc(f.path)}" aria-current="${f.path === diffState.current}">
    <span class="df-path">${esc(f.path)}</span><span class="df-st">${esc(f.state)}${f.fixture ? ' · arquivo de entrada' : ''}</span></button>`).join('') ||
    '<p class="hint" style="padding: var(--s2)">Nenhum arquivo diferente.</p>';
}
function showDiffFile(p) {
  const f = diffState.files.find((x) => x.path === p);
  if (!f) return;
  diffState.current = p;
  renderDiffFiles();
  if (diffState.gitMode) {
    const inst = diffState.gitInst;
    const head = `<div class="diff-head"><h2>${esc(p)}</h2><p class="t-small c3">${esc(f.state)} · ${esc(instTitle(inst))}</p></div>`;
    if (f.binary) { $('#diffView').innerHTML = head + '<p class="hint">Arquivo binário alterado no worktree.</p>'; return; }
    if (f.big) { $('#diffView').innerHTML = head + '<p class="hint">Arquivo maior que 300 KB omitido do preview. Use Baixar .patch.</p>'; return; }
    const rawLines = splitLines(f.patch || '');
    const out = rawLines.map((line) => {
      if (line.startsWith('+++') || line.startsWith('---') || line.startsWith('diff --git') || line.startsWith('index ') || line.startsWith('new file') || line.startsWith('deleted file')) {
        return `<span class="dl gap"><span></span><span></span><span></span><span>${esc(line)}</span></span>`;
      }
      if (line.startsWith('@@')) return `<span class="dl gap"><span></span><span></span><span></span><span>${esc(line)}</span></span>`;
      if (line.startsWith('+')) return `<span class="dl add"><span></span><span></span><span>+</span><span>${esc(line.slice(1))}</span></span>`;
      if (line.startsWith('-')) return `<span class="dl del"><span></span><span></span><span>−</span><span>${esc(line.slice(1))}</span></span>`;
      return `<span class="dl"><span></span><span></span><span></span><span>${esc(line.startsWith(' ') ? line.slice(1) : line)}</span></span>`;
    });
    $('#diffView').innerHTML = head + `<pre class="diff-lines">${out.join('')}</pre>`;
    return;
  }
  const A = currentRun.instances.find((i) => i.id === diffState.a), B = currentRun.instances.find((i) => i.id === diffState.b);
  const head = `<div class="diff-head"><h2>${esc(p)}</h2><p class="t-small c3"><span class="text-danger">−</span> ${esc(instTitle(A))} · <span class="text-success">+</span> ${esc(instTitle(B))}</p></div>`;
  if (f.big) { $('#diffView').innerHTML = head + '<p class="hint">Arquivo grande demais para comparar aqui. Abra as pastas das instâncias.</p>'; return; }
  if (f.state === 'igual') { $('#diffView').innerHTML = head + '<p class="hint">Conteúdo idêntico nas duas instâncias.</p>'; return; }
  const ops = f.diff || (f.a == null ? splitLines(f.tb || '').map((line) => ({ op: '+', line })) : f.b == null ? splitLines(f.ta || '').map((line) => ({ op: '-', line })) : []);
  if (!f.diff && (f.a == null || f.b == null)) {
    // Arquivo só de um lado: busca o conteúdo para mostrar.
    const inst = f.a == null ? B : A;
    fetchText(inst, p).then((t) => { (f.a == null ? (f.tb = t) : (f.ta = t)); f.diff = splitLines(t).map((line) => ({ op: f.a == null ? '+' : '-', line })); if (diffState.current === p) showDiffFile(p); }).catch(() => {});
    if (!ops.length) { $('#diffView').innerHTML = head + '<p class="hint">Carregando…</p>'; return; }
  }
  // Mostra 3 linhas de contexto em volta das mudanças e resume os trechos iguais.
  let la = 0, lb = 0;
  const numbered = ops.map((o) => { if (o.op !== '+') la++; if (o.op !== '-') lb++; return { ...o, na: o.op !== '+' ? la : '', nb: o.op !== '-' ? lb : '' }; });
  const keep = new Array(numbered.length).fill(false);
  numbered.forEach((o, k) => { if (o.op !== ' ') for (let j = Math.max(0, k - 3); j <= Math.min(numbered.length - 1, k + 3); j++) keep[j] = true; });
  const out = [];
  for (let k = 0; k < numbered.length;) {
    if (keep[k]) { const o = numbered[k]; out.push(`<span class="dl ${o.op === '+' ? 'add' : o.op === '-' ? 'del' : ''}"><span class="ln">${o.na}</span><span class="ln">${o.nb}</span><span>${o.op === ' ' ? '' : o.op === '-' ? '−' : '+'}</span><span>${esc(o.line)}</span></span>`); k++; continue; }
    let j = k; while (j < numbered.length && !keep[j]) j++;
    out.push(`<span class="dl gap"><span></span><span></span><span></span><span>${j - k} ${j - k > 1 ? 'linhas iguais' : 'linha igual'}</span></span>`);
    k = j;
  }
  $('#diffView').innerHTML = head + `<pre class="diff-lines">${out.join('')}</pre>`;
}
$('#diffBtn').onclick = openDiff;
$('#diffA').addEventListener('change', loadDiffFiles);
$('#diffB').addEventListener('change', loadDiffFiles);
$('#diffOnlyChanged').addEventListener('change', renderDiffFiles);
$('#diffFiles').addEventListener('click', (e) => { const b = e.target.closest('[data-path]'); if (b) showDiffFile(b.dataset.path); });

// ---------------- SUÍTE ----------------
// Placar: cada configuração (posição na lista de instâncias) em todos os prompts da suíte.
async function showSuite(id) {
  showView('suite');
  currentRun = null;
  try { currentSuite = await api(`/api/suites/${encodeURIComponent(id)}`); } catch { location.hash = '#/'; return; }
  markHistory();
  renderSuite();
}
let suiteTimer = null;
const refreshSuiteSoon = () => { clearTimeout(suiteTimer); suiteTimer = setTimeout(async () => { if (!currentSuite) return; try { currentSuite = await api(`/api/suites/${encodeURIComponent(currentSuite.id)}`); renderSuite(); } catch {} }, 500); };
function suiteRunState(r) {
  const st = r.instances.map((i) => i.status);
  if (r.held && st.some((s) => s === 'queued')) return { text: 'Na fila', cls: '' };
  if (st.some((s) => s === 'running' || s === 'queued')) return { text: 'Rodando', cls: 'run' };
  if (st.some((s) => s === 'interrupted')) return { text: 'Interrompido', cls: 'err' };
  if (st.every((s) => s === 'cancelled')) return { text: 'Cancelado', cls: '' };
  return { text: 'Concluído', cls: '' };
}
function renderSuite() {
  const s = currentSuite;
  $('#suiteTitle').textContent = s.name;
  $('#suiteDate').textContent = fmtDate(s.createdAt);
  renderTagBar($('#suiteTagsBar'), 'suites', s.id, s.tags || []);
  const all = s.runs.flatMap((r) => r.instances.map((i) => ({ ...i, run: r })));
  const active = all.some((i) => i.status === 'running' || i.status === 'queued');
  const resumable = all.some((i) => i.status === 'interrupted' || (i.status === 'cancelled' && !i.startedAt && !i.durationMs));
  const btn = $('#suiteActionBtn');
  btn.textContent = active ? 'Cancelar suíte' : 'Retomar suíte';
  btn.classList.toggle('hidden', !active && !resumable);
  btn.dataset.action = active ? 'cancel' : 'resume';
  const doneRuns = s.runs.filter((r) => suiteRunState(r).text === 'Concluído').length;
  const costs = all.map(costOf).filter(Boolean);
  const est = costs.some((c) => !c.exact);
  $('#suiteTotals').innerHTML =
    metricHtml('Prompts', `${doneRuns}/${s.runs.length}`, active ? 'Em andamento, um depois do outro' : 'Benchmarks concluídos') +
    metricHtml('Instâncias', String(all.length), `${all.filter((i) => i.status === 'done').length} concluídas`) +
    metricHtml('Custo', costs.length ? (est ? '~' : '') + fmtUsd(costs.reduce((a, c) => a + c.v, 0)) : '—', est ? 'Parte estimada' : 'Informado pelos CLIs') +
    metricHtml('Tempo somado', fmtDur(all.reduce((a, i) => a + (i.durationMs || 0), 0)), 'Soma das instâncias');

  const budgetRun = s.runs.find((r) => r.held && r.holdReason === 'budget_exceeded');
  const waitRun = s.runs.find((r) => r.held && (r.holdReason === 'waiting_quota' || r.holdReason === 'waiting_window'));
  const sNotice = $('#suiteNotice');
  if (sNotice) {
    if (budgetRun) {
      sNotice.innerHTML = `<span class="text-danger">${esc(budgetRun.holdMessage || 'Suíte pausada: teto de custo ou cota atingido.')}</span>
        <button type="button" class="btn btn-text" id="resumeSuiteIgnoreBudgetBtn">Retomar ignorando teto</button>`;
      sNotice.classList.remove('hidden');
    } else if (waitRun) {
      sNotice.innerHTML = `<span class="text-warning">${esc(waitRun.holdMessage || 'Suíte agendada aguardando janela noturna ou reinício de cota.')}</span>`;
      sNotice.classList.remove('hidden');
    } else {
      sNotice.innerHTML = '';
      sNotice.classList.add('hidden');
    }
  }

  // Agrupa por slot (posição da configuração); cada repetição é uma amostra.
  const slots = new Map();
  for (const i of all) { const k = i.slot ?? i.group; if (!slots.has(k)) slots.set(k, []); slots.get(k).push(i); }
  const label = (g) => { const i = g[0]; return `${esc(i.modelLabel)}${i.effort ? ` <span class="c3">${esc(i.effort)}</span>` : ''}`; };
  const vFrac = (i) => (i.verify?.status === 'done' && i.verify.total ? i.verify.passed / i.verify.total : null);
  const board = [...slots.values()].map((g) => {
    const settled = g.filter((i) => !ACTIVE_ST.has(i.status));
    const passCount = settled.filter((i) => window.MMStats?.isInstancePass?.(i) ?? (i.verify?.total > 0 ? i.verify.passed === i.verify.total : i.score != null ? i.status === 'done' && i.score >= 7 : i.status === 'done')).length;
    const pass1 = settled.length && window.MMStats ? window.MMStats.passAtK(settled.length, passCount, 1) : null;
    const passPow3 = settled.length >= 3 && window.MMStats ? window.MMStats.passPowK(settled.length, passCount, 3) : null;
    return {
      g, pass1, passPow3, tests: stats(g.map(vFrac)), ck: stats(g.map((i) => ckFrac(i, i.run.checkTotal))), score: stats(g.map((i) => i.score)),
      cost: g.map(costOf).filter(Boolean).reduce((a, c) => a + c.v, 0), est: g.some((i) => costOf(i) && !costOf(i).exact), time: g.reduce((a, i) => a + (i.durationMs || 0), 0),
      ok: g.filter((i) => i.status === 'done').length,
    };
  });
  const keyOf = (e) => e.tests?.mean ?? e.ck?.mean ?? (e.score ? e.score.mean / 10 : null);
  board.sort((a, b) => { const x = keyOf(a), y = keyOf(b); if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1; return y - x || a.cost - b.cost; });
  $('#suiteBoardNote').textContent = 'Média entre os prompts; ordem pelos testes, depois checklist e nota';
  $('#suiteBoard').innerHTML = `<thead><tr><th class="r">Posição</th><th>Modelo</th><th>Ferramenta e modo</th><th class="r">Sucesso</th><th class="r">pass@1 / pass^3</th><th class="r">Testes</th><th class="r">Checklist</th>
    <th class="r">Nota</th><th class="r">Custo total</th><th class="r">Tempo total</th></tr></thead><tbody>` +
    (board.map((e, k) => {
      const pTxt = e.pass1 != null ? `${Math.round(e.pass1 * 100)}%${e.passPow3 != null ? ` / ${Math.round(e.passPow3 * 100)}%` : ''}` : '—';
      return `<tr><td class="r">${keyOf(e) != null ? k + 1 : '—'}</td><td class="strong">${label(e.g)}</td>
      <td class="has-note">${esc(e.g[0].providerLabel)}<span class="cell-note c2">${MODE_LABEL[e.g[0].mode]}</span></td><td class="r">${e.ok}/${e.g.length}</td><td class="r num">${pTxt}</td>
      <td class="r">${fmtStat(e.tests, fmtPctN)}</td><td class="r">${fmtStat(e.ck, fmtPctN)}</td><td class="r">${fmtStat(e.score, fmtScore)}</td>
      <td class="r">${e.cost ? (e.est ? '~' : '') + fmtUsd(e.cost) : '—'}</td><td class="r">${fmtDur(e.time)}</td></tr>`;
    }).join('') ||
      '<tr class="empty-row"><td colspan="10">Nenhuma instância ainda.</td></tr>') + '</tbody>';

  // Matriz configuração × prompt: testes, ou checklist, ou status.
  const cell = (i, r) => {
    if (!i) return '—';
    if (['running', 'queued', 'interrupted', 'error', 'timeout', 'cancelled'].includes(i.status)) return statusHtml(i.status);
    if (r.hasVerify && i.verify?.status === 'done') return `${i.verify.passed}/${i.verify.total}`;
    if (r.checkTotal && i.checkScore != null) return `${i.checkScore}/${r.checkTotal}`;
    return i.score != null ? fmtScore(i.score) : '—';
  };
  const shortT = (r) => esc((r.title || r.name || r.id).replace(/^[^·]+·\s*/, ''));
  $('#suiteMatrix').innerHTML = `<thead><tr><th>Modelo</th>${s.runs.map((r) => `<th class="r"><a href="#/run/${esc(r.id)}">${shortT(r)}</a></th>`).join('')}</tr></thead><tbody>` +
    board.map((e) => `<tr><td class="strong">${label(e.g)}</td>${s.runs.map((r) => {
      const insts = e.g.filter((i) => i.run.id === r.id);
      return `<td class="r">${insts.map((i) => cell(i, r)).join(' · ') || '—'}</td>`;
    }).join('')}</tr>`).join('') + '</tbody>';
  $('#suiteRuns').innerHTML = `<thead><tr><th>Prompt</th><th>Status</th><th class="r">Instâncias</th><th class="r">Testes</th><th class="r">Custo</th></tr></thead><tbody>` +
    s.runs.map((r) => {
      const st = suiteRunState(r);
      const c = r.instances.map(costOf).filter(Boolean);
      const tests = r.hasVerify ? stats(r.instances.map(vFrac)) : null;
      return `<tr><td><a href="#/run/${esc(r.id)}">${shortT(r)}</a></td><td><span class="st ${st.cls}">${st.text}</span></td><td class="r">${r.instances.length}</td>
        <td class="r">${tests ? fmtPctN(tests.mean) : '—'}</td><td class="r">${c.length ? (c.some((x) => !x.exact) ? '~' : '') + fmtUsd(c.reduce((a, x) => a + x.v, 0)) : '—'}</td></tr>`;
    }).join('') + '</tbody>';
}
$('#suiteActionBtn').onclick = async () => {
  const b = $('#suiteActionBtn'), act = b.dataset.action;
  if (act === 'cancel' && !confirm('Cancelar a suíte? As instâncias em andamento param e os prompts seguintes não rodam.')) return;
  if (act === 'resume' && !confirm('Retomar a suíte? Instâncias interrompidas rodam do zero e os prompts que faltam entram na fila.')) return;
  b.disabled = true;
  try { await api(`/api/suites/${encodeURIComponent(currentSuite.id)}/${act}`, { method: 'POST' }); } catch (e) { alert(e.message); }
  finally { b.disabled = false; refreshSuiteSoon(); loadHistory(); }
};
$('#suiteDeleteBtn').onclick = async () => {
  if (!confirm('Excluir a suíte? Os benchmarks dela continuam no histórico, como benchmarks avulsos.')) return;
  try { await api(`/api/suites/${encodeURIComponent(currentSuite.id)}`, { method: 'DELETE' }); location.hash = '#/history'; loadHistory(); } catch (e) { alert(e.message); }
};
$('#suiteRenameBtn').onclick = async () => {
  const name = prompt('Nome da suíte', currentSuite.name);
  if (name == null || !name.trim()) return;
  try { const r = await api(`/api/suites/${encodeURIComponent(currentSuite.id)}/rename`, { method: 'POST', body: { name } }); currentSuite.name = r.name; renderSuite(); loadHistory(); } catch (e) { alert(e.message); }
};

// ---------------- GRÁFICO CUSTO × QUALIDADE ----------------
// Uma bolinha por configuração (as mesmas linhas do ranking). Fronteira de Pareto: ninguém é ao mesmo tempo mais barato e melhor.
// Fronteira em --text (ligada por linha), demais em --border-strong. Eixo x em escala log quando o custo varia muito.
function renderScatter(entries) {
  const box = $('#hScatter');
  const axis = $('#hQualityAxis').value;
  const q = (e) => (axis === 'tests' ? e.tests?.mean : axis === 'check' ? e.ck?.mean : e.score ? e.score.mean / 10 : null);
  const pts = entries.map((e) => ({ e, x: e.cost?.mean, y: q(e) })).filter((p) => p.x != null && p.x > 0 && p.y != null);
  if (pts.length < 2) { box.innerHTML = `<p class="scatter-empty">São necessárias ao menos duas configurações com custo e ${axis === 'tests' ? 'resultado de testes' : axis === 'check' ? 'checklist avaliado' : 'nota'} no filtro atual.</p>`; return; }
  // Fronteira: ordena por custo; fica quem supera a melhor qualidade vista até ali.
  const sorted = [...pts].sort((a, b) => a.x - b.x || b.y - a.y);
  let best = -Infinity;
  for (const p of sorted) { if (p.y > best + 1e-9) { p.front = true; best = p.y; } }
  // Tamanho real em pixels (sem escalar o SVG): o texto fica no mesmo tamanho do resto da interface.
  const W = Math.max(480, Math.round(box.clientWidth || 720)), H = 320, L = 56, R = 24, T = 24, B = 44;
  const xs = pts.map((p) => p.x), lo = Math.min(...xs), hi = Math.max(...xs);
  const log = hi / lo > 20;
  const fx0 = log ? Math.log10(lo) : 0, fx1 = log ? Math.log10(hi) : hi;
  const pad = (fx1 - fx0) * 0.08 || 1;
  const x0 = log ? fx0 - pad : 0, x1 = fx1 + pad;
  const X = (v) => L + (((log ? Math.log10(v) : v) - x0) / (x1 - x0)) * (W - L - R);
  const Y = (v) => T + (1 - v) * (H - T - B);
  const ticksY = [0, 0.25, 0.5, 0.75, 1];
  const ticksX = log ? (() => { const out = []; for (let e = Math.floor(x0); e <= Math.ceil(x1); e++) out.push(10 ** e); return out.filter((v) => { const l = Math.log10(v); return l >= x0 && l <= x1; }); })()
    : Array.from({ length: 5 }, (_, k) => x0 + ((x1 - x0) * k) / 4);
  const yLabel = (v) => (axis === 'score' ? (Number.isInteger(v * 10) ? String(v * 10) : dec((v * 10).toFixed(1))) : `${Math.round(v * 100)}%`);
  const front = sorted.filter((p) => p.front);
  const name = (e) => `${e.g[0].modelLabel}${e.g[0].effort ? ' ' + e.g[0].effort : ''}`;
  const yName = axis === 'tests' ? 'Testes que passaram' : axis === 'check' ? 'Checklist cumprido' : 'Nota média';
  box.innerHTML = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Custo médio por qualidade, ${pts.length} configurações; ${front.length} na fronteira">
    <g class="grid">${ticksY.map((v) => `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}"/>`).join('')}</g>
    <g class="axis">${ticksY.map((v) => `<text x="${L - 8}" y="${Y(v) + 4}" text-anchor="end">${yLabel(v)}</text>`).join('')}
      ${ticksX.map((v) => `<text x="${X(v)}" y="${H - B + 20}" text-anchor="middle">${fmtUsd(v)}</text>`).join('')}</g>
    <text class="axis-label" x="${L}" y="${H - 4}">Custo médio por execução${log ? ', escala logarítmica' : ''}</text>
    <text class="axis-label" x="${L}" y="${T - 4}">${yName}</text>
    ${front.length > 1 ? `<polyline class="front-line" points="${front.map((p) => `${X(p.x)},${Y(p.y)}`).join(' ')}"/>` : ''}
    ${pts.filter((p) => !p.front).map((p) => `<circle class="pt" cx="${X(p.x)}" cy="${Y(p.y)}" r="5"/>`).join('')}
    ${front.map((p) => `<circle class="pt front" cx="${X(p.x)}" cy="${Y(p.y)}" r="5"/>`).join('')}
    ${front.length <= 4 ? front.map((p) => `<text class="pt-label" x="${X(p.x) + 10}" y="${Y(p.y) - 8}">${esc(name(p.e))}</text>`).join('') : ''}
    ${pts.map((p, k) => `<circle class="hit" data-k="${k}" cx="${X(p.x)}" cy="${Y(p.y)}" r="14"/>`).join('')}
  </svg>
  <div class="scatter-legend"><span><svg viewBox="0 0 12 12" aria-hidden="true"><circle class="front" cx="6" cy="6" r="5"/></svg>Na fronteira: nenhuma outra é mais barata e melhor ao mesmo tempo</span>
    <span><svg viewBox="0 0 12 12" aria-hidden="true"><circle cx="6" cy="6" r="5"/></svg>Dominada</span></div>`;
  const svg = $('svg', box);
  let tip = null;
  svg.addEventListener('mousemove', (ev) => {
    const hit = ev.target.closest('.hit');
    $$('.pt.hover', svg).forEach((c) => c.classList.remove('hover'));
    if (!hit) { tip?.remove(); tip = null; return; }
    const p = pts[Number(hit.dataset.k)];
    const dot = $$('.pt', svg).find((c) => Math.abs(+c.getAttribute('cx') - X(p.x)) < 0.01 && Math.abs(+c.getAttribute('cy') - Y(p.y)) < 0.01);
    dot?.classList.add('hover');
    if (!tip) { tip = document.createElement('div'); tip.className = 'scatter-tip'; box.appendChild(tip); }
    const r0 = p.e.g[0];
    tip.innerHTML = `<strong>${esc(name(p.e))}</strong>${esc(r0.providerLabel)} · ${MODE_LABEL[r0.mode]}<br>${yName}: <span class="num">${yLabel(p.y)}</span> · custo médio <span class="num">${p.e.est ? '~' : ''}${fmtUsd(p.x)}</span><br>${p.e.n} execuções${p.front ? ' · na fronteira' : ''}`;
    const rb = box.getBoundingClientRect();
    tip.style.left = `${Math.min(ev.clientX - rb.left + 12, rb.width - tip.offsetWidth)}px`;
    tip.style.top = `${ev.clientY - rb.top + 12}px`;
  });
  svg.addEventListener('mouseleave', () => { tip?.remove(); tip = null; $$('.pt.hover', svg).forEach((c) => c.classList.remove('hover')); });
}

// ---------------- VOTOS DO LINK ----------------
async function showVotes(btn) {
  const s = currentRun.shares.find((x) => x.id === btn.dataset.votes);
  const li = btn.closest('li');
  btn.disabled = true; btn.textContent = 'Lendo…';
  try {
    const v = await api(`/api/runs/${currentRun.id}/shares/${s.id}/votes`);
    const label = (key) => { const inst = currentRun.instances.find((i) => i.id === s.mapping?.[key]); return inst ? `${inst.modelLabel}${inst.effort ? ' · ' + inst.effort : ''}${repTag(inst)}` : key; };
    const parts = Object.entries(v.counts || {}).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${esc(label(k))} <span class="num">${n}</span>`);
    const out = document.createElement('li');
    out.className = 'vote-line'; out.dataset.voteFor = s.id;
    out.innerHTML = v.total ? `Votos (${v.total}): ${parts.join(', ')}${s.blind ? '. Letras do pacote cego trocadas pelos modelos.' : ''}` : 'Nenhum voto ainda.';
    li.parentElement.querySelector(`[data-vote-for="${s.id}"]`)?.remove();
    li.after(out);
    btn.textContent = 'Ver votos';
  } catch (e) { btn.textContent = 'Ver votos'; alert(e.message); }
  finally { btn.disabled = false; }
}

// ---------------- ONBOARDING ----------------
const OB_CLI_ORDER = [
  { key: 'claude', install: 'npm install -g @anthropic-ai/claude-code' },
  { key: 'antigravity', install: 'agy auth login' },
  { key: 'codex', install: 'npm install -g @openai/codex' },
  { key: 'opencode', install: 'npm install -g opencode-ai' },
];
const OB_CURATED_PROMPTS = ['01-pricing-card', '06-api-tarefas', '15-jogo-coleta'];

const obState = { open: false, step: 0, selectedPrompt: null };

function obAvailableKeys() {
  return OB_CLI_ORDER.map((c) => c.key).filter((k) => config?.providers?.[k] && config?.availability?.[k]);
}

function obDefaultInstances() {
  const keys = obAvailableKeys().slice(0, 2);
  const chosen = keys.length ? keys : ['claude'].filter((k) => config?.providers?.[k]);
  return chosen.map((key) => {
    const p = config.providers[key] || {};
    const model = p.models?.[0]?.id || '';
    const effs = effortsForModel(p, model);
    const effort = effs.includes('medium') ? 'medium' : (effs[0] || '');
    return { provider: key, model, effort, mode: 'pure', skills: [], plugins: [] };
  });
}

function renderObClis() {
  const host = $('#obCliList');
  if (!host || !config) return;
  let found = 0;
  host.innerHTML = OB_CLI_ORDER.filter((c) => config.providers?.[c.key]).map((c) => {
    const p = config.providers[c.key];
    const ok = !!config.availability?.[c.key];
    if (ok) found++;
    const icon = MMUI.harnessIcon(c.key);
    return `<div class="ob-cli-row" data-cli="${esc(c.key)}">
      <div class="ob-cli-top">
        <span class="ob-cli-name">${icon}${esc(p.label)}</span>
        <span class="ob-cli-status ${ok ? 'ok' : 'miss'}">${ok ? 'Detectado' : 'Não encontrado'}</span>
      </div>
      ${ok ? '' : `<div class="ob-cmd-row"><code>${esc(c.install)}</code><button type="button" class="btn btn-secondary ob-cmd-copy" data-ob-copy="${esc(c.install)}">Copiar</button></div>`}
    </div>`;
  }).join('');
  $('#obCliEmptyWarn')?.classList.toggle('hidden', found > 0);
}

async function loadObStorage() {
  const isDesk = !!window.crucibleDesktop?.isDesktop;
  $('#obChangeDirBtn')?.classList.toggle('hidden', !isDesk);
  $('#obStorageResult').textContent = '';
  $('#obMigrateBox')?.classList.add('hidden');
  try {
    const st = await api('/api/storage');
    if ($('#obDataDir')) $('#obDataDir').textContent = st.dataDir || '';
  } catch (e) {
    if ($('#obDataDir')) $('#obDataDir').textContent = e.message;
  }
}

function renderObPrompts() {
  const grid = $('#obPromptGrid');
  if (!grid || !config?.prompts) return;
  const curated = [];
  for (const id of OB_CURATED_PROMPTS) {
    const found = config.prompts.find((p) => p.id === id);
    if (found) curated.push(found);
  }
  for (const p of config.prompts) {
    if (curated.length >= 3) break;
    if (!curated.some((x) => x.id === p.id)) curated.push(p);
  }
  if (!obState.selectedPrompt) {
    obState.selectedPrompt = curated[0]?.id || '__blank__';
  }
  const cards = [
    ...curated.map((p) => ({
      id: p.id,
      title: p.title.replace(/^[^·]+·\s*/, ''),
      meta: `${config.types?.[p.type]?.label || p.category || 'Prompt'}${p.verify ? ' · testes automáticos' : ''}`,
    })),
    { id: '__blank__', title: 'Prompt em branco', meta: 'Comece do zero com o seu próprio prompt' },
  ];
  grid.innerHTML = cards.map((c) => `
    <button type="button" class="ob-prompt-card" role="radio" aria-checked="${String(obState.selectedPrompt === c.id)}" data-ob-prompt="${esc(c.id)}">
      <strong>${esc(c.title)}</strong>
      <span>${esc(c.meta)}</span>
    </button>
  `).join('');

  const avail = obAvailableKeys().slice(0, 2).map((k) => config.providers[k]?.label || k);
  if ($('#obCliSummary')) {
    $('#obCliSummary').textContent = avail.length
      ? `Instâncias pré-selecionadas: ${avail.join(' e ')}.`
      : 'Nenhum CLI detectado ainda — você poderá adicionar ou instalar depois.';
  }
}

function setOnboardingStep(step) {
  obState.step = Math.max(0, Math.min(3, step));
  const overlay = $('#onboardingView');
  if (!overlay) return;
  const isHero = obState.step === 0;
  overlay.classList.toggle('is-wizard', !isHero);
  $('#obStep0')?.classList.toggle('hidden', !isHero);
  $('#obWizard')?.classList.toggle('hidden', isHero);
  for (let i = 1; i <= 3; i++) {
    $(`#obStep${i}`)?.classList.toggle('hidden', obState.step !== i);
  }
  if (!isHero) {
    if ($('#obStepCount')) $('#obStepCount').textContent = `Passo ${obState.step} de 3`;
    if ($('#obNextBtn')) $('#obNextBtn').textContent = obState.step === 3 ? 'Abrir no Crucible' : 'Avançar';
    if (obState.step === 1) renderObClis();
    else if (obState.step === 2) loadObStorage();
    else if (obState.step === 3) renderObPrompts();
  }
}

function openOnboarding(startStep = 0) {
  const overlay = $('#onboardingView');
  if (!overlay) return;
  obState.open = true;
  document.body.classList.add('ob-open');
  overlay.classList.remove('hidden');
  window.crucibleDesktop?.setTitleBarTheme?.('dark');
  window.CrucibleChromeArcs?.mount($('#obCanvasHost'), {
    speed: 1,
    rings: 1,
    intensity: 1,
    interactive: true,
    pointerTarget: overlay,
  });
  setOnboardingStep(startStep);
}

function closeOnboarding({ markDone = true, applySelection = false } = {}) {
  const overlay = $('#onboardingView');
  if (!overlay) return;
  obState.open = false;
  if (markDone) {
    store.set('ui.onboardingDone', true);
    flushSettings();
  }
  window.CrucibleChromeArcs?.dispose($('#obCanvasHost'));
  overlay.classList.add('hidden');
  overlay.classList.remove('is-wizard');
  document.body.classList.remove('ob-open');
  window.crucibleDesktop?.setTitleBarTheme?.(MMUI.theme.effective());

  if (applySelection) {
    const instances = obDefaultInstances();
    const chosenId = obState.selectedPrompt;
    const p = chosenId && chosenId !== '__blank__' ? config.prompts?.find((x) => x.id === chosenId) : null;
    if (location.hash && location.hash !== '#/') location.hash = '#/';
    showNew({ prompt: p ? p.prompt : '', promptId: p ? p.id : '', instances });
    $('#promptLib')?._mm?.sync?.();
  }
}

$('#obStartBtn')?.addEventListener('click', () => setOnboardingStep(1));
$('#obSkipBtn')?.addEventListener('click', () => closeOnboarding({ markDone: true, applySelection: false }));
$('#obWizardSkipBtn')?.addEventListener('click', () => closeOnboarding({ markDone: true, applySelection: false }));
$('#obBackBtn')?.addEventListener('click', () => setOnboardingStep(obState.step - 1));
$('#obNextBtn')?.addEventListener('click', () => {
  if (obState.step < 3) setOnboardingStep(obState.step + 1);
  else closeOnboarding({ markDone: true, applySelection: true });
});

$('#obCliList')?.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-ob-copy]');
  if (!btn) return;
  const cmd = btn.dataset.obCopy;
  navigator.clipboard?.writeText(cmd).catch(() => {});
  btn.textContent = 'Copiado';
  toast('Comando copiado');
  setTimeout(() => { btn.textContent = 'Copiar'; }, 1500);
});

$('#obRecheckBtn')?.addEventListener('click', async () => {
  const btn = $('#obRecheckBtn');
  btn.disabled = true;
  btn.textContent = 'Verificando…';
  try {
    const res = await api('/api/providers/recheck', { method: 'POST', body: {} });
    config.availability = res.availability || config.availability;
    config.cliVersions = res.cliVersions || config.cliVersions;
    config.diagnostics = res.diagnostics || config.diagnostics;
    renderObClis();
    renderQuotaBox();
    toast('Ambiente verificado');
  } catch (e) {
    toast(e.message, 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Verificar novamente';
  }
});

$('#obChangeDirBtn')?.addEventListener('click', async () => {
  if (!window.crucibleDesktop?.changeDataDir) return;
  const b = $('#obChangeDirBtn');
  b.disabled = true;
  b.textContent = 'Movendo dados…';
  $('#obStorageResult').textContent = 'Validando integridade e copiando dados…';
  try {
    const res = await window.crucibleDesktop.changeDataDir();
    if (res?.cancelled) { $('#obStorageResult').textContent = ''; return; }
    if (res?.error) throw new Error(res.error);
    $('#obStorageResult').textContent = `Pasta alterada para ${res.dataDir}.`;
    await loadObStorage();
  } catch (e) {
    $('#obStorageResult').innerHTML = `<span class="text-danger">${esc(e.message)}</span>`;
  } finally {
    b.disabled = false;
    b.textContent = 'Alterar pasta…';
  }
});

async function runObLegacyMigration(sourceDir) {
  $('#obStorageResult').textContent = 'Importando dados antigos (somente leitura na origem)…';
  const res = await api('/api/storage/migrate-legacy', { method: 'POST', body: { sourceDir } });
  const imp = res.imported || {};
  $('#obStorageResult').textContent = `Importados: ${imp.runs || 0} benchmarks, ${imp.suites || 0} suítes, ${imp.folders || 0} pastas.`;
  toast('Importação concluída');
  await loadHistory();
}

$('#obMigrateBtn')?.addEventListener('click', async () => {
  if (window.crucibleDesktop?.pickFolder) {
    const pick = await window.crucibleDesktop.pickFolder('Escolha a pasta antiga do Crucible (com runs/, suites/ ou data/)');
    if (!pick || pick.cancelled || !pick.folderPath) return;
    try { await runObLegacyMigration(pick.folderPath); } catch (e) {
      $('#obStorageResult').innerHTML = `<span class="text-danger">${esc(e.message)}</span>`;
    }
    return;
  }
  $('#obMigrateBox')?.classList.remove('hidden');
  $('#obMigratePath')?.focus();
});
$('#obMigrateCancel')?.addEventListener('click', () => $('#obMigrateBox')?.classList.add('hidden'));
$('#obMigrateGo')?.addEventListener('click', async () => {
  const sourceDir = ($('#obMigratePath')?.value || '').trim();
  if (!sourceDir) { toast('Informe o caminho da pasta legada', 'error'); return; }
  const b = $('#obMigrateGo');
  b.disabled = true; b.textContent = 'Importando…';
  try {
    await runObLegacyMigration(sourceDir);
    $('#obMigrateBox')?.classList.add('hidden');
  } catch (e) {
    $('#obStorageResult').innerHTML = `<span class="text-danger">${esc(e.message)}</span>`;
  } finally {
    b.disabled = false; b.textContent = 'Importar agora';
  }
});

$('#obPromptGrid')?.addEventListener('click', (e) => {
  const card = e.target.closest('[data-ob-prompt]');
  if (!card) return;
  obState.selectedPrompt = card.dataset.obPrompt;
  renderObPrompts();
});

$('#reopenOnboardingBtn')?.addEventListener('click', () => openOnboarding(0));

// ---------------- ONDA 1: BUSCA, ETIQUETAS E BANCADAS ----------------
let tagsData = [];
let presetsData = [];
let suggestedPresetsData = [];
let _presetDraft = null;
const sideFilter = { q: '', tag: '', status: '', winner: '', onlyErrors: false };
const parseTagInput = (str) => [...new Set(String(str || '').split(/[,;]/).map((t) => t.trim().toLowerCase()).filter(Boolean))].slice(0, 20);

function hasActiveSideFilter() {
  return !!(sideFilter.q || sideFilter.tag || sideFilter.status || sideFilter.winner || sideFilter.onlyErrors);
}

const SIDE_STATUS_OPTS = [
  ['', 'Todos os status'],
  ['running', 'Rodando'],
  ['done', 'Concluído'],
  ['interrupted', 'Interrompido'],
  ['error', 'Com falha'],
  ['held', 'Aguardando'],
];

function sideWinnersMap() {
  const winners = new Map();
  for (const r of (side.data?.runs || [])) {
    if (store.get(`mm.blindOn.${r.id}`, false)) continue;
    if (r.winner?.model && !winners.has(r.winner.model)) winners.set(r.winner.model, r.winner.modelLabel || r.winner.model);
  }
  return winners;
}

function syncSideFilterOptions() {
  const tagVal = $('#sfTagBtn .select-value');
  if (tagVal) tagVal.textContent = sideFilter.tag ? `#${sideFilter.tag}` : 'Todas as etiquetas';
  const statusVal = $('#sfStatusBtn .select-value');
  if (statusVal) {
    const found = SIDE_STATUS_OPTS.find(([v]) => v === sideFilter.status);
    statusVal.textContent = found ? found[1] : 'Todos os status';
  }
  const winnerVal = $('#sfWinnerBtn .select-value');
  if (winnerVal) {
    const winners = sideWinnersMap();
    winnerVal.textContent = sideFilter.winner ? (winners.get(sideFilter.winner) || sideFilter.winner) : 'Qualquer vencedor';
  }
}

function renderTagBar(el, kind, itemId, initialTags = []) {
  if (!el) return;
  let list = [...initialTags];
  const draw = () => {
    el.innerHTML = list.map((t) =>
      `<span class="tag-chip">#${esc(t)}<button type="button" class="tag-chip-rm" data-tag-del="${esc(t)}" aria-label="Remover etiqueta ${esc(t)}"><svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg></button></span>`
    ).join('') + '<span class="tag-inline-edit"><input type="text" class="tag-add-input" placeholder="+ Etiqueta" aria-label="Adicionar etiqueta" autocomplete="off"></span>';
    const inp = $('.tag-add-input', el);
    const save = async (next) => {
      try {
        const res = await api(`/api/${kind}/${encodeURIComponent(itemId)}/tags`, { method: 'POST', body: { tags: next } });
        list = res.tags || next;
        if (kind === 'runs' && currentRun?.id === itemId) currentRun.tags = list;
        if (kind === 'suites' && currentSuite?.id === itemId) currentSuite.tags = list;
        draw();
        loadHistory();
      } catch (e) { toast(e.message, 'error'); }
    };
    const commitAdd = () => {
      const added = parseTagInput(inp.value);
      if (!added.length) return;
      save([...new Set([...list, ...added])].slice(0, 10));
    };
    enhanceCombobox(inp, () => tagsData.filter((t) => !list.includes(t.name)).map((t) => ({ value: t.name, label: `${t.name} (${t.count})` })));
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.defaultPrevented) { e.preventDefault(); commitAdd(); }
    });
    inp.addEventListener('change', () => {
      if (inp.value.trim()) commitAdd();
    });
    el.querySelectorAll('[data-tag-del]').forEach((b) => b.onclick = () => {
      const t = b.dataset.tagDel;
      save(list.filter((x) => x !== t));
    });
  };
  draw();
}

async function loadPresets() {
  try {
    const res = await api('/api/presets');
    presetsData = Array.isArray(res?.presets) ? res.presets : [];
    suggestedPresetsData = Array.isArray(res?.suggestions) ? res.suggestions : [];
  } catch { presetsData = []; suggestedPresetsData = []; }
  syncPresetSelect();
  if (!$('#presetsModal')?.classList.contains('hidden')) renderPresetsList();
}

function syncPresetSelect() {
  const sel = $('#presetSelect');
  if (!sel) return;
  const cur = sel.value;
  const mine = presetsData.length
    ? `<optgroup label="Minhas bancadas">${presetsData.map((p) => `<option value="${esc(p.id)}" ${p.id === cur ? 'selected' : ''}>${esc(p.name)}${p.isDefault ? ' (padrão)' : ''}</option>`).join('')}</optgroup>`
    : '';
  const suggs = suggestedPresetsData.length
    ? `<optgroup label="Sugestões">${suggestedPresetsData.map((p) => `<option value="${esc(p.id)}" ${p.id === cur ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</optgroup>`
    : '';
  sel.innerHTML = '<option value="">Bancadas salvas…</option>' + mine + suggs;
}

function applyPresetToForm(preset, { silent = false } = {}) {
  if (!preset) return;
  if ($('#newView').classList.contains('hidden')) {
    location.hash = '#/';
  }
  if (Array.isArray(preset.instances) && preset.instances.length) {
    $('#instances').innerHTML = '';
    preset.instances.forEach((i) => addInstanceRow({ ...i }));
  }
  if (preset.settings) {
    if (preset.settings.permissions) $('#permissions').value = preset.settings.permissions;
    if (preset.settings.timeoutMin) $('#timeoutMin').value = preset.settings.timeoutMin;
    if (preset.settings.schedule) $('#schedule').value = preset.settings.schedule;
    $('#measureQuota').checked = preset.settings.measureQuota !== false;
    if (preset.settings.repeats) $('#repeats').value = preset.settings.repeats;
    if (preset.settings.maxParallel != null) $('#maxParallel').value = preset.settings.maxParallel;
  }
  if (preset.rules != null && preset.rules !== '') $('#rules').value = preset.rules;
  if ($('#newTagsInput') && Array.isArray(preset.tags)) $('#newTagsInput').value = preset.tags.join(', ');
  if ($('#presetSelect')) $('#presetSelect').value = preset.id || '';
  syncParallelField();
  renderNeutrality();
  scheduleEstimate();
  if (!silent) {
    const missing = [...new Set((preset.instances || [])
      .map((i) => i.provider)
      .filter((p) => config?.availability?.[p] === false)
      .map((p) => config?.providers?.[p]?.label || p))];
    if (missing.length) {
      toast(`Bancada "${preset.name}" aplicada. Atenção: ${missing.join(', ')} não encontrado nesta máquina.`);
    } else {
      toast(`Bancada "${preset.name}" aplicada.`);
    }
  }
}

function openSavePresetModal(source) {
  if (source === 'run' && currentRun) {
    _presetDraft = {
      instances: currentRun.instances.filter((i) => !i.rep || i.rep === 1).map((i) => ({
        provider: i.provider, model: i.model, effort: i.effort, mode: i.mode,
        skills: i.skills || [], options: i.options || {}, ...(Array.isArray(i.plugins) ? { plugins: i.plugins } : {}),
      })),
      settings: currentRun.settings || {},
      tags: currentRun.tags || [],
      rules: currentRun.rules || '',
      defaultName: runName(currentRun),
    };
  } else {
    _presetDraft = {
      instances: readInstances(),
      settings: {
        permissions: $('#permissions').value, timeoutMin: Number($('#timeoutMin').value), schedule: $('#schedule').value,
        measureQuota: $('#measureQuota').checked, repeats: Number($('#repeats').value) || 1, maxParallel: Number($('#maxParallel').value) || 0,
      },
      tags: parseTagInput($('#newTagsInput')?.value),
      rules: $('#rules').value || '',
      defaultName: '',
    };
  }
  if (!_presetDraft.instances?.length) { toast('Adicione ao menos uma instância para salvar a bancada.', 'error'); return; }
  $('#spName').value = _presetDraft.defaultName || '';
  $('#spDesc').value = '';
  $('#spTags').value = (_presetDraft.tags || []).join(', ');
  $('#spIncludeRules').checked = false;
  $('#spDefault').checked = false;
  $('#spError').textContent = '';
  $('#savePresetModal').classList.remove('hidden');
  $('#spName').focus();
}

function renderPresetsList() {
  const ul = $('#presetsList');
  if (!ul) return;
  if (!presetsData.length) {
    ul.innerHTML = '<li class="c3 t-small">Nenhuma bancada salva ainda. Use "Salvar bancada" ao montar instâncias.</li>';
    return;
  }
  ul.innerHTML = presetsData.map((p, idx) => `<li class="preset-row" data-preset-id="${esc(p.id)}">
    <div class="preset-meta">
      <div class="preset-title">${esc(p.name)}${p.isDefault ? ' <span class="c2 t-caption">(padrão)</span>' : ''}</div>
      <div class="preset-sub">${p.instances.length} instância${p.instances.length === 1 ? '' : 's'}${p.description ? ` · ${esc(p.description)}` : ''}${p.tags?.length ? ` · ${p.tags.map((t) => `#${esc(t)}`).join(' ')}` : ''}</div>
    </div>
    <div class="preset-actions">
      <button type="button" class="btn btn-text t-caption" data-preset-act="apply">Usar</button>
      <button type="button" class="btn btn-text t-caption" data-preset-act="default">${p.isDefault ? 'Desmarcar padrão' : 'Definir padrão'}</button>
      <button type="button" class="btn btn-text t-caption" data-preset-act="dup">Duplicar</button>
      <button type="button" class="btn btn-text btn-icon" data-preset-act="up" ${idx === 0 ? 'disabled' : ''} aria-label="Mover para cima"><svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 10l4-4 4 4"/></svg></button>
      <button type="button" class="btn btn-text btn-icon" data-preset-act="down" ${idx === presetsData.length - 1 ? 'disabled' : ''} aria-label="Mover para baixo"><svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4 4-4"/></svg></button>
      <button type="button" class="btn btn-text danger t-caption" data-preset-act="delete">Excluir</button>
    </div>
  </li>`).join('');
}

function bindWave1Controls() {
  let searchTimer = null;
  $('#sideSearch')?.addEventListener('input', (e) => {
    sideFilter.q = e.target.value.trim().toLowerCase();
    clearTimeout(searchTimer);
    searchTimer = setTimeout(drawSidebar, 100);
  });
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      const hasModal = !!document.querySelector('.modal:not(.hidden), .dialog-backdrop:not(.hidden)');
      if (hasModal) return;
      e.preventDefault();
      $('#sideSearch')?.focus();
      $('#sideSearch')?.select();
    }
  });
  $('#sideFilterBtn')?.addEventListener('click', () => {
    const box = $('#sideFilterBox');
    const closed = box.classList.toggle('hidden');
    $('#sideFilterBtn').setAttribute('aria-expanded', String(!closed));
  });
  $('#sfTagBtn')?.addEventListener('click', (e) => {
    const btn = e.currentTarget;
    MMUI.popupList(btn, {
      label: 'Filtrar por etiqueta',
      options: [
        { value: '', label: 'Todas as etiquetas', selected: !sideFilter.tag },
        ...tagsData.map((t) => ({ value: t.name, label: `${t.name} (${t.count})`, selected: sideFilter.tag === t.name })),
      ],
      onChoose: (v) => { sideFilter.tag = v; syncSideFilterOptions(); drawSidebar(); },
    });
  });
  $('#sfStatusBtn')?.addEventListener('click', (e) => {
    const btn = e.currentTarget;
    MMUI.popupList(btn, {
      label: 'Filtrar por status',
      options: SIDE_STATUS_OPTS.map(([v, label]) => ({ value: v, label, selected: sideFilter.status === v })),
      onChoose: (v) => { sideFilter.status = v; syncSideFilterOptions(); drawSidebar(); },
    });
  });
  $('#sfWinnerBtn')?.addEventListener('click', (e) => {
    const btn = e.currentTarget;
    MMUI.popupList(btn, {
      label: 'Filtrar por vencedor',
      options: [
        { value: '', label: 'Qualquer vencedor', selected: !sideFilter.winner },
        ...[...sideWinnersMap().entries()].map(([m, lbl]) => ({ value: m, label: lbl, selected: sideFilter.winner === m })),
      ],
      onChoose: (v) => { sideFilter.winner = v; syncSideFilterOptions(); drawSidebar(); },
    });
  });
  $('#sfOnlyErrors')?.addEventListener('change', (e) => { sideFilter.onlyErrors = e.target.checked; drawSidebar(); });
  $('#sfClearBtn')?.addEventListener('click', () => {
    sideFilter.q = ''; sideFilter.tag = ''; sideFilter.status = ''; sideFilter.winner = ''; sideFilter.onlyErrors = false;
    $('#sideSearch').value = '';
    $('#sfOnlyErrors').checked = false;
    syncSideFilterOptions();
    drawSidebar();
  });

  $('#presetSelect')?.addEventListener('change', (e) => {
    const id = e.target.value;
    const p = [...presetsData, ...suggestedPresetsData].find((x) => x.id === id);
    if (p) applyPresetToForm(p);
  });
  $('#savePresetBtn')?.addEventListener('click', () => openSavePresetModal('new'));
  $('#saveRunPresetBtn')?.addEventListener('click', () => openSavePresetModal('run'));
  $('#managePresetsBtn')?.addEventListener('click', async () => {
    await loadPresets();
    renderPresetsList();
    $('#presetsModal').classList.remove('hidden');
  });
  $('#spConfirmBtn')?.addEventListener('click', async () => {
    const name = $('#spName').value.trim();
    if (!name) { $('#spError').textContent = 'Informe um nome para a bancada.'; return; }
    if (!_presetDraft) return;
    $('#spConfirmBtn').disabled = true; $('#spError').textContent = '';
    try {
      const saved = await api('/api/presets', {
        method: 'POST',
        body: {
          name,
          description: $('#spDesc').value.trim(),
          tags: parseTagInput($('#spTags').value),
          instances: _presetDraft.instances,
          settings: _presetDraft.settings,
          rules: $('#spIncludeRules').checked ? (_presetDraft.rules || '') : '',
          isDefault: $('#spDefault').checked,
        },
      });
      await loadPresets();
      if ($('#presetSelect')) $('#presetSelect').value = saved.id;
      $('#savePresetModal').classList.add('hidden');
      toast('Bancada salva.');
    } catch (e) { $('#spError').textContent = e.message; }
    finally { $('#spConfirmBtn').disabled = false; }
  });
  $('#presetsList')?.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-preset-act]');
    const li = e.target.closest('[data-preset-id]');
    if (!btn || !li) return;
    const id = li.dataset.presetId;
    const act = btn.dataset.presetAct;
    const idx = presetsData.findIndex((x) => x.id === id);
    const p = presetsData[idx];
    if (!p) return;
    try {
      if (act === 'apply') {
        applyPresetToForm(p);
        $('#presetsModal').classList.add('hidden');
      } else if (act === 'default') {
        await api(`/api/presets/${encodeURIComponent(id)}/update`, { method: 'POST', body: { isDefault: !p.isDefault } });
        await loadPresets();
      } else if (act === 'dup') {
        await api('/api/presets', { method: 'POST', body: { ...p, id: undefined, name: `${p.name} (cópia)`, isDefault: false } });
        await loadPresets();
      } else if (act === 'up' && idx > 0) {
        const order = presetsData.map((x) => x.id);
        [order[idx - 1], order[idx]] = [order[idx], order[idx - 1]];
        await api('/api/presets/reorder', { method: 'POST', body: { ids: order } });
        await loadPresets();
      } else if (act === 'down' && idx >= 0 && idx < presetsData.length - 1) {
        const order = presetsData.map((x) => x.id);
        [order[idx + 1], order[idx]] = [order[idx], order[idx + 1]];
        await api('/api/presets/reorder', { method: 'POST', body: { ids: order } });
        await loadPresets();
      } else if (act === 'delete') {
        await api(`/api/presets/${encodeURIComponent(id)}`, { method: 'DELETE' });
        await loadPresets();
      }
    } catch (err) { toast(err.message, 'error'); }
  });
}

// ---------------- EDITOR DE PROMPTS PRÓPRIOS ----------------
const DEFAULT_VERIFY_TPL = `const fs = require('fs');
const path = require('path');
const { createKit, assert } = require('../_lib/kit');

(async () => {
  const kit = createKit();
  await kit.check('Arquivo principal existe', () => {
    const file = path.join(kit.ws, 'index.html');
    assert(fs.existsSync(file), 'index.html não encontrado');
  });
  await kit.done();
})();
`;

let _cpFilter = 'all';
let _cpSelectedId = null;
let _cpDraft = null;
let _cpReadOnly = false;
let _nextNewPrefill = null;

function emptyCustomDraft() {
  return {
    id: null,
    source: 'custom',
    editable: true,
    title: '',
    category: 'Personalizado',
    type: 'web',
    difficulty: 'média',
    tags: [],
    body: '',
    followUps: [],
    checklist: [],
    fixtures: [],
    fixtureFiles: [],
    verifierKind: 'none',
    verifierConfig: { steps: [] },
    verifierScript: DEFAULT_VERIFY_TPL,
  };
}

async function reloadPromptsData() {
  try {
    config.prompts = await api('/api/prompts');
    renderPromptLib();
    renderSuitePick();
    updatePromptLibInfo();
    if ($('#promptsView') && !$('#promptsView').classList.contains('hidden')) {
      renderPromptsList();
      if (_cpSelectedId) {
        const cur = config.prompts.find((x) => x.id === _cpSelectedId);
        if (cur) loadPromptIntoEditor(cur);
      }
    }
  } catch {}
}

function cpRenderFollowUps() {
  const list = _cpDraft?.followUps || [];
  $('#cpFollowUpsCount').textContent = list.length ? `(${list.length})` : '';
  $('#cpFollowUpsList').innerHTML = list.map((txt, idx) => `
    <div class="cp-item-row" data-fu-idx="${idx}">
      <span class="c3 t-caption num">T${idx + 2}</span>
      <textarea rows="2" class="cp-fu-inp" ${idx >= 5 ? '' : ''} placeholder="Mensagem do turno ${idx + 2}" ${ _cpReadOnly ? 'disabled' : '' }>${esc(txt)}</textarea>
      ${_cpReadOnly ? '' : '<button type="button" class="btn btn-text btn-icon cp-fu-del" aria-label="Remover turno">' + ICON_X + '</button>'}
    </div>`).join('');
  $('#cpAddFollowUpBtn').disabled = _cpReadOnly || list.length >= 5;
}

function cpRenderChecklist() {
  const list = _cpDraft?.checklist || [];
  $('#cpChecklistList').innerHTML = list.length
    ? list.map((txt, idx) => `
      <div class="cp-item-row" data-ck-idx="${idx}">
        <span class="c3 t-caption num">${idx + 1}.</span>
        <input type="text" class="cp-ck-inp" value="${esc(txt)}" placeholder="Critério de avaliação oculto" ${_cpReadOnly ? 'disabled' : ''}>
        ${_cpReadOnly ? '' : '<button type="button" class="btn btn-text btn-icon cp-ck-del" aria-label="Remover critério">' + ICON_X + '</button>'}
      </div>`).join('')
    : '<span class="hint">Nenhum item na checklist ainda.</span>';
  $('#cpAddCheckBtn').disabled = _cpReadOnly;
}

function cpRenderFixtures() {
  const hasId = !!(_cpDraft?.id && _cpDraft.source === 'custom');
  const files = _cpDraft?.fixtureFiles?.length
    ? _cpDraft.fixtureFiles
    : (_cpDraft?.fixtures || []).map((p) => ({ path: p, size: null }));
  $('#cpFixturesHint').textContent = hasId
    ? 'Arquivos copiados para a pasta inicial de cada instância antes de começar.'
    : _cpReadOnly
      ? 'Arquivos da biblioteca oficial.'
      : 'Salve o prompt primeiro para anexar arquivos de entrada.';
  $('#cpFixtureAddBtn').disabled = _cpReadOnly || !hasId;
  $('#cpFixturesList').innerHTML = files.length
    ? files.map((f) => `
      <span class="cp-fixture-chip">
        <span class="num">${esc(f.path)}</span>
        ${f.size != null ? `<span class="c3">${esc(fmtBytes(f.size))}</span>` : ''}
        ${!_cpReadOnly && hasId ? `<button type="button" class="btn btn-text btn-icon cp-fx-del" data-fx-path="${esc(f.path)}" aria-label="Remover arquivo">${ICON_X}</button>` : ''}
      </span>`).join('')
    : '<span class="hint">Nenhum arquivo inicial anexado.</span>';
}

function cpRenderVerifier() {
  const vk = _cpDraft?.verifierKind || 'none';
  $$('#cpVerifierSeg button[data-vk]').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.vk === vk));
    b.disabled = _cpReadOnly;
  });
  $('#cpVerifierSeg')?._mm?.sync?.(false);
  $('#cpVerifierCommandBox').classList.toggle('hidden', vk !== 'command');
  $('#cpVerifierScriptBox').classList.toggle('hidden', vk !== 'script');
  $('#cpTestBox').classList.toggle('hidden', vk === 'none' || _cpReadOnly);

  const steps = _cpDraft?.verifierConfig?.steps || [];
  $('#cpVerifierSteps').innerHTML = steps.length
    ? steps.map((st, idx) => st.kind === 'file' ? `
      <div class="cp-step-card" data-step-idx="${idx}">
        <div class="cp-step-head">
          <strong>Check ${idx + 1} · Arquivo</strong>
          ${_cpReadOnly ? '' : '<button type="button" class="btn btn-text btn-icon cp-st-del" aria-label="Remover check">' + ICON_X + '</button>'}
        </div>
        <div class="cp-step-fields">
          <input type="text" data-st-field="name" value="${esc(st.name || '')}" placeholder="Nome do check" ${_cpReadOnly ? 'disabled' : ''}>
          <input type="text" data-st-field="path" value="${esc(st.path || '')}" placeholder="Caminho relativo (ex.: dist/out.json)" ${_cpReadOnly ? 'disabled' : ''}>
          <input type="number" data-st-field="minBytes" min="0" value="${Number(st.minBytes) || 0}" placeholder="Bytes mínimos" ${_cpReadOnly ? 'disabled' : ''}>
        </div>
        <label class="check t-small"><input type="checkbox" data-st-field="mustBeValidJson" ${st.mustBeValidJson ? 'checked' : ''} ${_cpReadOnly ? 'disabled' : ''}> Validar JSON válido</label>
      </div>` : `
      <div class="cp-step-card" data-step-idx="${idx}">
        <div class="cp-step-head">
          <strong>Check ${idx + 1} · Comando</strong>
          ${_cpReadOnly ? '' : '<button type="button" class="btn btn-text btn-icon cp-st-del" aria-label="Remover check">' + ICON_X + '</button>'}
        </div>
        <div class="cp-step-fields">
          <input type="text" data-st-field="name" value="${esc(st.name || '')}" placeholder="Nome do check" ${_cpReadOnly ? 'disabled' : ''}>
          <input type="text" data-st-field="command" value="${esc(st.command || '')}" placeholder="Comando (ex.: node test.js)" ${_cpReadOnly ? 'disabled' : ''}>
          <input type="number" data-st-field="expectedExitCode" value="${st.expectedExitCode ?? 0}" placeholder="Exit code esperado" ${_cpReadOnly ? 'disabled' : ''}>
          <input type="text" data-st-field="stdoutContains" value="${esc(st.stdoutContains || '')}" placeholder="Stdout contém (opcional)" ${_cpReadOnly ? 'disabled' : ''}>
          <input type="text" data-st-field="stdoutRegex" value="${esc(st.stdoutRegex || '')}" placeholder="Regex stdout (opcional)" ${_cpReadOnly ? 'disabled' : ''}>
          <input type="number" data-st-field="timeoutSec" min="1" max="180" value="${st.timeoutSec || 60}" placeholder="Timeout (s)" ${_cpReadOnly ? 'disabled' : ''}>
        </div>
      </div>`).join('')
    : '<span class="hint">Adicione ao menos um check de comando ou arquivo para validar a entrega.</span>';

  $('#cpAddCmdStepBtn').disabled = _cpReadOnly;
  $('#cpAddFileStepBtn').disabled = _cpReadOnly;
  $('#cpVerifierScript').value = _cpDraft?.verifierScript || '';
  $('#cpVerifierScript').disabled = _cpReadOnly;
  $('#cpInsertKitTplBtn').disabled = _cpReadOnly;
}

function cpSyncDraftFromDom() {
  if (!_cpDraft || _cpReadOnly) return;
  _cpDraft.title = $('#cpTitle').value.trim();
  _cpDraft.category = $('#cpCategory').value.trim() || 'Personalizado';
  _cpDraft.type = $('#cpType').value || 'web';
  _cpDraft.difficulty = $('#cpDifficulty').value || 'média';
  _cpDraft.tags = parseTagInput($('#cpTags').value);
  _cpDraft.body = $('#cpBody').value;
  _cpDraft.followUps = $$('#cpFollowUpsList .cp-fu-inp').map((el) => el.value.trim()).filter(Boolean);
  _cpDraft.checklist = $$('#cpChecklistList .cp-ck-inp').map((el) => el.value.trim()).filter(Boolean);
  _cpDraft.verifierScript = $('#cpVerifierScript').value;
  $$('#cpVerifierSteps .cp-step-card').forEach((card) => {
    const idx = Number(card.dataset.stepIdx);
    const st = _cpDraft.verifierConfig?.steps?.[idx];
    if (!st) return;
    card.querySelectorAll('[data-st-field]').forEach((inp) => {
      const k = inp.dataset.stField;
      if (inp.type === 'checkbox') st[k] = inp.checked;
      else if (inp.type === 'number') st[k] = Number(inp.value) || 0;
      else st[k] = inp.value;
    });
  });
}

function loadPromptIntoEditor(p) {
  _cpSelectedId = p?.id || null;
  _cpReadOnly = p?.source === 'builtin';
  _cpDraft = p ? {
    id: p.id || null,
    source: p.source || 'custom',
    editable: p.source !== 'builtin',
    title: p.title || '',
    category: p.category || 'Personalizado',
    type: p.type || 'web',
    difficulty: p.difficulty || 'média',
    tags: [...(p.tags || [])],
    body: p.body ?? p.prompt ?? '',
    followUps: [...(p.followUps || [])],
    checklist: [...(p.checklist || [])],
    fixtures: [...(p.fixtures || [])],
    fixtureFiles: [...(p.fixtureFiles || [])],
    verifierKind: p.verifierKind || (p.verify ? 'script' : 'none'),
    verifierConfig: JSON.parse(JSON.stringify(p.verifierConfig || { steps: [] })),
    verifierScript: p.verifierScript || (p.source === 'builtin' ? '// Verificador oficial em prompts/<id>/verify.js' : DEFAULT_VERIFY_TPL),
  } : emptyCustomDraft();

  $('#cpBuiltinNotice').classList.toggle('hidden', !_cpReadOnly);
  $('#cpTitle').value = _cpDraft.title;
  $('#cpCategory').value = _cpDraft.category;
  $('#cpType').value = _cpDraft.type;
  $('#cpDifficulty').value = _cpDraft.difficulty;
  $('#cpTags').value = (_cpDraft.tags || []).join(', ');
  $('#cpBody').value = _cpDraft.body;
  ['cpTitle', 'cpCategory', 'cpType', 'cpDifficulty', 'cpTags', 'cpBody'].forEach((id) => {
    const el = $('#' + id);
    el.disabled = _cpReadOnly;
    el._mm?.sync?.();
  });

  cpRenderFollowUps();
  cpRenderChecklist();
  cpRenderFixtures();
  cpRenderVerifier();
  $('#cpTestResult').classList.add('hidden');
  $('#cpEditorMsg').textContent = '';

  const isSavedCustom = !!(_cpDraft.id && !_cpReadOnly);
  $('#cpSaveBtn').classList.toggle('hidden', _cpReadOnly);
  $('#cpDeleteBtn').classList.toggle('hidden', !isSavedCustom);
  $('#cpExportBtn').classList.toggle('hidden', !_cpDraft.id);
  $('#cpDuplicateBtn').classList.toggle('hidden', !_cpDraft.id);
  $('#cpUseBtn').classList.toggle('hidden', false);
  renderPromptsList();
}

function renderPromptsList() {
  const listEl = $('#cpList');
  if (!listEl || !config?.prompts) return;
  const q = ($('#cpSearch')?.value || '').trim().toLowerCase();
  const rows = config.prompts.filter((p) => {
    if (_cpFilter === 'custom' && p.source !== 'custom') return false;
    if (_cpFilter === 'builtin' && p.source !== 'builtin') return false;
    if (q && !`${p.title} ${p.category} ${p.type} ${(p.tags || []).join(' ')}`.toLowerCase().includes(q)) return false;
    return true;
  });
  listEl.innerHTML = rows.length
    ? rows.map((p) => `
      <button type="button" class="cp-item${p.id === _cpSelectedId ? ' active' : ''}" data-cp-id="${esc(p.id)}" role="option" aria-selected="${p.id === _cpSelectedId}">
        <div class="cp-item-top">
          <span>${esc(p.title)}</span>
          <span class="cp-badge">${p.source === 'custom' ? 'Meu' : 'Biblioteca'}</span>
        </div>
        <div class="cp-item-sub">
          <span>${esc(p.category || 'Outros')}</span>
          ${p.verify ? '<span>· Verificador</span>' : ''}
          ${p.fixtures?.length ? `<span>· ${p.fixtures.length} entrada</span>` : ''}
        </div>
      </button>`).join('')
    : '<div class="c3 t-small">Nenhum prompt encontrado.</div>';
}

async function showPrompts() {
  showView('prompts');
  await reloadPromptsData();
  if (!_cpDraft) {
    const first = config.prompts.find((x) => x.source === 'custom') || config.prompts[0] || null;
    loadPromptIntoEditor(first);
  } else {
    renderPromptsList();
  }
}

function bindWave2PromptsControls() {
  $('#managePromptsBtn')?.addEventListener('click', () => { location.hash = '#/prompts'; });
  enhanceSelect($('#cpType'));
  enhanceSelect($('#cpDifficulty'));
  enhanceCombobox($('#cpCategory'), () => {
    const cats = [...new Set((config?.prompts || []).map((p) => p.category).filter(Boolean).concat(['Personalizado']))];
    return cats.map((c) => ({ value: c, label: c }));
  });
  MMUI.enhanceSegmented($('#cpFilterSeg'));
  MMUI.enhanceSegmented($('#cpVerifierSeg'));

  $('#cpSearch')?.addEventListener('input', renderPromptsList);
  $$('#cpFilterSeg button[data-cp-filter]').forEach((b) => b.addEventListener('click', () => {
    _cpFilter = b.dataset.cpFilter;
    $$('#cpFilterSeg button[data-cp-filter]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    $('#cpFilterSeg')?._mm?.sync?.(false);
    renderPromptsList();
  }));
  $('#cpList')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-cp-id]');
    if (!btn) return;
    const found = config.prompts.find((x) => x.id === btn.dataset.cpId);
    if (found) loadPromptIntoEditor(found);
  });
  $('#cpNewBtn')?.addEventListener('click', () => loadPromptIntoEditor(null));
  $('#cpImportBtn')?.addEventListener('click', () => $('#cpImportFile')?.click());
  $('#cpImportFile')?.addEventListener('change', async (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    try {
      const md = await f.text();
      const res = await api('/api/custom-prompts/import-md', { method: 'POST', body: { markdown: md, save: false } });
      const parsed = res.parsed;
      loadPromptIntoEditor({
        id: null, source: 'custom', editable: true,
        title: parsed.title, category: parsed.category, type: parsed.type, difficulty: parsed.difficulty,
        body: parsed.body, checklist: parsed.checklist || [], followUps: [], verifierKind: 'none', verifierConfig: { steps: [] }, verifierScript: DEFAULT_VERIFY_TPL,
      });
      toast('Arquivo .md importado no rascunho. Revise e clique em Salvar.');
    } catch (err) { toast(err.message, 'error'); }
  });

  $('#cpAddFollowUpBtn')?.addEventListener('click', () => {
    cpSyncDraftFromDom();
    if (!_cpDraft || _cpReadOnly || _cpDraft.followUps.length >= 5) return;
    _cpDraft.followUps.push('');
    cpRenderFollowUps();
  });
  $('#cpFollowUpsList')?.addEventListener('click', (e) => {
    const del = e.target.closest('.cp-fu-del');
    if (!del || _cpReadOnly) return;
    cpSyncDraftFromDom();
    const idx = Number(del.closest('[data-fu-idx]')?.dataset.fuIdx);
    _cpDraft.followUps.splice(idx, 1);
    cpRenderFollowUps();
  });

  $('#cpAddCheckBtn')?.addEventListener('click', () => {
    cpSyncDraftFromDom();
    if (!_cpDraft || _cpReadOnly) return;
    _cpDraft.checklist.push('');
    cpRenderChecklist();
  });
  $('#cpChecklistList')?.addEventListener('click', (e) => {
    const del = e.target.closest('.cp-ck-del');
    if (!del || _cpReadOnly) return;
    cpSyncDraftFromDom();
    const idx = Number(del.closest('[data-ck-idx]')?.dataset.ckIdx);
    _cpDraft.checklist.splice(idx, 1);
    cpRenderChecklist();
  });

  $$('#cpVerifierSeg button[data-vk]').forEach((b) => b.addEventListener('click', () => {
    if (_cpReadOnly) return;
    cpSyncDraftFromDom();
    _cpDraft.verifierKind = b.dataset.vk;
    cpRenderVerifier();
  }));
  $('#cpAddCmdStepBtn')?.addEventListener('click', () => {
    cpSyncDraftFromDom();
    _cpDraft.verifierConfig ||= { steps: [] };
    _cpDraft.verifierConfig.steps.push({ name: 'Testes passam', kind: 'command', command: 'node test.js', expectedExitCode: 0, timeoutSec: 60, stdoutContains: '', stdoutRegex: '' });
    cpRenderVerifier();
  });
  $('#cpAddFileStepBtn')?.addEventListener('click', () => {
    cpSyncDraftFromDom();
    _cpDraft.verifierConfig ||= { steps: [] };
    _cpDraft.verifierConfig.steps.push({ name: 'Arquivo de saída existe', kind: 'file', path: 'index.html', minBytes: 1, mustBeValidJson: false });
    cpRenderVerifier();
  });
  $('#cpVerifierSteps')?.addEventListener('click', (e) => {
    const del = e.target.closest('.cp-st-del');
    if (!del || _cpReadOnly) return;
    cpSyncDraftFromDom();
    const idx = Number(del.closest('[data-step-idx]')?.dataset.stepIdx);
    _cpDraft.verifierConfig.steps.splice(idx, 1);
    cpRenderVerifier();
  });
  $('#cpInsertKitTplBtn')?.addEventListener('click', () => {
    if (_cpReadOnly) return;
    $('#cpVerifierScript').value = DEFAULT_VERIFY_TPL;
    cpSyncDraftFromDom();
  });

  $('#cpFixtureAddBtn')?.addEventListener('click', () => $('#cpFixtureFile')?.click());
  $('#cpFixtureFile')?.addEventListener('change', async (e) => {
    const files = [...(e.target.files || [])];
    e.target.value = '';
    if (!files.length || !_cpDraft?.id) return;
    try {
      for (const f of files) {
        const buf = await f.arrayBuffer();
        const bytes = new Uint8Array(buf);
        let bin = '';
        for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        const res = await api(`/api/custom-prompts/${encodeURIComponent(_cpDraft.id)}/fixtures`, {
          method: 'POST', body: { path: f.name, encoding: 'base64', content: btoa(bin) },
        });
        _cpDraft.fixtureFiles = res.fixtures;
        _cpDraft.fixtures = res.fixtures.map((x) => x.path);
      }
      cpRenderFixtures();
      await reloadPromptsData();
      toast('Arquivos iniciais salvos.');
    } catch (err) { toast(err.message, 'error'); }
  });
  $('#cpFixturesList')?.addEventListener('click', async (e) => {
    const btn = e.target.closest('.cp-fx-del');
    if (!btn || !_cpDraft?.id) return;
    try {
      const res = await api(`/api/custom-prompts/${encodeURIComponent(_cpDraft.id)}/fixtures`, {
        method: 'DELETE', body: { path: btn.dataset.fxPath },
      });
      _cpDraft.fixtureFiles = res.fixtures;
      _cpDraft.fixtures = res.fixtures.map((x) => x.path);
      cpRenderFixtures();
      await reloadPromptsData();
    } catch (err) { toast(err.message, 'error'); }
  });

  const runVerifierTest = async (mode, targetDir) => {
    cpSyncDraftFromDom();
    const box = $('#cpTestResult');
    box.classList.remove('hidden');
    box.innerHTML = '<span class="c3">Executando verificador…</span>';
    try {
      const res = await api(`/api/custom-prompts/${encodeURIComponent(_cpDraft.id || 'draft')}/test-verifier`, {
        method: 'POST',
        body: {
          mode,
          targetDir,
          verifierKind: _cpDraft.verifierKind,
          verifierConfig: _cpDraft.verifierConfig,
          verifierScript: _cpDraft.verifierScript,
          withFixtures: true,
        },
      });
      const checksHtml = (res.checks || []).map((c) => `<div>${c.ok ? '<span class="text-ok">Passou</span>' : '<span class="danger">Falhou</span>'} · <strong>${esc(c.name)}</strong>${c.detail ? ` <span class="c3">— ${esc(c.detail)}</span>` : ''}</div>`).join('');
      box.innerHTML = `<div><strong>${res.ok ? `${res.passed}/${res.total} checks aprovados` : 'Falha na execução'}</strong> <span class="c3">(${fmtDur(res.durationMs)})</span></div>` +
        checksHtml +
        (res.error ? `<div class="error">${esc(res.error)}</div>` : '') +
        (res.stderr ? `<pre class="c3 t-caption">${esc(res.stderr)}</pre>` : '');
    } catch (err) {
      box.innerHTML = `<span class="error">${esc(err.message)}</span>`;
    }
  };
  $('#cpTestEmptyBtn')?.addEventListener('click', () => runVerifierTest('empty'));
  $('#cpTestDirBtn')?.addEventListener('click', async () => {
    if (window.crucibleDesktop?.pickFolder) {
      const picked = await window.crucibleDesktop.pickFolder();
      if (picked) runVerifierTest('dir', picked);
      return;
    }
    $('#cpTestDirWrap').classList.toggle('hidden');
  });
  $('#cpTestDirGoBtn')?.addEventListener('click', () => runVerifierTest('dir', $('#cpTestDirPath').value.trim()));

  $('#cpSaveBtn')?.addEventListener('click', async () => {
    cpSyncDraftFromDom();
    $('#cpEditorMsg').textContent = '';
    const payload = {
      title: _cpDraft.title,
      category: _cpDraft.category,
      type: _cpDraft.type,
      difficulty: _cpDraft.difficulty,
      tags: _cpDraft.tags,
      body: _cpDraft.body,
      followUps: _cpDraft.followUps,
      checklist: _cpDraft.checklist,
      verifierKind: _cpDraft.verifierKind,
      verifierConfig: _cpDraft.verifierConfig,
      verifierScript: _cpDraft.verifierScript,
    };
    try {
      const saved = _cpDraft.id
        ? await api(`/api/custom-prompts/${encodeURIComponent(_cpDraft.id)}/update`, { method: 'POST', body: payload })
        : await api('/api/custom-prompts', { method: 'POST', body: payload });
      await reloadPromptsData();
      loadPromptIntoEditor(saved);
      $('#cpEditorMsg').textContent = 'Salvo';
      toast('Prompt salvo.');
    } catch (err) {
      $('#cpEditorMsg').textContent = err.message;
      toast(err.message, 'error');
    }
  });

  const duplicateCurrent = async () => {
    const id = _cpDraft?.id;
    if (!id) return;
    try {
      const copy = await api(`/api/custom-prompts/${encodeURIComponent(id)}/duplicate`, { method: 'POST', body: {} });
      await reloadPromptsData();
      loadPromptIntoEditor(copy);
      toast('Prompt duplicado para edição.');
    } catch (err) { toast(err.message, 'error'); }
  };
  $('#cpDuplicateBuiltinBtn')?.addEventListener('click', duplicateCurrent);
  $('#cpDuplicateBtn')?.addEventListener('click', duplicateCurrent);
  $('#cpDeleteBtn')?.addEventListener('click', async () => {
    if (!_cpDraft?.id || !armConfirm($('#cpDeleteBtn'), 'Excluir prompt?')) return;
    try {
      await api(`/api/custom-prompts/${encodeURIComponent(_cpDraft.id)}`, { method: 'DELETE' });
      _cpSelectedId = null;
      _cpDraft = null;
      await reloadPromptsData();
      loadPromptIntoEditor(config.prompts.find((x) => x.source === 'custom') || config.prompts[0] || null);
      toast('Prompt excluído.');
    } catch (err) { toast(err.message, 'error'); }
  });
  $('#cpExportBtn')?.addEventListener('click', () => {
    if (!_cpDraft?.id) return;
    window.open(`/api/custom-prompts/${encodeURIComponent(_cpDraft.id)}/export`, '_blank', 'noopener');
  });
  $('#cpUseBtn')?.addEventListener('click', () => {
    cpSyncDraftFromDom();
    _nextNewPrefill = {
      prompt: _cpDraft?.body || '',
      promptId: _cpDraft?.id || '',
      followUps: _cpDraft?.followUps || [],
      tags: _cpDraft?.tags || [],
    };
    location.hash = '#/';
  });
}

// ---------------- ASSISTENTE DE TESTE A/B (1 CLIQUE) ----------------
function bindWave2AbControls() {
  let abAxis = 'skills';
  let abRuleVars = [];
  let abPromptVars = [];
  let abMcpVars = [];

  const abProv = $('#abProvider');
  const abModel = $('#abModel');
  const abEffort = $('#abEffort');
  if (!abProv || !abModel || !abEffort) return;

  enhanceSelect(abProv);
  enhanceSelect(abEffort);
  enhanceCombobox(abModel, () => (config?.providers?.[abProv.value]?.models || []).map((m) => ({ value: m.id, label: m.label })));
  MMUI.enhanceSegmented($('#abAxisSeg'));

  const syncAbEfforts = (preserve = true) => {
    const p = config?.providers?.[abProv.value];
    if (!p) return;
    const list = effortsForModel(p, abModel.value);
    const prev = preserve ? abEffort.value : '';
    abEffort.innerHTML = list?.length
      ? `<option value="">Padrão</option>` + list.map((e) => `<option>${esc(e)}</option>`).join('')
      : `<option value="">No modelo</option>`;
    abEffort.disabled = !list?.length;
    abEffort.value = list?.includes(prev) ? prev : '';
    abEffort._mm?.sync?.();
  };

  const syncAbMcpWarn = () => {
    const warn = $('#abMcpWarn');
    if (!warn) return;
    const notClaude = abProv.value !== 'claude';
    warn.classList.toggle('hidden', !notClaude);
    if (notClaude) {
      warn.textContent = `Aviso: apenas Claude Code suporta --strict-mcp-config --mcp-config com isolamento verificável. Em ${config?.providers?.[abProv.value]?.label || abProv.value} o isolamento de MCP é parcial.`;
    }
  };

  const renderAbAxis = () => {
    $$('#abAxisSeg button[data-ab-axis]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.abAxis === abAxis)));
    $('#abAxisSeg')?._mm?.sync?.(false);
    $('#abPaneSkills').classList.toggle('hidden', abAxis !== 'skills');
    $('#abPaneRules').classList.toggle('hidden', abAxis !== 'rules');
    $('#abPanePrompt').classList.toggle('hidden', abAxis !== 'prompt');
    $('#abPaneMcp').classList.toggle('hidden', abAxis !== 'mcp');
    syncAbMcpWarn();
  };

  const renderAbSkills = () => {
    const box = $('#abSkillsPick');
    if (!config?.skills?.length) {
      box.innerHTML = '<span class="hint">Nenhuma skill encontrada em skills/ do workspace ou do usuário.</span>';
      return;
    }
    box.innerHTML = config.skills.map((s, idx) => `
      <label class="pick-row" title="${esc(s.description || '')}">
        <span class="pick-meta"><span class="pick-name">${esc(s.name)}</span><span class="pick-src">${esc(s.source)}</span></span>
        <input type="checkbox" role="switch" class="switch switch-sm" data-ab-skill="${esc(s.id)}" ${idx < 2 ? 'checked' : ''}>
      </label>`).join('');
  };

  const renderAbRulesVars = () => {
    $('#abRulesList').innerHTML = abRuleVars.map((v, idx) => `
      <div class="ab-var-card" data-ab-rv="${idx}">
        <div class="ab-var-head">
          <input type="text" data-rv-label value="${esc(v.label)}" placeholder="Nome da variante" aria-label="Nome da variante">
          ${abRuleVars.length > 1 ? `<button type="button" class="btn btn-text btn-icon ab-rv-del" aria-label="Remover variante">${ICON_X}</button>` : ''}
        </div>
        <textarea rows="4" class="code" data-rv-text placeholder="Texto alternativo para CLAUDE.md / AGENTS.md">${esc(v.text)}</textarea>
      </div>`).join('');
  };

  const renderAbPromptVars = () => {
    const baseLines = splitLines($('#prompt').value || '');
    $('#abPromptList').innerHTML = abPromptVars.map((v, idx) => {
      const diff = myersDiff(baseLines, splitLines(v.text || '')).filter((d) => d.op !== ' ').length;
      return `
      <div class="ab-var-card" data-ab-pv="${idx}">
        <div class="ab-var-head">
          <input type="text" data-pv-label value="${esc(v.label)}" placeholder="Ex.: Prompt v2" aria-label="Nome da variante">
          <span class="c3 t-caption" data-pv-diff>${diff} alterações</span>
          ${abPromptVars.length > 1 ? `<button type="button" class="btn btn-text btn-icon ab-pv-del" aria-label="Remover variante">${ICON_X}</button>` : ''}
        </div>
        <textarea rows="4" data-pv-text placeholder="Texto alternativo do prompt">${esc(v.text)}</textarea>
      </div>`;
    }).join('');
  };

  const renderAbMcpVars = () => {
    $('#abMcpList').innerHTML = abMcpVars.map((v, idx) => `
      <div class="ab-var-card" data-ab-mv="${idx}">
        <div class="ab-var-head">
          <input type="text" data-mv-label value="${esc(v.label)}" placeholder="Ex.: Com MCP Playwright" aria-label="Nome da variante">
          ${abMcpVars.length > 1 ? `<button type="button" class="btn btn-text btn-icon ab-mv-del" aria-label="Remover variante">${ICON_X}</button>` : ''}
        </div>
        <textarea rows="5" class="mono cp-code" data-mv-json placeholder='{"mcpServers":{"meu-mcp":{"command":"node","args":["server.js"]}}}'>${esc(v.json)}</textarea>
      </div>`).join('');
  };

  const syncDomAbLists = () => {
    $$('#abRulesList [data-ab-rv]').forEach((el) => {
      const idx = Number(el.dataset.abRv);
      if (abRuleVars[idx]) {
        abRuleVars[idx].label = $('[data-rv-label]', el).value.trim() || `Regras v${idx + 2}`;
        abRuleVars[idx].text = $('[data-rv-text]', el).value;
      }
    });
    $$('#abPromptList [data-ab-pv]').forEach((el) => {
      const idx = Number(el.dataset.abPv);
      if (abPromptVars[idx]) {
        abPromptVars[idx].label = $('[data-pv-label]', el).value.trim() || `Prompt v${idx + 2}`;
        abPromptVars[idx].text = $('[data-pv-text]', el).value;
      }
    });
    $$('#abMcpList [data-ab-mv]').forEach((el) => {
      const idx = Number(el.dataset.abMv);
      if (abMcpVars[idx]) {
        abMcpVars[idx].label = $('[data-mv-label]', el).value.trim() || `Com MCP ${idx + 1}`;
        abMcpVars[idx].json = $('[data-mv-json]', el).value;
      }
    });
  };

  abProv.addEventListener('change', () => {
    const p = config.providers[abProv.value];
    abModel.value = p?.models?.[0]?.id || '';
    syncAbEfforts(false);
    syncAbMcpWarn();
  });
  abModel.addEventListener('input', () => syncAbEfforts(true));

  $$('#abAxisSeg button[data-ab-axis]').forEach((b) => b.addEventListener('click', () => {
    abAxis = b.dataset.abAxis;
    renderAbAxis();
  }));
  $('#abAddRuleVarBtn')?.addEventListener('click', () => {
    syncDomAbLists();
    abRuleVars.push({ label: `Regras v${abRuleVars.length + 2}`, text: $('#rules').value || '' });
    renderAbRulesVars();
  });
  $('#abRulesList')?.addEventListener('click', (e) => {
    const del = e.target.closest('.ab-rv-del');
    if (!del) return;
    syncDomAbLists();
    abRuleVars.splice(Number(del.closest('[data-ab-rv]').dataset.abRv), 1);
    renderAbRulesVars();
  });
  $('#abAddPromptVarBtn')?.addEventListener('click', () => {
    syncDomAbLists();
    abPromptVars.push({ label: `Prompt v${abPromptVars.length + 2}`, text: $('#prompt').value || '' });
    renderAbPromptVars();
  });
  $('#abPromptList')?.addEventListener('input', (e) => {
    if (!e.target.matches('[data-pv-text]')) return;
    const card = e.target.closest('[data-ab-pv]');
    const badge = $('[data-pv-diff]', card);
    if (badge) {
      const diff = myersDiff(splitLines($('#prompt').value || ''), splitLines(e.target.value || '')).filter((d) => d.op !== ' ').length;
      badge.textContent = `${diff} alterações`;
    }
  });
  $('#abPromptList')?.addEventListener('click', (e) => {
    const del = e.target.closest('.ab-pv-del');
    if (!del) return;
    syncDomAbLists();
    abPromptVars.splice(Number(del.closest('[data-ab-pv]').dataset.abPv), 1);
    renderAbPromptVars();
  });
  $('#abAddMcpVarBtn')?.addEventListener('click', () => {
    syncDomAbLists();
    abMcpVars.push({ label: `MCP ${abMcpVars.length + 1}`, json: '{\n  "mcpServers": {\n    "exemplo": { "command": "node", "args": ["mcp.js"] }\n  }\n}' });
    renderAbMcpVars();
  });
  $('#abMcpList')?.addEventListener('click', (e) => {
    const del = e.target.closest('.ab-mv-del');
    if (!del) return;
    syncDomAbLists();
    abMcpVars.splice(Number(del.closest('[data-ab-mv]').dataset.abMv), 1);
    renderAbMcpVars();
  });

  $('#abWizardBtn')?.addEventListener('click', () => {
    const last = readInstances().at(-1) || { provider: Object.keys(config.providers)[0] || 'claude', model: '', effort: '' };
    abProv.innerHTML = providerOptions(last.provider);
    abProv.value = last.provider;
    abProv._mm?.sync?.();
    const abNorm = normalizeUiModelEffort(config.providers[abProv.value], last.model || config.providers[abProv.value]?.models?.[0]?.id || '', last.effort);
    abModel.value = abNorm.model;
    syncAbEfforts(false);
    if (abNorm.effort) { abEffort.value = abNorm.effort; abEffort._mm?.sync?.(); }
    $('#abRepeats').value = $('#repeats').value || 1;
    $('#abError').textContent = '';

    renderAbSkills();
    if (!abRuleVars.length) abRuleVars = [{ label: 'Regras v2', text: ($('#rules').value || '') + '\n\nPrefira código simples e zero dependências externas.' }];
    if (!abPromptVars.length) abPromptVars = [{ label: 'Prompt v2', text: $('#prompt').value || '' }];
    if (!abMcpVars.length) abMcpVars = [{ label: 'Com MCP', json: '{\n  "mcpServers": {\n    "meu-mcp": { "command": "node", "args": ["server.js"] }\n  }\n}' }];
    renderAbRulesVars();
    renderAbPromptVars();
    renderAbMcpVars();
    renderAbAxis();
    $('#abModal').classList.remove('hidden');
  });

  const buildAbInstances = () => {
    syncDomAbLists();
    const provider = abProv.value;
    const model = abModel.value.trim();
    const effort = abEffort.value;
    const base = { provider, model, effort, options: {} };
    const out = [];
    if (abAxis === 'skills') {
      if ($('#abIncludeControl')?.checked) out.push({ ...base, mode: 'pure', skills: [], variantLabel: 'Controle (sem skill)' });
      const chosen = $$('#abSkillsPick input[data-ab-skill]:checked').map((x) => x.dataset.abSkill);
      for (const sid of chosen) {
        const sk = config.skills?.find((s) => s.id === sid);
        out.push({ ...base, mode: 'skills', skills: [sid], variantLabel: `Skill: ${sk?.name || sid.split('::')[1] || sid}` });
      }
      if (out.length < 2) throw new Error('Selecione ao menos duas variantes (ex.: Controle + uma Skill, ou duas Skills).');
    } else if (abAxis === 'rules') {
      out.push({ ...base, mode: 'pure', skills: [], variantLabel: 'Controle (regras atuais)' });
      for (const rv of abRuleVars) {
        out.push({ ...base, mode: 'pure', skills: [], variantLabel: rv.label, rulesOverride: rv.text });
      }
      if (out.length < 2) throw new Error('Adicione ao menos uma variante de regras.');
    } else if (abAxis === 'prompt') {
      out.push({ ...base, mode: 'pure', skills: [], variantLabel: 'Controle (prompt v1)' });
      for (const pv of abPromptVars) {
        if (!pv.text.trim()) throw new Error(`O texto de "${pv.label}" está vazio.`);
        out.push({ ...base, mode: 'pure', skills: [], variantLabel: pv.label, promptOverride: pv.text });
      }
      if (out.length < 2) throw new Error('Adicione ao menos uma variante de prompt.');
    } else if (abAxis === 'mcp') {
      out.push({ ...base, mode: 'pure', skills: [], variantLabel: 'Controle (sem MCP)', mcpConfig: { mode: 'none' } });
      for (const mv of abMcpVars) {
        let parsed;
        try { parsed = JSON.parse(mv.json); } catch { throw new Error(`JSON inválido em "${mv.label}".`); }
        const servers = parsed?.mcpServers && typeof parsed.mcpServers === 'object' ? parsed.mcpServers : parsed;
        if (!servers || typeof servers !== 'object' || !Object.keys(servers).length) {
          throw new Error(`Informe ao menos um servidor em "${mv.label}".`);
        }
        out.push({ ...base, mode: 'pure', skills: [], variantLabel: mv.label, mcpConfig: { mode: 'custom', servers } });
      }
    }
    return out;
  };

  const applyAb = () => {
    $('#abError').textContent = '';
    const built = buildAbInstances();
    const reps = Math.max(1, Math.min(20, Math.round(Number($('#abRepeats').value)) || 1));
    $('#repeats').value = reps;
    $('#instances').innerHTML = '';
    built.forEach(addInstanceRow);
    pendingExperiment = { type: 'ab', axis: abAxis };
    applyNewTab('main');
    renderNeutrality();
    scheduleEstimate();
    $('#abModal').classList.add('hidden');
  };

  $('#abApplyBtn')?.addEventListener('click', () => {
    try { applyAb(); toast('Bancada A/B aplicada.'); } catch (e) { $('#abError').textContent = e.message; }
  });
  $('#abRunNowBtn')?.addEventListener('click', async () => {
    try { applyAb(); await submitRun(); } catch (e) { $('#abError').textContent = e.message; }
  });
}

// ---------------- EXPORTAÇÃO DE RELATÓRIO VISUAL (SVG / PNG / MD / PDF) ----------------
function bindWave2ReportControls() {
  if (!$('#reportModal')) return;
  let reportTarget = { kind: 'run', id: '' };
  let aspect = 'landscape';
  let theme = MMUI.theme.effective() === 'light' ? 'light' : 'dark';
  let blind = false;
  let currentSvg = '';

  MMUI.enhanceSegmented($('#reportAspectSeg'));
  MMUI.enhanceSegmented($('#reportThemeSeg'));
  MMUI.enhanceSegmented($('#reportBlindSeg'));

  const buildReportUrl = (format) => {
    const base = reportTarget.kind === 'suite'
      ? `/api/suites/${encodeURIComponent(reportTarget.id)}/report`
      : `/api/runs/${encodeURIComponent(reportTarget.id)}/report`;
    return `${base}?format=${format}&blind=${blind ? 1 : 0}&theme=${theme}&aspect=${aspect}`;
  };

  const syncReportSegs = () => {
    $$('#reportAspectSeg button[data-rp-aspect]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.rpAspect === aspect)));
    $$('#reportThemeSeg button[data-rp-theme]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.rpTheme === theme)));
    $$('#reportBlindSeg button[data-rp-blind]').forEach((b) => b.setAttribute('aria-pressed', String((b.dataset.rpBlind === '1') === blind)));
    $('#reportAspectSeg')?._mm?.sync?.(false);
    $('#reportThemeSeg')?._mm?.sync?.(false);
    $('#reportBlindSeg')?._mm?.sync?.(false);
  };

  const refreshReportPreview = async () => {
    if (!reportTarget.id) return;
    $('#reportError').textContent = '';
    try {
      const res = await fetch(buildReportUrl('svg'));
      if (!res.ok) throw new Error(`Falha HTTP ${res.status}`);
      currentSvg = await res.text();
      $('#reportSvgPreview').innerHTML = currentSvg;
    } catch (e) {
      $('#reportError').textContent = e.message;
    }
  };

  const openReportModal = (kind, id, initialBlind = false) => {
    if (!id) return;
    reportTarget = { kind, id };
    blind = !!initialBlind;
    theme = MMUI.theme.effective() === 'light' ? 'light' : 'dark';
    syncReportSegs();
    $('#reportModal').classList.remove('hidden');
    refreshReportPreview();
  };

  const svgToPngBlob = async () => {
    if (!currentSvg) await refreshReportPreview();
    await document.fonts?.ready?.catch(() => {});
    const svgEl = $('#reportSvgPreview svg');
    const w = Number(svgEl?.getAttribute('width')) || (aspect === 'portrait' ? 1080 : 1200);
    const h = Number(svgEl?.getAttribute('height')) || (aspect === 'portrait' ? 1350 : 675);
    const blob = new Blob([currentSvg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    try {
      const img = await new Promise((resolve, reject) => {
        const i = new Image();
        i.onload = () => resolve(i);
        i.onerror = () => reject(new Error('Falha ao rasterizar SVG.'));
        i.src = url;
      });
      const canvas = document.createElement('canvas');
      canvas.width = w * 2;
      canvas.height = h * 2;
      const ctx = canvas.getContext('2d');
      ctx.scale(2, 2);
      ctx.drawImage(img, 0, 0, w, h);
      return await new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Falha ao gerar PNG.'))), 'image/png'));
    } finally {
      URL.revokeObjectURL(url);
    }
  };

  $('#reportBtn')?.addEventListener('click', () => currentRun && openReportModal('run', currentRun.id, !!isBlind()));
  $('#suiteReportBtn')?.addEventListener('click', () => currentSuite && openReportModal('suite', currentSuite.id, false));

  $$('#reportAspectSeg button[data-rp-aspect]').forEach((b) => b.addEventListener('click', () => {
    aspect = b.dataset.rpAspect; syncReportSegs(); refreshReportPreview();
  }));
  $$('#reportThemeSeg button[data-rp-theme]').forEach((b) => b.addEventListener('click', () => {
    theme = b.dataset.rpTheme; syncReportSegs(); refreshReportPreview();
  }));
  $$('#reportBlindSeg button[data-rp-blind]').forEach((b) => b.addEventListener('click', () => {
    blind = b.dataset.rpBlind === '1'; syncReportSegs(); refreshReportPreview();
  }));

  $('#reportDownloadPngBtn')?.addEventListener('click', async () => {
    try {
      const png = await svgToPngBlob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(png);
      a.download = `crucible-${reportTarget.id}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      toast('PNG 2× baixado.');
    } catch (e) { $('#reportError').textContent = e.message; }
  });

  $('#reportCopyPngBtn')?.addEventListener('click', async () => {
    try {
      const png = await svgToPngBlob();
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
      toast('Imagem copiada para a área de transferência.');
    } catch (e) { $('#reportError').textContent = e.message || 'Falha ao copiar imagem.'; }
  });

  $('#reportCopyMdBtn')?.addEventListener('click', async () => {
    try {
      const md = await (await fetch(buildReportUrl('md'))).text();
      await navigator.clipboard.writeText(md);
      toast('Markdown copiado.');
    } catch (e) { $('#reportError').textContent = e.message; }
  });

  $('#reportDownloadMdBtn')?.addEventListener('click', async () => {
    try {
      const md = await (await fetch(buildReportUrl('md'))).text();
      const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `crucible-${reportTarget.id}.md`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } catch (e) { $('#reportError').textContent = e.message; }
  });

  $('#reportExportPdfBtn')?.addEventListener('click', async () => {
    try {
      const reportUrl = buildReportUrl('html');
      if (window.crucibleDesktop?.exportPdf) {
        const res = await window.crucibleDesktop.exportPdf({ reportUrl, defaultFilename: `crucible-${reportTarget.id}.pdf` });
        if (res?.ok) toast('PDF exportado.');
        else if (res && !res.canceled) toast(res.error || 'Falha ao exportar PDF.', 'error');
        return;
      }
      const win = window.open(reportUrl, '_blank', 'noopener');
      if (win) win.addEventListener('load', () => win.print());
    } catch (e) { $('#reportError').textContent = e.message; }
  });
}

// ---------------- ROTEAMENTO ----------------
function route() {
  closeModals();
  const m = location.hash.match(/^#\/run\/(.+)$/);
  const sm = location.hash.match(/^#\/suite\/(.+)$/);
  const setm = location.hash.match(/^#\/settings(?:\/([a-z]+))?$/);
  if (m) showRun(decodeURIComponent(m[1]));
  else if (sm) showSuite(decodeURIComponent(sm[1]));
  else if (location.hash === '#/prompts') showPrompts();
  else if (location.hash === '#/history') showHistory();
  else if (setm) showSettings(setm[1]);
  else {
    const prefill = _nextNewPrefill;
    _nextNewPrefill = null;
    showNew(prefill);
  }
}

function renderGuardrailsSettings() {
  const gr = config?.guardrails || {};
  const reg = gr.regression || {};
  const setVal = (id, v) => { const el = $(id); if (el) el.value = v != null ? String(v) : ''; };
  setVal('#grMaxRunCostUsd', gr.maxRunCostUsd);
  setVal('#grMaxSuiteCostUsd', gr.maxSuiteCostUsd);
  setVal('#grMaxClaudeQuota5hPct', gr.maxClaudeQuota5hPct);
  setVal('#grMaxRunQuotaDeltaPp', gr.maxRunQuotaDeltaPp);
  setVal('#grWarnAtPct', Math.round((gr.warnAtRatio ?? 0.8) * 100));
  if ($('#grBudgetAction')) {
    $('#grBudgetAction').value = gr.budgetAction || 'pause_queue';
    $('#grBudgetAction')._mm?.sync?.();
  }
  if ($('#grRegEnabled')) $('#grRegEnabled').checked = reg.enabled !== false;
  setVal('#grMinBaselineRuns', reg.minBaselineRuns ?? 2);
  setVal('#grTestDropPp', reg.testDropPp ?? 10);
  setVal('#grCostJumpPct', reg.costJumpPct ?? 35);
  setVal('#grTimeJumpPct', reg.timeJumpPct ?? 50);
  setVal('#grScoreDrop', reg.scoreDrop ?? 1.0);
  if ($('#grRegThresholds')) {
    const off = $('#grRegEnabled') && !$('#grRegEnabled').checked;
    $('#grRegThresholds').style.opacity = off ? '0.5' : '1';
  }
}

async function loadGuardrailsSettings() {
  try {
    const gr = await api('/api/settings/guardrails');
    if (config) config.guardrails = gr;
    renderGuardrailsSettings();
  } catch {}
}

async function loadBaselines() {
  const listEl = $('#grBaselinesList');
  if (!listEl) return;
  try {
    const res = await api('/api/baselines');
    const items = res?.baselines || [];
    if (!items.length) {
      listEl.innerHTML = '<span class="t-small c3">Nenhuma baseline fixada ainda. Você pode fixar qualquer execução em um alerta de regressão.</span>';
      return;
    }
    listEl.innerHTML = items.map((b) => {
      const m = b.metrics || {};
      const parts = [
        m.testPct != null ? `Testes ${Math.round(m.testPct)}%` : '',
        m.cost != null ? `Custo ${fmtUsd(m.cost)}` : '',
        m.durationMs != null ? `Tempo ${fmtDur(m.durationMs)}` : '',
        m.score != null ? `Nota ${fmtScore(m.score)}` : '',
      ].filter(Boolean).join(' · ');
      return `<div class="baseline-row">
        <div class="stack-xs" style="min-width:0">
          <div class="t-small strong-text" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(b.configKey)}</div>
          <div class="t-caption c3">${esc(parts || b.promptKey)}</div>
        </div>
        <button type="button" class="btn btn-text danger" data-del-baseline="${esc(b.id)}">Remover</button>
      </div>`;
    }).join('');
  } catch {
    listEl.innerHTML = '<span class="t-small c3">Não foi possível carregar as baselines.</span>';
  }
}

function bindWave3GuardrailsControls() {
  $('#suiteNotice')?.addEventListener('click', async (e) => {
    const b = e.target.closest('#resumeSuiteIgnoreBudgetBtn');
    if (!b || !currentSuite) return;
    b.disabled = true;
    try {
      await api(`/api/suites/${encodeURIComponent(currentSuite.id)}/resume`, { method: 'POST', body: { ignoreBudget: true } });
      await refreshSuiteSoon();
      await loadHistory();
      toast('Suíte retomada ignorando teto.');
    } catch (err) {
      alert(err.message);
      b.disabled = false;
    }
  });

  $('#grRegEnabled')?.addEventListener('change', () => {
    if ($('#grRegThresholds')) $('#grRegThresholds').style.opacity = $('#grRegEnabled').checked ? '1' : '0.5';
  });

  $('#grSaveBtn')?.addEventListener('click', async () => {
    const btn = $('#grSaveBtn');
    const st = $('#grStatus');
    btn.disabled = true;
    if (st) st.textContent = '';
    try {
      const warnPct = Math.max(10, Math.min(99, Number($('#grWarnAtPct')?.value) || 80));
      const payload = {
        maxRunCostUsd: cleanPosNum($('#grMaxRunCostUsd')?.value),
        maxSuiteCostUsd: cleanPosNum($('#grMaxSuiteCostUsd')?.value),
        maxClaudeQuota5hPct: cleanPosNum($('#grMaxClaudeQuota5hPct')?.value),
        maxRunQuotaDeltaPp: cleanPosNum($('#grMaxRunQuotaDeltaPp')?.value),
        warnAtRatio: warnPct / 100,
        budgetAction: $('#grBudgetAction')?.value || 'pause_queue',
        regression: {
          enabled: $('#grRegEnabled') ? $('#grRegEnabled').checked : true,
          minBaselineRuns: Number($('#grMinBaselineRuns')?.value) || 2,
          testDropPp: Number($('#grTestDropPp')?.value) || 10,
          costJumpPct: Number($('#grCostJumpPct')?.value) || 35,
          timeJumpPct: Number($('#grTimeJumpPct')?.value) || 50,
          scoreDrop: Number($('#grScoreDrop')?.value) || 1.0,
        },
      };
      const saved = await api('/api/settings/guardrails', { method: 'POST', body: payload });
      if (config) config.guardrails = saved;
      renderGuardrailsSettings();
      updateEstimate();
      if (st) st.textContent = 'Limites salvos.';
      toast('Limites salvos');
    } catch (e) {
      if (st) st.textContent = e.message;
    } finally {
      btn.disabled = false;
    }
  });

  $('#grBaselinesList')?.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-del-baseline]');
    if (!b) return;
    b.disabled = true;
    try {
      await api(`/api/baselines/${encodeURIComponent(b.dataset.delBaseline)}`, { method: 'DELETE' });
      await loadBaselines();
      toast('Baseline removida');
    } catch (err) {
      alert(err.message);
      b.disabled = false;
    }
  });

  $('#hArenaH2hBtn')?.addEventListener('click', () => {
    const box = $('#hArenaH2hBox');
    if (!box || !arenaLeaderboardData?.leaderboard?.length) return;
    const willShow = box.classList.contains('hidden');
    box.classList.toggle('hidden', !willShow);
    $('#hArenaH2hBtn').textContent = willShow ? 'Ocultar confrontos' : 'Ver confrontos diretos';
    if (willShow) renderH2hTableHtml(box, arenaLeaderboardData.leaderboard, arenaLeaderboardData.headToHead);
  });
}

let arenaSubmitting = false;
async function loadArenaState() {
  if (!currentRun || currentRun.instances.length < 2) return;
  try {
    const res = await api(`/api/runs/${encodeURIComponent(currentRun.id)}/arena`);
    arenaState = res;
    if (!arenaCurrentPair || !currentRun.instances.some((i) => i.id === arenaCurrentPair.instA) || !currentRun.instances.some((i) => i.id === arenaCurrentPair.instB)) {
      arenaCurrentPair = res.nextPair || null;
    }
  } catch {
    arenaState = { votes: [], nextPair: null, leaderboard: [], headToHead: {}, progress: { uniquePairsVoted: 0, totalPairs: 0, totalVotes: 0 } };
  }
  renderArenaTab();
}

function renderArenaPaneContent(stageEl, inst) {
  if (!stageEl || !inst || !currentRun) return;
  if (arenaContentMode === 'preview') {
    const v = viewOf(inst);
    if (!v) {
      stageEl.innerHTML = `<div class="thumb-placeholder"><strong>Sem preview visual</strong><span>${esc(inst.status === 'done' ? 'Tente a aba Arquivos ou Testes.' : 'Aguardando execução.')}</span></div>`;
      return;
    }
    const curKey = `${inst.id}|${v.kind}|${v.path || ''}|${arenaDeviceWidth}`;
    if (stageEl.dataset.arenaStageKey === curKey && $('iframe', stageEl)) return;
    stageEl.dataset.arenaStageKey = curKey;
    MMOut.renderStage(stageEl, inst, v, (p) => previewUrl(inst, p), getText(inst), { width: arenaDeviceWidth, fmtDateTime });
    return;
  }
  delete stageEl.dataset.arenaStageKey;
  if (arenaContentMode === 'tests') {
    const v = inst.verify;
    if (!v) {
      stageEl.innerHTML = '<div class="thumb-placeholder"><strong>Sem testes automáticos</strong><span>Este prompt não define verificador.</span></div>';
      return;
    }
    if (v.status === 'error') {
      stageEl.innerHTML = `<pre class="text-danger">${esc(v.error || 'Erro ao rodar verificação.')}</pre>`;
      return;
    }
    if (v.status !== 'done') {
      stageEl.innerHTML = '<div class="thumb-placeholder"><strong>Verificação em andamento</strong></div>';
      return;
    }
    const rows = (v.checks || []).map((c) => `<tr><td>${c.ok ? '<span class="st done">Passou</span>' : '<span class="st err">Falhou</span>'}</td><td class="strong">${esc(c.name)}</td><td class="c3">${esc(c.detail || '')}</td></tr>`).join('');
    stageEl.innerHTML = `<div style="padding:var(--s3)"><p class="t-small strong-text">${v.passed} de ${v.total} testes passaram</p><table style="margin-top:var(--s2)"><tbody>${rows}</tbody></table></div>`;
    return;
  }
  if (arenaContentMode === 'files') {
    if (blindMask().inspect) {
      stageEl.innerHTML = '<div class="thumb-placeholder"><strong>Arquivos ocultos às cegas</strong><span>Desative a opção nas configurações se quiser inspecionar arquivos aqui.</span></div>';
      return;
    }
    if (currentRun.workspacePurged) {
      stageEl.innerHTML = '<div class="thumb-placeholder"><strong>Workspaces limpos</strong></div>';
      return;
    }
    stageEl.innerHTML = '<pre class="c3">Carregando arquivos…</pre>';
    api(`/api/runs/${encodeURIComponent(currentRun.id)}/${encodeURIComponent(inst.id)}/files`).then((files) => {
      if (runViewMode !== 'arena' || arenaContentMode !== 'files') return;
      stageEl.innerHTML = `<pre>${esc((files || []).map((f) => `${f.path}  ${dec((f.size / 1024).toFixed(1))} KB`).join('\n') || 'Nenhum arquivo.')}</pre>`;
    }).catch(() => {
      stageEl.innerHTML = '<pre class="c3">Não foi possível listar arquivos.</pre>';
    });
    return;
  }
  if (arenaContentMode === 'prompt') {
    const prText = inst.promptOverride || currentRun.prompt || '';
    stageEl.innerHTML = `<pre>${esc(prText)}</pre>`;
  }
}

function renderArenaTab() {
  if (!currentRun || runViewMode !== 'arena') return;
  const st = arenaState || { votes: [], nextPair: null, leaderboard: [], headToHead: {}, progress: { uniquePairsVoted: 0, totalPairs: 0, totalVotes: 0 } };
  const prog = st.progress || { uniquePairsVoted: 0, totalPairs: 0, totalVotes: 0 };
  if ($('#arenaProgressText')) {
    $('#arenaProgressText').textContent = `${prog.uniquePairsVoted} de ${prog.totalPairs} pares julgados${prog.totalVotes > prog.uniquePairsVoted ? ` (${prog.totalVotes} votos)` : ''}`;
  }
  $$('#arenaContentSeg button[data-arena-content]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.arenaContent === arenaContentMode)));
  $('#arenaContentSeg')?._mm?.sync?.(false);
  $$('#arenaDeviceSeg button[data-arena-device]').forEach((b) => {
    const w = b.dataset.arenaDevice === 'mobile' ? '390px' : b.dataset.arenaDevice === 'tablet' ? '768px' : '100%';
    b.setAttribute('aria-pressed', String(w === arenaDeviceWidth));
  });
  $('#arenaDeviceSeg')?.classList.toggle('hidden', arenaContentMode !== 'preview');
  $('#arenaDeviceSeg')?._mm?.sync?.(false);

  const pair = arenaCurrentPair;
  const instA = pair ? currentRun.instances.find((i) => i.id === pair.instA) : null;
  const instB = pair ? currentRun.instances.find((i) => i.id === pair.instB) : null;
  const battleBox = $('#arenaBattleBox');
  const emptyBox = $('#arenaEmptyBox');

  if (!instA || !instB) {
    battleBox?.classList.add('hidden');
    if (emptyBox) {
      emptyBox.textContent = 'Ainda não há duas instâncias prontas para comparar na Arena.';
      emptyBox.classList.remove('hidden');
    }
  } else {
    emptyBox?.classList.add('hidden');
    battleBox?.classList.remove('hidden');
    const showId = arenaRevealed && !isBlind();
    if ($('#arenaLeftTitle')) $('#arenaLeftTitle').textContent = showId ? instTitle(instA) : 'Esquerda';
    if ($('#arenaRightTitle')) $('#arenaRightTitle').textContent = showId ? instTitle(instB) : 'Direita';
    if ($('#arenaLeftMeta')) $('#arenaLeftMeta').textContent = showId ? instSub(instA) : '';
    if ($('#arenaRightMeta')) $('#arenaRightMeta').textContent = showId ? instSub(instB) : '';
    renderArenaPaneContent($('#arenaLeftStage'), instA);
    renderArenaPaneContent($('#arenaRightStage'), instB);
  }

  if ($('#arenaUndoBtn')) $('#arenaUndoBtn').disabled = !(st.votes && st.votes.length);
  const allVoted = prog.totalPairs > 0 && prog.uniquePairsVoted >= prog.totalPairs;
  const showResults = (arenaRevealed || allVoted) && Array.isArray(st.leaderboard) && st.leaderboard.length > 0 && (st.votes?.length > 0);
  const resPanel = $('#arenaResultPanel');
  if (resPanel) {
    resPanel.classList.toggle('hidden', !showResults);
    if (showResults) {
      const blindNow = isBlind() && !arenaRevealed;
      const nameOf = (e) => (blindNow ? (e.blindLabel || 'Modelo') : (e.variantLabel || `${e.modelLabel || e.model || e.id}${e.effort ? ` · ${e.effort}` : ''}`));
      if ($('#arenaResultNote')) {
        $('#arenaResultNote').textContent = blindNow
          ? 'Todos os pares julgados · clique em Revelar placar para mostrar os modelos'
          : `${st.votes.length} ${st.votes.length === 1 ? 'voto registrado' : 'votos registrados'} nesta execução`;
      }
      $('#arenaBoardTable').innerHTML = `<thead><tr><th class="r">Posição</th><th>Modelo</th><th class="r">Elo (± IC 95%)</th><th class="r">Batalhas</th><th class="r">V / E / D</th><th class="r">Win rate</th></tr></thead><tbody>` +
        st.leaderboard.map((e, idx) => `<tr>
          <td class="r num">${idx + 1}</td>
          <td class="strong">${esc(nameOf(e))}${!blindNow ? ` <span class="c3">${esc(MODE_LABEL[e.mode] || e.mode || '')}</span>` : ''}</td>
          <td class="r num">${e.elo}${e.ciHalf ? ` <span class="c3">±${e.ciHalf}</span>` : ''}</td>
          <td class="r num">${e.battles}</td>
          <td class="r num">${e.wins} / ${e.ties} / ${e.losses}</td>
          <td class="r num">${e.winRate != null ? `${Math.round(e.winRate * 100)}%` : '—'}</td>
        </tr>`).join('') + '</tbody>';
      const h2h = st.headToHead || {};
      $('#arenaH2hTable').innerHTML = `<thead><tr><th>Confronto</th>${st.leaderboard.map((e) => `<th class="r">${esc(nameOf(e))}</th>`).join('')}</tr></thead><tbody>` +
        st.leaderboard.map((row) => `<tr><td class="strong">${esc(nameOf(row))}</td>${st.leaderboard.map((col) => {
          if (row.id === col.id) return '<td class="r c3">—</td>';
          const c = h2h?.[row.id]?.[col.id];
          if (!c || (!c.wins && !c.ties && !c.losses && !c.bothBad)) return '<td class="r c3">0</td>';
          return `<td class="r num">${c.wins}-${c.ties}-${c.losses}</td>`;
        }).join('')}</tr>`).join('') + '</tbody>';
    }
  }
  if ($('#arenaRevealBtn')) {
    $('#arenaRevealBtn').textContent = arenaRevealed && !isBlind() ? 'Ocultar placar' : 'Revelar placar';
  }
}

async function submitArenaVote(winner) {
  if (arenaSubmitting || !currentRun || !arenaCurrentPair) return;
  arenaSubmitting = true;
  try {
    const res = await api(`/api/runs/${encodeURIComponent(currentRun.id)}/arena/vote`, {
      method: 'POST',
      body: { instA: arenaCurrentPair.instA, instB: arenaCurrentPair.instB, winner, blind: !!isBlind() },
    });
    arenaState = res;
    arenaCurrentPair = res.nextPair || null;
    renderArenaTab();
    loadHistory();
  } catch (e) {
    toast(e.message || 'Erro ao registrar voto');
  } finally {
    arenaSubmitting = false;
  }
}

async function undoArenaVote() {
  if (arenaSubmitting || !currentRun || !arenaState?.votes?.length) return;
  const last = arenaState.votes[arenaState.votes.length - 1];
  if (!last?.id) return;
  arenaSubmitting = true;
  try {
    const res = await api(`/api/runs/${encodeURIComponent(currentRun.id)}/arena/votes/${encodeURIComponent(last.id)}`, { method: 'DELETE' });
    arenaState = res;
    arenaCurrentPair = res.nextPair || null;
    renderArenaTab();
    loadHistory();
  } catch (e) {
    toast(e.message || 'Erro ao desfazer voto');
  } finally {
    arenaSubmitting = false;
  }
}

function skipArenaPair() {
  if (!currentRun || currentRun.instances.length < 2) return;
  const done = currentRun.instances.filter((i) => i.status === 'done');
  const settled = currentRun.instances.filter((i) => !ACTIVE_ST.has(i.status));
  const pool = (done.length >= 2 ? done : settled.length >= 2 ? settled : currentRun.instances).map((i) => i.id);
  if (pool.length < 2) return;
  const pairs = [];
  for (let i = 0; i < pool.length; i++) {
    for (let j = i + 1; j < pool.length; j++) pairs.push([pool[i], pool[j]]);
  }
  const curKey = arenaCurrentPair ? [arenaCurrentPair.instA, arenaCurrentPair.instB].sort().join('::') : '';
  const others = pairs.filter((pr) => pr.slice().sort().join('::') !== curKey);
  const pick = others.length ? others[Math.floor(Math.random() * others.length)] : pairs[0];
  const flip = Math.random() >= 0.5;
  arenaCurrentPair = { instA: flip ? pick[1] : pick[0], instB: flip ? pick[0] : pick[1] };
  renderArenaTab();
}

function bindWave3ArenaControls() {
  MMUI.enhanceSegmented($('#arenaContentSeg'));
  MMUI.enhanceSegmented($('#arenaDeviceSeg'));
  $$('#arenaContentSeg button[data-arena-content]').forEach((b) => {
    b.onclick = () => {
      arenaContentMode = b.dataset.arenaContent;
      renderArenaTab();
    };
  });
  $$('#arenaDeviceSeg button[data-arena-device]').forEach((b) => {
    b.onclick = () => {
      arenaDeviceWidth = b.dataset.arenaDevice === 'mobile' ? '390px' : b.dataset.arenaDevice === 'tablet' ? '768px' : '100%';
      renderArenaTab();
    };
  });
  $$('#arenaVerdictBar button[data-arena-vote]').forEach((b) => {
    b.onclick = () => submitArenaVote(b.dataset.arenaVote);
  });
  $('#arenaSkipBtn')?.addEventListener('click', skipArenaPair);
  $('#arenaUndoBtn')?.addEventListener('click', undoArenaVote);
  $('#arenaRevealBtn')?.addEventListener('click', () => {
    if (!currentRun) return;
    if (arenaRevealed && !isBlind()) {
      arenaRevealed = false;
      renderArenaTab();
      return;
    }
    arenaRevealed = true;
    if (isBlind()) {
      store.set(`mm.blindOn.${currentRun.id}`, false);
      renderBlindBtn(true);
      renderCards();
    } else {
      renderArenaTab();
    }
  });
  document.addEventListener('keydown', (e) => {
    if ($('#runView')?.classList.contains('hidden') || runViewMode !== 'arena') return;
    if ($('.modal:not(.hidden), .dialog-backdrop:not(.hidden)')) return;
    if (e.target.closest('input, textarea, select, [contenteditable]')) return;
    if (e.key === '1') { e.preventDefault(); submitArenaVote('a'); }
    else if (e.key === '2') { e.preventDefault(); submitArenaVote('tie'); }
    else if (e.key === '3') { e.preventDefault(); submitArenaVote('b'); }
    else if (e.key === '4') { e.preventDefault(); submitArenaVote('both_bad'); }
    else if (e.key === 's' || e.key === 'S') { e.preventDefault(); skipArenaPair(); }
    else if (e.key === 'z' || e.key === 'Z') { e.preventDefault(); undoArenaVote(); }
  });
}

(async function init() {
  if (window.crucibleDesktop?.isDesktop) {
    document.documentElement.classList.add('is-desktop');
    if (!$('.desktop-dragbar')) {
      const bar = document.createElement('div');
      bar.className = 'desktop-dragbar';
      bar.setAttribute('aria-hidden', 'true');
      document.body.prepend(bar);
    }
  }
  MMUI.enhanceSegmented($('#themeSeg'));
  MMUI.enhanceSegmented($('#prefQuotaModeSeg'));
  renderThemeSeg(true);
  renderPerfPrefs();
  $$('#themeSeg button[data-theme-opt]').forEach((b) => b.onclick = () => {
    const opt = b.dataset.themeOpt;
    MMUI.theme.set(opt);
    renderThemeSeg();
    toast('Tema atualizado');
  });
  document.addEventListener('mm-theme', () => renderThemeSeg());
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    renderThemeSeg();
    window.crucibleDesktop?.setTitleBarTheme?.(MMUI.theme.effective());
  });

  config = await api('/api/config');
  config.quota ||= {};
  store.hydrate(config.settings || {});
  renderPerfPrefs();
  if (config.settings && config.settings['ui.theme']) {
    const t = config.settings['ui.theme'];
    if ((MMUI.theme.stored() || 'dark') !== t) MMUI.theme.set(t);
  }
  window.crucibleDesktop?.setTitleBarTheme?.(MMUI.theme.effective());
  document.addEventListener('mm-theme', (e) => {
    store.set('ui.theme', MMUI.theme.stored() || 'dark');
    if (!$('#onboardingView') || $('#onboardingView').classList.contains('hidden')) {
      window.crucibleDesktop?.setTitleBarTheme?.(e.detail);
    }
  });
  config.prompts = await api('/api/prompts');
  ['promptLib', 'permissions', 'schedule', 'runSort', 'hProvider', 'hPrompt', 'hCategory', 'hPeriod', 'hRankBy', 'hQualityAxis', 'previewView', 'diffA', 'diffB', 'hTag', 'hStatus', 'hWinner', 'presetSelect', 'grBudgetAction', 'voiceModelSelect', 'voiceLangSelect'].forEach((id) => { const el = $('#' + id); if (el) enhanceSelect(el); });
  if (typeof initVoiceUi === 'function') initVoiceUi(config.voice);
  MMUI.enhanceSegmented($('#newViewSeg'));
  $$('#newViewSeg button[data-new-tab]').forEach((b) => b.onclick = () => applyNewTab(b.dataset.newTab));
  applyNewTab('main');
  MMUI.enhanceSegmented($('#runViewSeg'));
  MMUI.enhanceSegmented($('#deviceSeg'));
  renderPromptLib();
  $('#promptLib').onchange = (e) => selectLibPrompt(e.target.value);
  $('#prompt').addEventListener('input', updatePromptLibInfo);
  renderQuotaBox();
  $('#rules').value = config.rules;
  $('#resetRules').onclick = () => { $('#rules').value = config.rules; };
  $('#addInstBtn').onclick = () => {
    const first = readInstances()[0];
    addInstanceRow(
      first ? { provider: first.provider, model: first.model, effort: first.effort, mode: first.mode === 'full' ? 'full' : 'pure', skills: [], plugins: [] } : {},
      { prepend: true },
    );
  };
  $('#tripleBtn').onclick = () => {
    const first = readInstances()[0];
    if (!first) return;
    $$('#instances .inst-row')[0].remove();
    const defaultSkills = first.skills?.length ? first.skills : (config.skills?.length ? [config.skills[0].id] : []);
    ['full', 'skills', 'pure'].forEach((mode) => addInstanceRow({
      ...first,
      mode,
      skills: mode === 'skills' ? defaultSkills : [],
      plugins: first.plugins || [],
      ...(mode === 'skills' && !first.skills?.length ? { _openSkills: true } : {}),
    }, { prepend: true }));
  };
  $('#runBtn').onclick = submitRun;
  ['permissions', 'timeoutMin', 'schedule'].forEach((id) => $('#' + id).addEventListener('change', renderNeutrality));
  // Suíte, turnos seguintes, limite de simultâneas e estimativa.
  renderSuitePick();
  $('#suiteToggle').onchange = syncSuiteMode;
  $('#suitePick').addEventListener('change', () => { store.set('mm.suitePick', readSuitePick()); updateSuiteHint(); scheduleEstimate(); });
  $('#suiteVerified').onclick = () => setPick((p) => !!p?.verify);
  $('#suiteAll').onclick = () => setPick(() => true);
  $('#suiteNone').onclick = () => setPick(() => false);
  $('#addTurnBtn').onclick = () => { const row = addFollowUp(); if (row) $('textarea', row).focus(); };
  $('#schedule').addEventListener('change', syncParallelField);
  ['promptLib', 'repeats', 'runMaxCostUsd', 'runMaxQuota5hPct'].forEach((id) => $('#' + id)?.addEventListener('change', scheduleEstimate));
  ['runMaxCostUsd', 'runMaxQuota5hPct'].forEach((id) => $('#' + id)?.addEventListener('input', scheduleEstimate));
  $('#prompt').addEventListener('input', scheduleEstimate);
  $('#instances').addEventListener('change', scheduleEstimate);
  $('#instances').addEventListener('input', scheduleEstimate);
  new MutationObserver(scheduleEstimate).observe($('#instances'), { childList: true });
  $('#shareList').addEventListener('click', (e) => { const b = e.target.closest('[data-votes]'); if (b) showVotes(b); });
  bindWave1Controls();
  bindWave2PromptsControls();
  bindWave2AbControls();
  bindWave2ReportControls();
  bindWave3GuardrailsControls();
  bindWave3ArenaControls();
  bindWave4Controls();
  connectEvents();
  if (window.crucibleDesktop?.updates) {
    window.crucibleDesktop.updates.onState(renderUpdateState);
    renderUpdatesCard();
  }
  await Promise.all([loadPresets(), loadHistory(), loadGitRepos(), loadSchedules()]);
  window.addEventListener('hashchange', route);
  route();
  const hasAnyData = (side.data?.runs?.length || 0) > 0 || (side.data?.suites?.length || 0) > 0;
  if (!config.skipOnboarding && !store.get('ui.onboardingDone', false)) {
    if (hasAnyData) store.set('ui.onboardingDone', true);
    else openOnboarding(0);
  }
})();

// ---------------- ONDA 4: WORKTREE GIT E AGENDAMENTO ----------------
let wsMode = 'clean';
let gitReposData = [];
let gitLastInspected = null;
let schedulesData = [];
let schedMode = 'on_quota_reset';
let schedDayValues = [];

function setWsMode(next) {
  wsMode = next === 'git' ? 'git' : 'clean';
  $$('#wsModeSeg button[data-ws-mode]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.wsMode === wsMode)));
  $('#wsModeSeg')?._mm?.sync?.(false);
  $('#gitRepoPanel')?.classList.toggle('hidden', wsMode !== 'git');
}

function applyGitInspectInfo(info) {
  gitLastInspected = info || null;
  const sum = $('#gitRepoSummary');
  const refsRow = $('#gitRefsRow');
  const dirtyWrap = $('#gitDirtyWrap');
  if (!info || !info.ok) {
    sum?.classList.add('hidden');
    if (refsRow) refsRow.innerHTML = '';
    dirtyWrap?.classList.add('hidden');
    if ($('#gitIncludeDirty')) $('#gitIncludeDirty').checked = false;
    return;
  }
  if (sum) {
    const dirtyTxt = info.dirty ? `${info.dirtyCount} ${info.dirtyCount === 1 ? 'alteração não commitada' : 'alterações não commitadas'}` : 'limpo';
    const claudeTxt = info.hasRuleFiles?.claude ? ' · CLAUDE.md detectado' : '';
    sum.textContent = `${info.branch} · ${info.shortSha} · ${dirtyTxt}${claudeTxt}`;
    sum.classList.remove('hidden');
  }
  if (refsRow) {
    const refs = ['HEAD', ...(info.refs || []).filter((r) => r !== 'HEAD')].slice(0, 8);
    refsRow.innerHTML = refs.map((r) => `<button type="button" class="git-ref-chip" data-git-ref="${esc(r)}">${esc(r)}</button>`).join('');
  }
  if (dirtyWrap) {
    dirtyWrap.classList.toggle('hidden', !info.dirty);
    if (!info.dirty && $('#gitIncludeDirty')) $('#gitIncludeDirty').checked = false;
  }
}

function renderGitRepoControls() {
  const sel = $('#gitRepoSelect');
  if (sel) {
    const prev = sel.value;
    const opts = gitReposData.map((r) => `<option value="${esc(r.id)}">${esc(r.name)}${r.branch ? ` (${esc(r.branch)} · ${esc(r.shortSha || '')})` : ''}</option>`);
    opts.push('<option value="__custom__">Outra pasta no computador…</option>');
    sel.innerHTML = opts.join('');
    if (prev && (prev === '__custom__' || gitReposData.some((r) => r.id === prev))) {
      sel.value = prev;
    } else if (gitReposData.length) {
      sel.value = gitReposData[0].id;
    } else {
      sel.value = '__custom__';
    }
    syncGitSelectionUi();
  }
  const authBox = $('#gitAuthorizedList');
  if (authBox) {
    authBox.innerHTML = gitReposData.length
      ? gitReposData.map((r) => `<div class="baseline-row">
          <div style="min-width:0">
            <div class="strong-text t-small">${esc(r.name)} ${r.exists === false ? '<span class="text-danger">· pasta ausente</span>' : ''}</div>
            <div class="c3 t-caption mono">${esc(r.path || '')} ${r.branch ? `· ${esc(r.branch)} (${esc(r.shortSha || '')})` : ''}</div>
          </div>
          <button type="button" class="btn btn-text danger" data-del-git-repo="${esc(r.id)}">Remover</button>
        </div>`).join('')
      : '<p class="hint">Nenhum repositório autorizado ainda.</p>';
  }
}

async function syncGitSelectionUi() {
  const sel = $('#gitRepoSelect');
  if (!sel) return;
  const isCustom = !sel.value || sel.value === '__custom__';
  $('#gitCustomPathRow')?.classList.toggle('hidden', !isCustom);
  if (!isCustom) {
    const repo = gitReposData.find((r) => r.id === sel.value);
    if (repo?.path) {
      try { applyGitInspectInfo(await api('/api/git/inspect', { method: 'POST', body: { path: repo.path } })); }
      catch { applyGitInspectInfo(null); }
    } else if (repo) {
      applyGitInspectInfo({ ok: true, branch: repo.branch || 'HEAD', shortSha: repo.shortSha || '', dirty: repo.dirty, dirtyCount: repo.dirtyCount || 0, hasRuleFiles: repo.hasRuleFiles, refs: repo.branch ? [repo.branch] : [] });
    }
  } else {
    const custom = ($('#gitCustomPath')?.value || '').trim();
    if (!custom) applyGitInspectInfo(null);
  }
}

async function loadGitRepos() {
  try {
    const res = await api('/api/git/repos');
    gitReposData = Array.isArray(res?.repos) ? res.repos : [];
    renderGitRepoControls();
  } catch {}
}

function setSchedMode(next) {
  schedMode = ['on_quota_reset', 'at_time', 'window'].includes(next) ? next : 'on_quota_reset';
  $$('#schedModeSeg button[data-sched-mode]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.schedMode === schedMode)));
  $('#schedModeSeg')?._mm?.sync?.(false);
  $('#schedPaneQuota')?.classList.toggle('hidden', schedMode !== 'on_quota_reset');
  $('#schedPaneTime')?.classList.toggle('hidden', schedMode !== 'at_time');
  $('#schedPaneWindow')?.classList.toggle('hidden', schedMode !== 'window');
}

function populateScheduleTimeSelects() {
  const daySel = $('#schedDaySel');
  const hourSel = $('#schedHourSel');
  const minSel = $('#schedMinSel');
  const wsSel = $('#schedWinStartSel');
  const weSel = $('#schedWinEndSel');
  if (daySel && !daySel.options.length) {
    const now = new Date();
    schedDayValues = [];
    const opts = [];
    for (let k = 0; k < 7; k++) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + k);
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const lbl = k === 0 ? 'Hoje' : k === 1 ? 'Amanhã' : `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
      schedDayValues.push(iso);
      opts.push(`<option value="${iso}">${lbl}</option>`);
    }
    daySel.innerHTML = opts.join('');
  }
  if (hourSel && !hourSel.options.length) {
    hourSel.innerHTML = Array.from({ length: 24 }, (_, h) => {
      const v = String(h).padStart(2, '0');
      return `<option value="${v}">${v}h</option>`;
    }).join('');
    hourSel.value = '23';
  }
  if (minSel && !minSel.options.length) {
    minSel.innerHTML = ['00', '15', '30', '45'].map((m) => `<option value="${m}">${m} min</option>`).join('');
    minSel.value = '00';
  }
  if (wsSel && !wsSel.options.length) {
    wsSel.innerHTML = ['20:00', '21:00', '22:00', '23:00', '00:00', '01:00', '02:00'].map((t) => `<option value="${t}">${t}</option>`).join('');
    wsSel.value = '23:00';
  }
  if (weSel && !weSel.options.length) {
    weSel.innerHTML = ['05:00', '06:00', '07:00', '08:00', '09:00', '10:00'].map((t) => `<option value="${t}">${t}</option>`).join('');
    weSel.value = '07:00';
  }
}

function applySchedQuickPreset(kind) {
  populateScheduleTimeSelects();
  const now = new Date();
  let target;
  if (kind === 'today23') {
    target = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 0, 0, 0);
    if (target.getTime() <= now.getTime()) target.setDate(target.getDate() + 1);
  } else if (kind === 'dawn02') {
    target = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 2, 0, 0, 0);
    if (target.getTime() <= now.getTime()) target.setDate(target.getDate() + 1);
  } else {
    const t = new Date(now.getTime() + 3600000);
    const roundedMin = Math.ceil(t.getMinutes() / 15) * 15;
    target = new Date(t.getFullYear(), t.getMonth(), t.getDate(), t.getHours(), roundedMin, 0, 0);
  }
  const iso = `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, '0')}-${String(target.getDate()).padStart(2, '0')}`;
  if ($('#schedDaySel') && [...$('#schedDaySel').options].some((o) => o.value === iso)) $('#schedDaySel').value = iso;
  if ($('#schedHourSel')) $('#schedHourSel').value = String(target.getHours()).padStart(2, '0');
  const m = String(Math.floor(target.getMinutes() / 15) * 15).padStart(2, '0');
  if ($('#schedMinSel')) $('#schedMinSel').value = m;
}

function updateScheduleQuotaHint() {
  const hint = $('#schedQuotaNextHint');
  if (!hint) return;
  const c5 = config?.quota?.claude?.windows?.five_hour;
  const cx = config?.quota?.codex?.windows?.['codex.primary'] || Object.values(config?.quota?.codex?.windows || {})[0];
  const parts = [];
  if (c5) {
    const pct = Math.round((c5.utilization || 0) * 100);
    const rst = c5.resetsAt ? new Date(c5.resetsAt * 1000).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '';
    parts.push(`Claude 5h: ${pct}% usada${rst ? ` (reset previsto às ${rst})` : ''}`);
  }
  if (cx) {
    const pct = Math.round((cx.utilization || 0) * 100);
    const rst = cx.resetsAt ? new Date(cx.resetsAt * 1000).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '';
    parts.push(`Codex: ${pct}% usada${rst ? ` (reset às ${rst})` : ''}`);
  }
  hint.textContent = parts.length
    ? `${parts.join(' · ')}. Inicia assim que a cota ficar abaixo do limiar configurado.`
    : 'Aguarda automaticamente a próxima janela livre conforme a cota de cada provedor.';
}

function formatSchedStatus(job) {
  switch (job.status) {
    case 'pending': return { txt: 'Na fila', cls: '' };
    case 'waiting_quota': return { txt: 'Aguardando cota 5h', cls: 'wait' };
    case 'waiting_window': return { txt: 'Aguardando janela', cls: 'wait' };
    case 'running': return { txt: 'Rodando', cls: 'run' };
    case 'paused': return { txt: 'Pausado', cls: '' };
    case 'done': return { txt: 'Concluído', cls: 'ok' };
    case 'cancelled': return { txt: 'Cancelado', cls: '' };
    case 'failed': return { txt: 'Falhou', cls: 'err' };
    default: return { txt: job.status, cls: '' };
  }
}

function formatCountdownShort(iso) {
  if (!iso) return '';
  const diff = Date.parse(iso) - Date.now();
  if (!Number.isFinite(diff)) return '';
  const dt = new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  if (diff <= 0) return `previsto ${dt}`;
  const mins = Math.round(diff / 60000);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `às ${dt} (em ${h > 0 ? `${h}h` : ''}${String(m).padStart(2, '0')}m)`;
}

function renderSchedulesList(jobs = schedulesData) {
  schedulesData = Array.isArray(jobs) ? jobs : [];
  const pendingCount = schedulesData.filter((j) => ['pending', 'waiting_quota', 'waiting_window', 'running', 'paused'].includes(j.status)).length;
  const navBtn = $('#schedulesNavBtn');
  const navCnt = $('#schedulesNavCount');
  if (navCnt) navCnt.textContent = String(pendingCount || schedulesData.length);
  if (navBtn) navBtn.classList.toggle('hidden', schedulesData.length === 0);

  const listEl = $('#schedulesList');
  if (!listEl) return;
  if (!schedulesData.length) {
    listEl.innerHTML = '<p class="hint">Nenhum agendamento na fila.</p>';
    return;
  }
  listEl.innerHTML = schedulesData.map((j) => {
    const st = formatSchedStatus(j);
    const kindLbl = j.kind === 'suite' ? 'Suíte' : 'Benchmark';
    const schedDesc = j.scheduleKind === 'window'
      ? `Janela ${j.windowStart} > ${j.windowEnd}`
      : j.scheduleKind === 'at_time'
        ? formatCountdownShort(j.scheduledAt)
        : `Reset cota 5h ${j.nextCheckAt ? `· ${formatCountdownShort(j.nextCheckAt)}` : ''}`;
    const openHref = j.resultSuiteId ? `#/suite/${encodeURIComponent(j.resultSuiteId)}` : j.resultRunId ? `#/run/${encodeURIComponent(j.resultRunId)}` : '';
    const isFinished = ['done', 'cancelled', 'failed'].includes(j.status);
    return `<div class="sched-job-card" data-sched-id="${esc(j.id)}">
      <div class="sched-job-head">
        <div>
          <span class="strong-text">${esc(j.title || 'Agendamento')}</span>
          <span class="t-caption c3"> · ${kindLbl}</span>
        </div>
        <span class="st ${st.cls}">${esc(st.txt)}</span>
      </div>
      <div class="t-caption c3">${esc(schedDesc)}${j.lastError ? ` · ${esc(j.lastError)}` : ''}</div>
      <div class="sched-job-actions">
        ${openHref ? `<a class="btn btn-text" href="${openHref}" data-dialog-close>Abrir resultado</a>` : ''}
        ${!isFinished && j.status !== 'running' ? `<button type="button" class="btn btn-text" data-sched-act="run-now">Rodar agora</button>` : ''}
        ${j.status === 'paused' ? `<button type="button" class="btn btn-text" data-sched-act="resume">Retomar</button>` : ''}
        ${['pending', 'waiting_quota', 'waiting_window'].includes(j.status) ? `<button type="button" class="btn btn-text" data-sched-act="pause">Pausar</button>` : ''}
        ${!isFinished ? `<button type="button" class="btn btn-text danger" data-sched-act="cancel">Cancelar</button>` : `<button type="button" class="btn btn-text danger" data-sched-act="delete">Excluir</button>`}
      </div>
    </div>`;
  }).join('');
}

async function loadSchedules() {
  try {
    const res = await api('/api/schedules');
    renderSchedulesList(res?.jobs || []);
  } catch {}
}

function bindWave4Controls() {
  ['gitRepoSelect', 'gitRulesStrategy', 'schedDaySel', 'schedHourSel', 'schedMinSel', 'schedWinStartSel', 'schedWinEndSel', 'schedMissedSel']
    .forEach((id) => { const el = $('#' + id); if (el) enhanceSelect(el); });

  const wsSeg = $('#wsModeSeg');
  if (wsSeg) {
    MMUI.enhanceSegmented(wsSeg);
    $$('#wsModeSeg button[data-ws-mode]').forEach((b) => b.addEventListener('click', () => setWsMode(b.dataset.wsMode)));
  }

  $('#gitRepoSelect')?.addEventListener('change', syncGitSelectionUi);
  $('#gitRefsRow')?.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-git-ref]');
    if (chip && $('#gitRefInput')) $('#gitRefInput').value = chip.dataset.gitRef;
  });

  const inspectCustom = async (pathStr) => {
    if (!pathStr) return;
    try {
      const info = await api('/api/git/inspect', { method: 'POST', body: { path: pathStr } });
      if ($('#gitCustomPath')) $('#gitCustomPath').value = info.root;
      applyGitInspectInfo(info);
    } catch (e) {
      applyGitInspectInfo(null);
      toast(e.message, 'error');
    }
  };

  $('#gitBrowseBtn')?.addEventListener('click', async () => {
    if (window.crucibleDesktop?.pickFolder) {
      const pick = await window.crucibleDesktop.pickFolder('Escolha um repositório Git');
      if (!pick || pick.cancelled || !pick.folderPath) return;
      if ($('#gitRepoSelect')) $('#gitRepoSelect').value = '__custom__';
      $('#gitCustomPathRow')?.classList.remove('hidden');
      if ($('#gitCustomPath')) $('#gitCustomPath').value = pick.folderPath;
      await inspectCustom(pick.folderPath);
    } else {
      if ($('#gitRepoSelect')) $('#gitRepoSelect').value = '__custom__';
      $('#gitCustomPathRow')?.classList.remove('hidden');
      $('#gitCustomPath')?.focus();
    }
  });
  $('#gitInspectBtn')?.addEventListener('click', () => inspectCustom(($('#gitCustomPath')?.value || '').trim()));

  $('#gitAddAuthorizedBtn')?.addEventListener('click', async () => {
    if (window.crucibleDesktop?.pickFolder) {
      const pick = await window.crucibleDesktop.pickFolder('Autorizar repositório Git');
      if (!pick || pick.cancelled || !pick.folderPath) return;
      try {
        await api('/api/git/repos', { method: 'POST', body: { path: pick.folderPath } });
        await loadGitRepos();
        toast('Repositório autorizado');
      } catch (e) { toast(e.message, 'error'); }
    } else {
      $('#gitAddInlineBox')?.classList.remove('hidden');
      $('#gitAddPathInput')?.focus();
    }
  });
  $('#gitAddCancelBtn')?.addEventListener('click', () => $('#gitAddInlineBox')?.classList.add('hidden'));
  $('#gitAddConfirmBtn')?.addEventListener('click', async () => {
    const p = ($('#gitAddPathInput')?.value || '').trim();
    if (!p) return toast('Informe o caminho da pasta Git', 'error');
    try {
      await api('/api/git/repos', { method: 'POST', body: { path: p } });
      $('#gitAddPathInput').value = '';
      $('#gitAddInlineBox')?.classList.add('hidden');
      await loadGitRepos();
      toast('Repositório autorizado');
    } catch (e) { toast(e.message, 'error'); }
  });
  $('#gitAuthorizedList')?.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-del-git-repo]');
    if (!btn) return;
    if (!armConfirm(btn, 'Confirmar?')) return;
    try {
      await api(`/api/git/repos/${encodeURIComponent(btn.dataset.delGitRepo)}`, { method: 'DELETE' });
      await loadGitRepos();
      toast('Repositório removido');
    } catch (err) { toast(err.message, 'error'); }
  });
  $('#gitPruneOrphansBtn')?.addEventListener('click', async () => {
    const b = $('#gitPruneOrphansBtn');
    b.disabled = true;
    try {
      const res = await api('/api/git/prune', { method: 'POST' });
      if ($('#gitPruneStatus')) $('#gitPruneStatus').textContent = `${res.pruned || 0} worktree(s) órfão(s) limpo(s) em ${res.checked || 0} repositório(s).`;
      toast('Limpeza concluída');
    } catch (e) { toast(e.message, 'error'); }
    finally { b.disabled = false; }
  });

  const scSeg = $('#schedModeSeg');
  if (scSeg) {
    MMUI.enhanceSegmented(scSeg);
    $$('#schedModeSeg button[data-sched-mode]').forEach((b) => b.addEventListener('click', () => setSchedMode(b.dataset.schedMode)));
  }
  $$('[data-sched-quick]').forEach((b) => b.addEventListener('click', () => applySchedQuickPreset(b.dataset.schedQuick)));

  $('#scheduleBtn')?.addEventListener('click', () => {
    $('#formError').textContent = '';
    const { suite, body } = collectRunPayload();
    const errMsg = validateRunPayload({ suite, body });
    if (errMsg) return ($('#formError').textContent = errMsg);
    populateScheduleTimeSelects();
    applySchedQuickPreset('today23');
    updateScheduleQuotaHint();
    if ($('#schedError')) $('#schedError').textContent = '';
    if ($('#schedTitleInput')) {
      $('#schedTitleInput').value = suite ? ($('#suiteName')?.value || `Suíte (${readSuitePick().length} prompts)`) : String(body.prompt || '').split('\n')[0].slice(0, 60);
    }
    const mult = suite ? Math.max(1, readSuitePick().length) : 1;
    const costHint = lastEstimate?.totalCost != null ? `Estimativa ~${fmtUsd(lastEstimate.totalCost * mult)}. ` : '';
    const trayHint = config?.isDesktop ? 'No Desktop, o app mantém o PC acordado enquanto houver fila pendente.' : '';
    if ($('#schedImpactHint')) $('#schedImpactHint').textContent = costHint + trayHint;
    setSchedMode(schedMode);
    $('#scheduleModal')?.classList.remove('hidden');
  });

  $('#schedConfirmBtn')?.addEventListener('click', async () => {
    if ($('#schedError')) $('#schedError').textContent = '';
    const { suite, body } = collectRunPayload();
    const errMsg = validateRunPayload({ suite, body });
    if (errMsg) { if ($('#schedError')) $('#schedError').textContent = errMsg; return; }
    const payload = suite ? { ...body, promptIds: readSuitePick(), name: $('#suiteName')?.value } : body;
    let scheduledAt = null;
    let windowStart = null;
    let windowEnd = null;
    if (schedMode === 'at_time') {
      const day = $('#schedDaySel')?.value;
      const hour = $('#schedHourSel')?.value || '23';
      const min = $('#schedMinSel')?.value || '00';
      const dt = new Date(`${day}T${hour}:${min}:00`);
      if (Number.isNaN(dt.getTime())) {
        if ($('#schedError')) $('#schedError').textContent = 'Data ou horário inválidos.';
        return;
      }
      scheduledAt = dt.toISOString();
    } else if (schedMode === 'window') {
      windowStart = $('#schedWinStartSel')?.value || '23:00';
      windowEnd = $('#schedWinEndSel')?.value || '07:00';
    }
    const pauseAtPct = Math.max(10, Math.min(100, Number($('#schedQuotaPausePct')?.value || 85)));
    const b = $('#schedConfirmBtn');
    b.disabled = true;
    try {
      await api('/api/schedules', {
        method: 'POST',
        body: {
          title: ($('#schedTitleInput')?.value || '').trim(),
          kind: suite ? 'suite' : 'run',
          payload,
          scheduleKind: schedMode,
          scheduledAt,
          windowStart,
          windowEnd,
          quotaPolicy: { enabled: !!$('#schedQuotaPauseCheck')?.checked, pauseAtPct, resumeMarginMin: 2 },
          missedPolicy: $('#schedMissedSel')?.value || 'pause',
        },
      });
      await loadSchedules();
      $('#scheduleModal')?.classList.add('hidden');
      toast('Adicionado à fila agendada');
    } catch (e) {
      if ($('#schedError')) $('#schedError').textContent = e.message;
    } finally {
      b.disabled = false;
    }
  });

  $('#schedulesNavBtn')?.addEventListener('click', async () => {
    await loadSchedules();
    $('#schedulesModal')?.classList.remove('hidden');
  });

  $('#schedulesList')?.addEventListener('click', async (e) => {
    if (e.target.closest('a[data-dialog-close]')) {
      $('#schedulesModal')?.classList.add('hidden');
      return;
    }
    const btn = e.target.closest('[data-sched-act]');
    if (!btn) return;
    const card = btn.closest('[data-sched-id]');
    const sid = card?.dataset.schedId;
    if (!sid) return;
    const act = btn.dataset.schedAct;
    btn.disabled = true;
    try {
      if (act === 'delete') {
        await api(`/api/schedules/${encodeURIComponent(sid)}`, { method: 'DELETE' });
      } else {
        await api(`/api/schedules/${encodeURIComponent(sid)}/${act}`, { method: 'POST' });
      }
      await loadSchedules();
    } catch (err) {
      toast(err.message, 'error');
      btn.disabled = false;
    }
  });
}

// ---------------- DITADO POR VOZ (WHISPER LOCAL) ----------------
let voiceStatus = null;
let voiceCtrl = null;
let voiceInlinePromptVisible = false;

function bindVoiceTarget(target) {
  if (!voiceCtrl || !target?.button || !target?.textarea) return null;
  return voiceCtrl.bind(target);
}

function voicePhaseLabel(job) {
  if (!job) return '';
  if (job.phase === 'starting') return 'Preparando download…';
  if (job.phase === 'downloading_bin') return `Baixando motor whisper-cli (${job.pct || 0}%)`;
  if (job.phase === 'extracting_bin') return 'Extraindo whisper-cli…';
  if (job.phase === 'downloading_model') {
    const doneStr = job.downloaded ? fmtBytes(job.downloaded) : '0 B';
    const totStr = job.total ? fmtBytes(job.total) : '';
    return totStr
      ? `Baixando modelo ${job.target}: ${doneStr} de ${totStr} (${job.pct || 0}%)`
      : `Baixando modelo ${job.target}: ${doneStr}`;
  }
  if (job.phase === 'error') return job.error || 'Falha na instalação.';
  return '';
}

function renderVoiceUi() {
  const st = voiceStatus;
  if (!st) return;

  const job = st.job;
  const busy = !!(job && job.phase !== 'error');
  const activeModelObj = (st.models || []).find((m) => m.id === st.activeModel) || st.models?.[0];

  // Barra inline abaixo do campo #prompt (mostrada quando o usuário tenta ditar sem instalar ou enquanto instala)
  const setupBar = $('#promptVoiceSetupBar');
  if (setupBar) {
    const showBar = (!st.ready && voiceInlinePromptVisible) || (busy && voiceInlinePromptVisible);
    setupBar.classList.toggle('hidden', !showBar);
    if (showBar) {
      const txtEl = $('#promptVoiceSetupText');
      const instBtn = $('#promptVoiceInstallBtn');
      const cancelBtn = $('#promptVoiceSetupCancelBtn');
      const progWrap = $('#promptVoiceSetupProgress');
      const progFill = $('#promptVoiceSetupProgressFill');
      const progText = $('#promptVoiceSetupProgressText');

      if (busy) {
        if (txtEl) txtEl.textContent = 'Instalando Whisper local…';
        if (instBtn) { instBtn.disabled = true; instBtn.textContent = 'Instalando…'; }
        cancelBtn?.classList.remove('hidden');
        progWrap?.classList.remove('hidden');
        if (progFill) progFill.style.transform = `scaleX(${Math.max(0.02, Math.min(1, (job.pct || 0) / 100)).toFixed(3)})`;
        if (progText) progText.textContent = voicePhaseLabel(job);
      } else {
        const sizeLabel = activeModelObj ? fmtBytes(activeModelObj.expectedBytes || activeModelObj.sizeBytes) : '~488 MB';
        const needBin = !st.binary?.installed;
        const needModel = !activeModelObj?.installed;
        if (job?.phase === 'error') {
          if (txtEl) txtEl.textContent = job.error || 'Falha ao instalar Whisper local.';
        } else if (needBin && !st.supportedAutoInstall) {
          if (txtEl) txtEl.textContent = 'Instale o whisper-cli no sistema ou configure o caminho em Configurações.';
        } else if (needBin && needModel) {
          if (txtEl) txtEl.textContent = `Whisper local não instalado. O download inicial do motor e do modelo ${activeModelObj?.name || st.activeModel} ocupa cerca de ${sizeLabel}.`;
        } else if (needBin) {
          if (txtEl) txtEl.textContent = 'Motor whisper-cli ainda não foi instalado.';
        } else {
          if (txtEl) txtEl.textContent = `Modelo ${activeModelObj?.name || st.activeModel} (${sizeLabel}) ainda não foi baixado.`;
        }
        if (instBtn) {
          instBtn.disabled = needBin && !st.supportedAutoInstall;
          instBtn.textContent = needBin ? 'Instalar Whisper local' : `Baixar modelo ${activeModelObj?.name || st.activeModel}`;
        }
        cancelBtn?.classList.add('hidden');
        progWrap?.classList.add('hidden');
      }
    }
  }
  if (st.ready && voiceInlinePromptVisible) {
    voiceInlinePromptVisible = false;
    $('#promptVoiceSetupBar')?.classList.add('hidden');
    toast('Whisper local pronto para ditar');
  }

  // Painel em Configurações
  const summary = $('#voiceSummary');
  if (summary) {
    const binText = st.binary?.installed
      ? `Instalado (${st.binary.source === 'managed' ? (st.binary.version || 'local') : st.binary.source === 'custom' ? 'personalizado' : 'sistema'})`
      : (st.supportedAutoInstall ? 'Não instalado' : 'Não encontrado no sistema');
    const modelText = activeModelObj
      ? `${activeModelObj.name} · ${activeModelObj.installed ? `pronto (${fmtBytes(activeModelObj.sizeBytes)})` : `não baixado (${fmtBytes(activeModelObj.expectedBytes)})`}`
      : st.activeModel;
    const rows = [
      ['Estado', st.ready ? '<span class="strong-text">Pronto para ditar</span>' : 'Aguardando instalação'],
      ['Motor whisper-cli', esc(binText)],
      ['Modelo ativo', esc(modelText)],
      ['Espaço em disco', `<span class="num">${esc(fmtBytes(st.diskBytes || 0))}</span>`],
    ];
    summary.innerHTML = rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
  }

  const mSel = $('#voiceModelSelect');
  if (mSel && st.activeModel && mSel.value !== st.activeModel) {
    mSel.value = st.activeModel;
    mSel._mm?.sync?.();
  }
  const lSel = $('#voiceLangSelect');
  if (lSel && st.language && lSel.value !== st.language) {
    lSel.value = st.language;
    lSel._mm?.sync?.();
  }
  const binInput = $('#voiceBinPath');
  if (binInput && document.activeElement !== binInput) {
    binInput.value = st.binary?.customPath || '';
  }

  const instBtn = $('#voiceInstallBtn');
  const cancelBtn = $('#voiceCancelSetupBtn');
  const statusMsg = $('#voiceStatusMsg');
  const progWrap = $('#voiceProgressWrap');
  const progFill = $('#voiceProgressFill');
  const progText = $('#voiceProgressText');

  if (instBtn) {
    if (busy) {
      instBtn.disabled = true;
      instBtn.textContent = 'Baixando…';
    } else if (st.ready) {
      instBtn.disabled = true;
      instBtn.textContent = 'Modelo pronto';
    } else if (!st.binary?.installed && !st.supportedAutoInstall) {
      instBtn.disabled = true;
      instBtn.textContent = 'Instale whisper-cli no sistema';
    } else {
      instBtn.disabled = false;
      instBtn.textContent = st.binary?.installed
        ? `Baixar modelo ${activeModelObj?.name || st.activeModel}`
        : 'Instalar Whisper local';
    }
  }
  cancelBtn?.classList.toggle('hidden', !busy);

  if (progWrap) {
    progWrap.classList.toggle('hidden', !busy);
    if (busy) {
      if (progFill) progFill.style.transform = `scaleX(${Math.max(0.02, Math.min(1, (job.pct || 0) / 100)).toFixed(3)})`;
      if (progText) progText.textContent = voicePhaseLabel(job);
    }
  }

  if (statusMsg) {
    if (job?.phase === 'error') {
      statusMsg.textContent = job.error || 'Falha ao instalar.';
      statusMsg.className = 't-small text-danger';
    } else if (!busy && !st.binary?.installed && !st.supportedAutoInstall) {
      statusMsg.textContent = st.platform === 'darwin'
        ? 'No macOS, instale com brew install whisper-cpp e recarregue.'
        : 'Informe o caminho do binário whisper-cli na seção avançada abaixo.';
      statusMsg.className = 't-small c3';
    } else {
      statusMsg.textContent = '';
      statusMsg.className = 't-small c3';
    }
  }

  const installedModels = (st.models || []).filter((m) => m.installed);
  const modelsWrap = $('#voiceModelsWrap');
  const modelsList = $('#voiceModelsList');
  if (modelsWrap && modelsList) {
    modelsWrap.classList.toggle('hidden', !installedModels.length);
    modelsList.innerHTML = installedModels.map((m) => `
      <div class="voice-model-row">
        <div>
          <span class="strong-text">${esc(m.name)}</span>
          <span class="t-small c3"> · </span><span class="t-small c3 num">${esc(fmtBytes(m.sizeBytes))}</span>
          ${m.id === st.activeModel ? '<span class="t-small c2"> · ativo</span>' : ''}
        </div>
        <button type="button" class="btn btn-text danger" data-voice-del="${esc(m.id)}" ${busy ? 'disabled' : ''}>Remover</button>
      </div>
    `).join('');
  }
}

function updateVoiceStatus(next) {
  if (!next || typeof next !== 'object') return;
  voiceStatus = next;
  if (config) config.voice = next;
  renderVoiceUi();
}

async function loadVoiceStatus() {
  try {
    const st = await api('/api/voice/status');
    updateVoiceStatus(st);
  } catch {}
}

async function triggerVoiceSetup(modelId) {
  try {
    const res = await api('/api/voice/setup', {
      method: 'POST',
      body: modelId ? { modelId } : {},
    });
    if (res?.status) updateVoiceStatus(res.status);
  } catch (err) {
    toast(err.message, 'error');
  }
}

function initVoiceUi(initialStatus) {
  if (initialStatus) voiceStatus = initialStatus;

  if (window.CrucibleVoice) {
    voiceCtrl = window.CrucibleVoice.createController({
      api,
      toast,
      getStatus: () => voiceStatus,
      onNeedSetup: (st, target) => {
        if (target?.textarea?.id === 'prompt') {
          voiceInlinePromptVisible = true;
          renderVoiceUi();
        } else {
          toast('Instale o Whisper local em Configurações > Benchmarks > Ditado por voz para usar o ditado.');
          location.hash = '#/settings/benchmarks';
          setTimeout(() => $('#voiceSettingsPanel')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 120);
        }
      },
    });

    bindVoiceTarget({
      button: $('#promptVoiceBtn'),
      textarea: $('#prompt'),
      cancelBtn: $('#promptVoiceCancel'),
      meterWrap: $('#promptVoiceMeter'),
      meterFill: $('#promptVoiceMeterFill'),
      statusEl: $('#promptVoiceStatus'),
    });

    bindVoiceTarget({
      button: $('#cpVoiceBtn'),
      textarea: $('#cpBody'),
      cancelBtn: $('#cpVoiceCancel'),
      meterWrap: $('#cpVoiceMeter'),
      meterFill: $('#cpVoiceMeterFill'),
      statusEl: $('#cpVoiceStatus'),
    });

    // Liga botões de voz em eventuais turnos já renderizados antes do boot terminar.
    $$('#followUps .turn-row').forEach((row) => {
      const btn = $('.turn-voice', row);
      const ta = $('textarea', row);
      if (btn && ta && !btn.dataset.voiceBound) {
        btn.dataset.voiceBound = '1';
        bindVoiceTarget({ button: btn, textarea: ta, compact: true });
      }
    });
  }

  $('#promptVoiceInstallBtn')?.addEventListener('click', () => {
    voiceInlinePromptVisible = true;
    triggerVoiceSetup(voiceStatus?.activeModel);
  });
  $('#promptVoiceSetupCancelBtn')?.addEventListener('click', async () => {
    try {
      const res = await api('/api/voice/setup/cancel', { method: 'POST', body: {} });
      if (res?.status) updateVoiceStatus(res.status);
    } catch (e) { toast(e.message, 'error'); }
  });
  $('#promptVoiceSettingsBtn')?.addEventListener('click', () => {
    location.hash = '#/settings/benchmarks';
    setTimeout(() => $('#voiceSettingsPanel')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 120);
  });

  $('#voiceModelSelect')?.addEventListener('change', async (e) => {
    try {
      const res = await api('/api/voice/config', { method: 'PATCH', body: { model: e.target.value } });
      if (res?.status) updateVoiceStatus(res.status);
      toast('Modelo de voz atualizado');
    } catch (err) { toast(err.message, 'error'); }
  });
  $('#voiceLangSelect')?.addEventListener('change', async (e) => {
    try {
      const res = await api('/api/voice/config', { method: 'PATCH', body: { language: e.target.value } });
      if (res?.status) updateVoiceStatus(res.status);
      toast('Idioma do ditado atualizado');
    } catch (err) { toast(err.message, 'error'); }
  });
  $('#voiceInstallBtn')?.addEventListener('click', () => {
    triggerVoiceSetup($('#voiceModelSelect')?.value || voiceStatus?.activeModel);
  });
  $('#voiceCancelSetupBtn')?.addEventListener('click', async () => {
    try {
      const res = await api('/api/voice/setup/cancel', { method: 'POST', body: {} });
      if (res?.status) updateVoiceStatus(res.status);
      toast('Download cancelado');
    } catch (err) { toast(err.message, 'error'); }
  });
  $('#voiceSaveBinBtn')?.addEventListener('click', async () => {
    const val = ($('#voiceBinPath')?.value || '').trim();
    try {
      const res = await api('/api/voice/config', { method: 'PATCH', body: { binaryPath: val } });
      if (res?.status) updateVoiceStatus(res.status);
      toast(val ? 'Caminho do whisper-cli salvo' : 'Detecção automática restaurada');
    } catch (err) { toast(err.message, 'error'); }
  });
  $('#voiceModelsList')?.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-voice-del]');
    if (!btn) return;
    const id = btn.dataset.voiceDel;
    btn.disabled = true;
    try {
      const res = await api(`/api/voice/models/${encodeURIComponent(id)}`, { method: 'DELETE' });
      if (res?.status) updateVoiceStatus(res.status);
      toast('Modelo removido');
      loadStorageInfo();
    } catch (err) {
      toast(err.message, 'error');
      btn.disabled = false;
    }
  });

  renderVoiceUi();
}

