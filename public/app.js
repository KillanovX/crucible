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
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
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
const logTails = {};
let openLog = null;

// ---------------- FORMATAÇÃO ----------------
const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const fmtDate = (iso) => { const d = new Date(iso); return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`; };
const fmtDateTime = (iso) => { const d = new Date(iso); return `${fmtDate(iso)}, ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const fmtDur = (ms) => (ms == null ? '—' : ms < 60000 ? `${(ms / 1000).toFixed(0)}s` : `${Math.floor(ms / 60000)}m${String(Math.round((ms % 60000) / 1000)).padStart(2, '0')}s`);
// Decimal com vírgula, como no DNA: 1,24M · $2,91
const dec = (s) => String(s).replace('.', ',');
const fmtTok = (n) => (n == null ? '—' : n >= 1e6 ? `${dec((n / 1e6).toFixed(2))}M` : n >= 1000 ? `${dec((n / 1000).toFixed(1))}k` : String(Math.round(n)));
const fmtUsd = (v) => (v == null ? '—' : `$${dec(v < 0.01 ? v.toFixed(4) : v.toFixed(v < 1 ? 3 : 2))}`);
const costOf = (i) => (i.costUsd != null ? { v: i.costUsd, exact: true } : i.costEstimate != null ? { v: i.costEstimate, exact: false } : null);
function fmtCost(i) {
  const c = costOf(i);
  if (!c) return i.tokensOut ? '<span title="Modelo sem preço em pricing.json">sem preço</span>' : '—';
  const models = config?.pricing?.models || {};
  const entry = models[i.model] ?? models[(i.model || '').replace(/-(minimal|low|medium|high|xhigh|max)$/, '')];
  const unofficial = !c.exact && /não oficial/.test(entry?._fonte || '');
  const title = (c.exact ? 'Valor informado pelo CLI' : 'Estimativa pela tabela pricing.json') + (unofficial ? ', com preço não oficial' : '') +
    (i.billing === 'subscription' ? '. Assinatura: equivalente em API, não cobrado' : '');
  return `<span title="${esc(title)}">${c.exact ? '' : '~'}${fmtUsd(c.v)}</span>`;
}
const pctN = (u) => (u == null ? '—' : String(Math.round(u * 100)));
const pct = (u) => (u == null ? '—' : `${Math.round(u * 100)}%`);
const fromTo = (a, b) => (a == null ? pct(b) : b == null ? pct(a) : `${pctN(a)} > ${pct(b)}`);
const fmtReset = (ts) => {
  if (!ts) return '';
  const diff = new Date(ts * 1000) - Date.now();
  if (diff <= 0) return 'Janela reiniciada';
  const h = Math.floor(diff / 3600000), m = Math.round((diff % 3600000) / 60000);
  return `Reinicia em ${h >= 24 ? `${Math.floor(h / 24)}d ${h % 24}h` : `${h}h${String(m).padStart(2, '0')}`}`;
};
const deltaPP = (a, b) => (a == null || b == null ? null : Math.round((b - a) * 100));
const fmtDelta = (d, resetBetween) => (d == null ? '—' : resetBetween ? '<span title="A janela reiniciou no meio">reiniciou</span>' : `${d > 0 ? '+' : ''}${d} pp`);
const statusHtml = (s) => `<span class="st ${STATUS_CLASS[s] ?? ''}">${STATUS_LABEL[s] || esc(s)}</span>`;
function metricHtml(label, value, ctx, opts = {}) {
  const scale = opts.bar ? (Math.max(0, Math.min(100, opts.bar.pct)) / 100).toFixed(3) : 0;
  const bar = opts.bar ? `<div class="quota-bar" aria-hidden="true" title="${esc(ctx || '')}"><i class="${opts.bar.over ? 'over' : ''}" style="transform:scaleX(${scale})"></i></div>` : '';
  return `<div class="metric"><div class="metric-top"><span class="label">${label}</span>${opts.topRight || ''}</div><span class="value">${value}</span>${bar || (ctx ? `<span class="ctx">${ctx}</span>` : '')}</div>`;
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
function renderThemeBtn(animate = false) {
  const dark = MMUI.theme.effective() === 'dark';
  const label = dark ? 'Usar modo claro' : 'Usar modo escuro';
  const btn = $('#themeBtn');
  btn.setAttribute('aria-label', label);
  btn.title = label;
  const svg = dark
    ? '<svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="3"/><path d="M8 1.5v1.5M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1 1M11.6 11.6l1 1M3.4 12.6l1-1M11.6 4.4l1-1"/></svg>'
    : '<svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M13.5 9.5A5.5 5.5 0 1 1 6.5 2.5a4.5 4.5 0 0 0 7 7z"/></svg>';
  btn.innerHTML = `<span class="ico-swap${animate ? ' is-swapping' : ''}">${svg}</span>`;
  if (animate) requestAnimationFrame(() => btn.querySelector('.ico-swap')?.classList.remove('is-swapping'));
}

// ---------------- COTA (lateral) ----------------
const ringHue = (u) => Math.round(140 - Math.min(1, Math.max(0, u)) * 100);
function renderQuotaBox() {
  const q = config.quota?.claude;
  if (!q) {
    $('#quotaBox').innerHTML = `<svg class="ring" viewBox="0 0 48 48" role="img" aria-label="Cota Claude: sem leitura"><circle class="t" cx="24" cy="24" r="22"></circle><circle class="t" cx="24" cy="24" r="17"></circle><svg x="16" y="16" width="16" height="16" viewBox="-8 -8 16 16"><path d="M1.58 0.22L6.93 0.97M1.26 0.99L4.41 3.45M0.60 1.48L2.62 6.49M-0.22 1.58L-0.78 5.55M-0.99 1.26L-4.31 5.52M-1.48 0.60L-5.19 2.10M-1.58 -0.22L-6.93 -0.97M-1.26 -0.99L-4.41 -3.45M-0.60 -1.48L-2.62 -6.49M0.22 -1.58L0.78 -5.55M0.99 -1.26L4.31 -5.52M1.48 -0.60L5.19 -2.10" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" fill="none"></path></svg></svg><div class="quota-meta"><div>Cota Claude</div><div class="c3">sem leitura</div></div>`;
    return;
  }
  const w5 = q.windows?.five_hour, w7 = q.windows?.seven_day;
  const u5 = w5?.utilization ?? 0, u7 = w7?.utilization ?? 0;
  const rem5 = Math.max(0, Math.round((1 - u5) * 100));
  const rem7 = Math.max(0, Math.round((1 - u7) * 100));
  const s5 = u5 > 0.8 ? 'var(--danger)' : `oklch(var(--ql) var(--qc) ${ringHue(u5)})`;
  const s7 = u7 > 0.8 ? 'var(--danger)' : `oklch(var(--ql) var(--qc) ${ringHue(u7)})`;
  const ago = Math.round((Date.now() - new Date(q.at)) / 60000);
  const when = ago < 1 ? 'agora' : `há ${ago < 60 ? ago + ' min' : Math.round(ago / 60) + ' h'}`;
  const label = `Cota Claude: 5 horas ${pct(w5?.utilization)}${w7 ? `, semanal ${pct(w7.utilization)}` : ''}`;
  $('#quotaBox').innerHTML = `<svg class="ring" viewBox="0 0 48 48" role="img" aria-label="${esc(label)}" title="${esc(fmtReset(w5?.resetsAt))}"><circle class="t" cx="24" cy="24" r="22"></circle><circle class="a" cx="24" cy="24" r="22" pathLength="100" transform="rotate(-90 24 24)" style="stroke:${s5};stroke-dasharray:${rem5} 100"></circle>${w7 ? `<circle class="t" cx="24" cy="24" r="17"></circle><circle class="a" cx="24" cy="24" r="17" pathLength="100" transform="rotate(-90 24 24)" style="stroke:${s7};stroke-dasharray:${rem7} 100"></circle>` : ''}<svg x="16" y="16" width="16" height="16" viewBox="-8 -8 16 16"><path d="M1.58 0.22L6.93 0.97M1.26 0.99L4.41 3.45M0.60 1.48L2.62 6.49M-0.22 1.58L-0.78 5.55M-0.99 1.26L-4.31 5.52M-1.48 0.60L-5.19 2.10M-1.58 -0.22L-6.93 -0.97M-1.26 -0.99L-4.41 -3.45M-0.60 -1.48L-2.62 -6.49M0.22 -1.58L0.78 -5.55M0.99 -1.26L4.31 -5.52M1.48 -0.60L5.19 -2.10" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" fill="none"></path></svg></svg><div class="quota-meta" title="${esc(fmtReset(w5?.resetsAt))}"><div>5h <span class="num">${pct(w5?.utilization)}</span>${w7 ? ` · 7d <span class="num">${pct(w7.utilization)}</span>` : ''}</div><div class="c3">${esc(fmtReset(w5?.resetsAt) || when)}</div></div>`;
}

// ---------------- NOVO BENCHMARK ----------------
function providerOptions(sel) {
  return Object.entries(config.providers).map(([k, p]) =>
    `<option value="${k}" ${k === sel ? 'selected' : ''}>${esc(p.label)}${config.availability[k] === false ? ' (não instalado)' : ''}</option>`).join('');
}

function addInstanceRow(inst = {}) {
  const node = $('#instRowTpl').content.firstElementChild.cloneNode(true);
  const prov = $('.f-provider', node), model = $('.f-model', node), effort = $('.f-effort', node), mode = $('.f-mode', node);
  prov.innerHTML = providerOptions(inst.provider || Object.keys(config.providers)[0]);
  node.dataset.skills = JSON.stringify(inst.skills || []);
  $('#instances').appendChild(node);
  [prov, effort, mode].forEach(enhanceSelect);
  enhanceCombobox(model, () => (config.providers[prov.value].models || []).map((m) => ({ value: m.id, label: m.label })));

  const refresh = () => {
    const p = config.providers[prov.value];
    model.value = p.models?.[0]?.id || '';
    effort.innerHTML = p.efforts?.length
      ? `<option value="">Padrão</option>` + p.efforts.map((e) => `<option>${e}</option>`).join('')
      : `<option value="">No modelo</option>`;
    effort.disabled = !p.efforts?.length;
    refreshMode();
  };
  const refreshMode = () => {
    const p = config.providers[prov.value];
    const iso = mode.value === 'full' ? 'none' : (p.isolation?.[mode.value] || 'partial');
    const isoEl = $('.iso', node);
    isoEl.className = `iso ${iso}`;
    isoEl.textContent = iso === 'strict' ? 'Verificável' : iso === 'partial' ? 'Parcial' : 'Livre';
    isoEl.title = iso === 'strict' ? 'Flags de isolamento aplicadas; o app confere na sessão o que de fato carregou' : iso === 'partial' ? 'Esta ferramenta não tem flags para bloquear contexto global' : 'Usa tudo que o usuário tem instalado';
    $('.skills-pick', node).classList.toggle('hidden', mode.value !== 'skills');
    if (mode.value === 'skills') renderSkillPick(node);
    const notes = [];
    if (config.availability[prov.value] === false) notes.push(`"${p.command}" não foi encontrado no PATH.`);
    if (p.note) notes.push(p.note);
    $('.inst-note', node).textContent = notes.join(' ');
    renderNeutrality();
  };
  prov.onchange = refresh;
  mode.onchange = refreshMode;
  model.oninput = renderNeutrality;
  $('.f-remove', node).onclick = () => { node.remove(); renderNeutrality(); };

  refresh();
  if (inst.model != null) model.value = inst.model;
  if (inst.effort != null) effort.value = inst.effort;
  if (inst.mode) mode.value = inst.mode;
  refreshMode();
}

function renderSkillPick(node) {
  const pick = $('.skills-pick', node);
  const chosen = new Set(JSON.parse(node.dataset.skills || '[]'));
  if (!config.skills.length) { pick.innerHTML = '<span class="hint">Nenhuma skill encontrada. Coloque pastas com SKILL.md em ModelMark/skills.</span>'; return; }
  pick.innerHTML = config.skills.map((s) => `<label class="check" title="${esc(s.description)}"><input type="checkbox" data-id="${esc(s.id)}" ${chosen.has(s.id) ? 'checked' : ''}>${esc(s.name)} <small>${esc(s.source)}</small></label>`).join('');
  pick.onchange = (e) => {
    if (!e.target.matches('input[data-id]')) return;
    e.target.checked ? chosen.add(e.target.dataset.id) : chosen.delete(e.target.dataset.id);
    node.dataset.skills = JSON.stringify([...chosen]);
  };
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

function readInstances() {
  return $$('#instances .inst-row').map((n) => ({
    provider: $('.f-provider', n).value, model: $('.f-model', n).value.trim(), effort: $('.f-effort', n).value,
    mode: $('.f-mode', n).value, skills: JSON.parse(n.dataset.skills || '[]'),
  }));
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
  if (p) $('#prompt').value = p.prompt;
  updatePromptLibInfo();
}

async function submitRun() {
  $('#formError').textContent = '';
  const body = {
    promptId: $('#promptLib').value || undefined,
    prompt: $('#prompt').value,
    rules: $('#rules').value,
    instances: readInstances(),
    settings: { permissions: $('#permissions').value, timeoutMin: Number($('#timeoutMin').value), schedule: $('#schedule').value, measureQuota: $('#measureQuota').checked, repeats: Math.max(1, Math.min(10, Math.round(Number($('#repeats').value)) || 1)) },
  };
  if (!body.prompt.trim()) return ($('#formError').textContent = 'Escreva um prompt.');
  if (!body.instances.length) return ($('#formError').textContent = 'Adicione ao menos uma instância.');
  if (body.instances.find((i) => i.mode === 'skills' && !i.skills.length)) return ($('#formError').textContent = 'Selecione ao menos uma skill nas instâncias com skills.');
  store.set('mm.lastForm', { instances: body.instances, settings: body.settings });
  $('#runBtn').disabled = true; $('#runBtn').textContent = 'Iniciando…';
  try {
    const run = await api('/api/runs', { method: 'POST', body });
    await loadHistory();
    location.hash = `#/run/${run.id}`;
  } catch (e) { $('#formError').textContent = e.message; }
  finally { $('#runBtn').disabled = false; $('#runBtn').textContent = 'Rodar benchmark'; }
}

function showView(name) {
  $('#newView').classList.toggle('hidden', name !== 'new');
  $('#runView').classList.toggle('hidden', name !== 'run');
  $('#historyView').classList.toggle('hidden', name !== 'history');
  $('#settingsView').classList.toggle('hidden', name !== 'settings');
  $('#navNew').classList.toggle('active', name === 'new');
  $('#navHistory').classList.toggle('active', name === 'history');
  $('#navSettings').classList.toggle('active', name === 'settings');
  $('#main').scrollTop = 0;
}

function showNew(prefill) {
  showView('new');
  currentRun = null; markHistory();
  const last = prefill || store.get('mm.lastForm', null);
  if (prefill?.prompt != null) { $('#prompt').value = prefill.prompt; $('#promptLib').value = prefill.promptId || ''; updatePromptLibInfo(); }
  if (prefill?.rules) $('#rules').value = prefill.rules;
  if (last?.settings) {
    $('#permissions').value = last.settings.permissions || 'full';
    $('#timeoutMin').value = last.settings.timeoutMin || 20;
    $('#schedule').value = last.settings.schedule || 'parallel';
    $('#measureQuota').checked = last.settings.measureQuota !== false;
    $('#repeats').value = last.settings.repeats || 1;
  }
  if (prefill || !$('#instances').children.length) {
    $('#instances').innerHTML = '';
    (last?.instances?.length ? last.instances : [{ provider: 'claude', model: 'claude-opus-5-5', effort: 'medium', mode: 'pure' }]).forEach(addInstanceRow);
  }
}

// ---------------- LISTA LATERAL ----------------
async function loadHistory() {
  const runs = await api('/api/runs');
  $('#history').innerHTML = runs.map((r) => {
    const running = r.instances.some((i) => i.status === 'running' || i.status === 'queued');
    return `<a href="#/run/${r.id}" data-id="${r.id}" title="${esc(r.prompt.slice(0, 200))}"><div class="h-prompt">${esc(runName(r, 5))}</div>
      <div class="h-meta">${running ? '<span class="st run">Rodando</span>' : `${fmtDateTime(r.createdAt)} · ${r.instances.length} instâncias`}</div></a>`;
  }).join('') || '<span class="hint" style="padding: 0 var(--s2)">Nenhum benchmark ainda.</span>';
  markHistory();
}
function markHistory() { $$('#history a').forEach((a) => { const on = a.dataset.id === currentRun?.id; a.classList.toggle('active', on); a.toggleAttribute('aria-current', on); }); }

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
const repTag = (i) => (i.repTotal > 1 ? ` #${i.rep}` : '');
const instTitle = (i) => (isBlind() ? i.blindLabel : `${i.modelLabel}${i.effort ? ' · ' + i.effort : ''}${repTag(i)}`);
const instSub = (i) => (isBlind() ? MODE_LABEL[i.mode] : `${i.providerLabel} · ${MODE_LABEL[i.mode]}${i.skills?.length ? ' (' + i.skills.map((s) => s.split('::')[1]).join(', ') + ')' : ''}`);
let runViewMode = 'cards';
function applyRunViewMode() {
  $$('#runViewSeg button[data-run-view]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.runView === runViewMode)));
  $('#cards').classList.toggle('hidden', runViewMode !== 'cards');
  $('#comparePanel').classList.toggle('hidden', runViewMode !== 'table');
  if (runViewMode === 'cards') scaleThumbs();
}
const orderedInstances = () => [...currentRun.instances].sort((a, b) => (isBlind() ? a.blindOrder - b.blindOrder : 0));
function visibleRunInstances() {
  const q = ($('#runSearch')?.value || '').trim().toLowerCase();
  const base = orderedInstances().filter((i) => !q || `${instTitle(i)} ${instSub(i)} ${i.model} ${i.providerLabel} ${MODE_LABEL[i.mode]}`.toLowerCase().includes(q));
  return sortedRows(base);
}
const fileUrl = (i, p) => `/runs/${encodeURIComponent(currentRun.id)}/${encodeURIComponent(i.id)}/${p.split('/').map(encodeURIComponent).join('/')}`;
// Origem separada para HTML gerado pelo modelo (CR-01): iframes e "Abrir aba" usam previewOrigin; leitura de texto continua na origem do app.
const previewUrl = (i, p) => ((typeof config !== 'undefined' && config && config.previewOrigin) || '') + fileUrl(i, p);
const getText = (i) => (p) => fetch(fileUrl(i, p)).then((r) => { if (!r.ok) throw new Error(r.statusText); return r.text(); });
const viewOf = (i) => MMOut.defaultView(i);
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
  runViewMode = 'cards';
  applyRunViewMode();
  $('#runTitle').textContent = runName(currentRun);
  $('#runDate').textContent = fmtDate(currentRun.createdAt);
  $('#runPromptText').textContent = currentRun.prompt;
  const s = currentRun.settings || {};
  const pr = currentRun.promptRef;
  $('#runConfig').innerHTML = [
    ['Prompt', pr ? `${esc(pr.title)}${pr.modified ? ' <span class="text-warning">(modificado)</span>' : ''}` : 'Prompt livre'],
    ['Tipo', pr ? esc(config.types?.[pr.type || 'web']?.label || pr.type) : 'Detectado pelas saídas'],
    ['Verificação', pr?.verify ? 'Testes automáticos ao fim de cada instância' : 'Manual (nota e checklist)'],
    ...(pr?.fixtures?.length ? [['Arquivos de entrada', esc(pr.fixtures.length > 4 ? `${pr.fixtures.length} arquivos` : pr.fixtures.join(', '))]] : []),
    ['Instâncias', String(currentRun.instances.length)],
    ...(s.repeats > 1 ? [['Repetições', `${s.repeats} por configuração`]] : []),
    ['Execução', s.schedule === 'sequential' ? 'Sequencial, em ordem aleatória' : 'Paralela'],
    ['Permissões', s.permissions === 'edits' ? 'Só editar arquivos' : 'Total'],
    ['Tempo limite', `${s.timeoutMin} min`],
    ['Iniciado em', esc(fmtDateTime(currentRun.createdAt))],
    ...cliVersionRows(currentRun),
  ].map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
  $('#blindToggle').checked = isBlind();
  await Promise.all(currentRun.instances.filter((i) => !viewOf(i)).map(async (i) => {
    const txt = await api(`/api/runs/${id}/${i.id}/log`).catch(() => '');
    logTails[i.id] = txt.trim().split('\n').slice(-8);
  }));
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
const fmtScore = (x) => dec(x.toFixed(1));
const fmtPctN = (x) => `${Math.round(x * 100)}%`;

function renderRepeats() {
  const panel = $('#repeatsPanel');
  const groups = new Map();
  for (const i of currentRun.instances) { const k = i.group || i.id; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(i); }
  const multi = [...groups.values()].filter((g) => g.length > 1);
  if (!multi.length) return panel.classList.add('hidden');
  panel.classList.remove('hidden');
  if (isBlind()) {
    $('#repeatsNote').textContent = '';
    $('#repeatsTable').innerHTML = '<tbody><tr class="empty-row"><td>Oculto na avaliação às cegas, para não revelar quais cartões são o mesmo modelo.</td></tr></tbody>';
    return;
  }
  const ckTotal = currentRun.promptRef?.checklist?.length;
  $('#repeatsNote').textContent = 'Média ± desvio-padrão; melhor / pior entre as repetições';
  $('#repeatsTable').innerHTML = `<thead><tr><th>Modelo</th><th class="r">Concluídas</th><th class="r">Tempo</th><th class="r">Melhor / pior</th><th class="r">Custo</th><th class="r">Melhor / pior</th>
    ${ckTotal ? '<th class="r">Checklist</th><th class="r">Melhor / pior</th>' : ''}<th class="r">Nota</th><th class="r">Melhor / pior</th></tr></thead><tbody>` +
    multi.map((g) => {
      const i0 = g[0], fin = g.filter((i) => i.status === 'done');
      const t = stats(fin.map((i) => i.durationMs), 'low'), c = stats(fin.map((i) => costOf(i)?.v), 'low');
      const k = stats(g.map((i) => ckFrac(i, ckTotal))), n = stats(g.map((i) => i.score));
      return `<tr><td class="strong">${esc(`${i0.modelLabel}${i0.effort ? ' · ' + i0.effort : ''}`)} <span class="c3">${esc(MODE_LABEL[i0.mode])}</span></td><td class="r">${fin.length}/${g.length}</td>
        <td class="r">${fmtStat(t, (x) => fmtDur(x))}</td><td class="r">${fmtRange(t, (x) => fmtDur(x))}</td>
        <td class="r">${fmtStat(c, fmtUsd)}</td><td class="r">${fmtRange(c, fmtUsd)}</td>
        ${ckTotal ? `<td class="r">${fmtStat(k, fmtPctN)}</td><td class="r">${fmtRange(k, fmtPctN)}</td>` : ''}
        <td class="r">${fmtStat(n, fmtScore)}</td><td class="r">${fmtRange(n, fmtScore)}</td></tr>`;
    }).join('') + '</tbody>';
}

function renderRunTotals() {
  const insts = currentRun.instances;
  const running = insts.some((i) => i.status === 'running' || i.status === 'queued');
  const sum = (f) => insts.reduce((a, i) => a + (f(i) || 0), 0);
  const costs = insts.map(costOf).filter(Boolean);
  const anyEst = costs.some((c) => !c.exact);
  const unpriced = insts.filter((i) => i.tokensOut && !costOf(i)).length;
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
  const costGo = '<button type="button" class="metric-go" data-go-cost aria-label="Ver custo na tabela" title="Ver custo na tabela"><svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M5.5 10.5l5-5M6 5.5h4.5V10"/></svg></button>';
  $('#runTotals').innerHTML =
    metricHtml(running ? 'Tokens de entrada, ao vivo' : 'Tokens de entrada', fmtTok(sum((i) => i.tokensIn)), `${fmtTok(sum((i) => i.usage?.cacheRead))} lidos do cache`) +
    metricHtml('Tokens de saída', fmtTok(sum((i) => i.tokensOut)), `${sum((i) => i.usage?.calls)} chamadas`) +
    metricHtml('Custo', costs.length ? (anyEst ? '~' : '') + fmtUsd(costs.reduce((a, c) => a + c.v, 0)) : '—',
      unpriced ? `${unpriced} sem preço em pricing.json` : anyEst ? 'Parte estimada' : currentRun.probe?.costUsd ? `Inclui leitura de cota de ${fmtUsd(currentRun.probe.costUsd)}` : 'Informado pelos CLIs',
      { topRight: costGo }) +
    metricHtml('Cota 5 horas', w5a || w5b ? fromTo(w5a?.utilization, w5b?.utilization) : '—', quotaCtx || (insts.some((i) => i.provider === 'claude') ? 'Sem leitura ainda' : 'Só o Claude Code informa'),
      { topRight: quotaDelta ? `<span class="c3 num">${esc(quotaDelta)}</span>` : '', bar: w5u != null ? { pct: Math.round(w5u * 100), over: w5u > 0.8 } : null });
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
function cardHtml(i, deltas) {
  const view = viewOf(i);
  const thumb = view
    ? MMOut.thumbHtml(i, (p) => previewUrl(i, p))
    : `<div class="tail">${esc((logTails[i.id] || []).join('\n') || (i.status === 'done' ? 'Nenhuma saída visualizável. Veja os arquivos.' : 'Aguardando…'))}</div>`;
  const running = ACTIVE_ST.has(i.status);
  const dq = deltas[i.id];
  const ck = currentRun.promptRef?.checklist?.length;
  const tabPath = view?.path; // relatório de testes não tem arquivo para abrir em outra aba
  const flags = [
    i.verify?.status === 'error' ? `<div class="text-danger" title="${esc(i.verify.error || '')}">Verificação automática falhou</div>` : '',
    i.permissionDenials ? `<div class="text-warning">${i.permissionDenials} ${i.permissionDenials > 1 ? 'ações bloqueadas' : 'ação bloqueada'} por permissão</div>` : '',
    i.askedQuestion ? '<div class="text-warning">Perguntou em vez de concluir</div>' : '',
    i.leaks?.length ? `<div class="text-warning" title="${esc(i.leaks.join(', '))}">Carregou fora do modo: ${esc(i.leaks.slice(0, 3).join(', '))}${i.leaks.length > 3 ? ` e mais ${i.leaks.length - 3}` : ''}</div>` : '',
  ].join('');
  return `<article class="panel icard" data-id="${i.id}">
    <div class="icard-head">
      <div><div class="icard-title">${esc(instTitle(i))}</div><div class="icard-sub">${esc(instSub(i))}</div></div>
      ${statusHtml(i.status)}
    </div>
    <div class="thumb" data-act="preview" data-view="${esc(view ? `${view.kind}|${view.path || ''}` : '')}" role="button" aria-label="Abrir preview" tabindex="${view ? 0 : -1}">${thumb}${view ? '<span class="thumb-cta" aria-hidden="true"><svg class="ico" viewBox="0 0 16 16"><path d="M9.5 3H13v3.5M6.5 13H3V9.5M13 3L8.5 7.5M3 13l4.5-4.5"/></svg>Expandir preview</span>' : ''}</div>
    <div class="stats">
      <div><span class="k">Tempo</span><span class="v" data-timer>${fmtDur(i.durationMs ?? (i.startedAt ? Date.now() - new Date(i.startedAt) : null))}</span></div>
      <div title="Inclui cache: ${fmtTok(i.usage?.cacheRead)} lidos, ${fmtTok((i.usage?.cacheWrite5m || 0) + (i.usage?.cacheWrite1h || 0))} gravados"><span class="k">Entrada</span><span class="v">${fmtTok(i.tokensIn)}</span></div>
      <div><span class="k">Saída</span><span class="v">${fmtTok(i.tokensOut)}</span></div>
      <div><span class="k">Custo</span><span class="v">${fmtCost(i)}</span></div>
      <div><span class="k">Turnos</span><span class="v">${i.turns ?? '—'}</span></div>
      <div><span class="k">Arquivos</span><span class="v">${i.fileCount ?? '—'}</span></div>
      ${dq ? `<div><span class="k">Cota 5h</span><span class="v">${fmtDelta(dq.d, dq.reset)}</span></div>` : ''}
      ${ck ? `<div><span class="k">Checklist</span><span class="v">${i.checkScore ?? 0}/${ck}</span></div>` : ''}
      ${hasVerify() ? `<div><span class="k">Testes</span><span class="v">${testsText(i)}</span></div>` : ''}
    </div>
    ${flags ? `<div class="flags">${flags}</div>` : ''}
    <div class="icard-actions">
      ${tabPath ? `<a class="btn btn-text" href="${previewUrl(i, tabPath)}" target="_blank" rel="noopener">${ICON_EXT}Abrir aba</a>` : ''}
      ${i.verify && view?.kind !== 'report' ? '<button type="button" class="btn btn-text" data-act="tests">Ver testes</button>' : ''}
      ${ck ? '<button type="button" class="btn btn-text" data-act="checklist">Avaliar</button>' : ''}
      <button type="button" class="btn btn-text" data-act="log">Ver log</button>
      <button type="button" class="btn btn-text" data-act="files">Ver arquivos</button>
      <button type="button" class="btn btn-text" data-act="open">Abrir pasta</button>
      ${running ? '<button type="button" class="btn btn-text danger push" data-act="cancel">Cancelar</button>' : '<button type="button" class="btn btn-text push" data-act="rerun">Rodar de novo</button>'}
    </div>
    <div class="rating">
      <input type="number" min="0" max="10" step="0.5" placeholder="Nota" aria-label="Nota de 0 a 10" value="${i.score ?? ''}" data-score>
      <input type="text" placeholder="Observações" aria-label="Observações" value="${esc(i.notes || '')}" data-notes>
    </div>
  </article>`;
}

const STAGGER_MS = [0, 45, 80, 105, 125, 140];
function renderCards(animate = false) {
  const deltas = quotaDeltas(currentRun);
  const list = visibleRunInstances();
  $('#cards').innerHTML = list.length
    ? list.map((i, idx) => {
        const html = cardHtml(i, deltas);
        return animate ? html.replace('<article class="panel icard"', `<article class="panel icard anim-in" style="--d:${STAGGER_MS[Math.min(idx, STAGGER_MS.length - 1)]}ms"`) : html;
      }).join('')
    : '<section class="panel"><p class="c3">Nenhuma instância corresponde ao filtro atual.</p></section>';
  hydrateThumbs();
  scaleThumbs();
  renderCompare();
  renderRepeats();
  renderRunTotals();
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
  if (!(active && el.contains(active))) {
    // Mantém a miniatura quando a saída exibida é a mesma (evita piscar a cada atualização de tokens).
    // O relatório de testes sempre redesenha, porque o conteúdo muda com a verificação.
    const tmp = document.createElement('div');
    tmp.innerHTML = cardHtml(inst, quotaDeltas(currentRun));
    const fresh = tmp.firstElementChild;
    const oldThumb = $('.thumb', el), newThumb = $('.thumb', fresh);
    if (oldThumb.dataset.view && oldThumb.dataset.view === newThumb.dataset.view && !oldThumb.dataset.view.startsWith('report|')) newThumb.replaceWith(oldThumb);
    el.replaceWith(fresh);
    MMOut.hydrate(fresh, getText(inst));
    scaleThumbs();
  }
  renderCompare();
  renderRepeats();
  renderRunTotals();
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
};
let sortState = null; // { key, dir: 1 | -1 }
function sortedRows(rows) {
  if (!sortState) return rows;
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
function renderCompare() {
  const rows = visibleRunInstances();
  const blind = isBlind();
  const deltas = quotaDeltas(currentRun);
  const hasDelta = Object.keys(deltas).length > 0;
  const ckTotal = currentRun.promptRef?.checklist?.length;
  $('#compare').innerHTML = `<thead><tr>
      <th>Modelo</th>${blind ? '' : '<th>Ferramenta</th>'}<th>Modo</th><th>Status</th><th>Alertas</th>
      ${hasVerify() ? sortTh('testes') : ''}${ckTotal ? '<th class="r">Checklist</th>' : ''}${sortTh('tempo')}${sortTh('entrada')}<th class="r">Cache lido</th>${sortTh('saida')}${sortTh('custo')}${hasDelta ? '<th class="r">Cota 5h</th>' : ''}
      ${sortTh('turnos')}${sortTh('arquivos')}${sortTh('nota')}<th>Isolamento</th>${blind ? '' : '<th>CLI</th>'}
    </tr></thead><tbody>${rows.map((i) => `<tr>
      <td class="strong">${esc(instTitle(i))}</td>
      ${blind ? '' : `<td>${esc(i.providerLabel)}</td>`}
      <td class="c2">${MODE_LABEL[i.mode]}</td><td>${statusHtml(i.status)}</td><td>${alertsText(i)}</td>
      ${hasVerify() ? `<td class="r">${testsText(i)}</td>` : ''}${ckTotal ? `<td class="r">${i.checkScore != null ? `${i.checkScore}/${ckTotal}` : '—'}</td>` : ''}
      <td class="r">${fmtDur(i.durationMs)}</td><td class="r">${fmtTok(i.tokensIn)}</td><td class="r">${fmtTok(i.usage?.cacheRead)}</td>
      <td class="r">${fmtTok(i.tokensOut)}</td><td class="r">${fmtCost(i)}</td>${hasDelta ? `<td class="r">${deltas[i.id] ? fmtDelta(deltas[i.id].d, deltas[i.id].reset) : '—'}</td>` : ''}
      <td class="r">${i.turns ?? '—'}</td><td class="r">${i.fileCount ?? '—'}</td><td class="r">${i.score ?? '—'}</td>
      <td class="c2" title="${esc(i.leaks?.join(', ') || '')}">${ISO_LABEL[i.isolation] || esc(i.isolation)}${i.mode === 'full' ? '' : i.isolationVerified ? ', verificado' : ', não verificável'}</td>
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
    case 'rerun': if (armConfirm(btn, 'Confirmar?')) { logTails[id] = []; await api(`${base}/rerun`, { method: 'POST' }); toast('Instância reiniciada'); } break;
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
$('#blindToggle').onchange = (e) => { store.set(`mm.blindOn.${currentRun.id}`, e.target.checked); renderCards(); };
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
  showNew({ prompt: r.prompt, promptId: r.promptRef?.id, rules: r.rules, settings: r.settings, instances: r.instances.filter((i) => !i.rep || i.rep === 1).map((i) => ({ provider: i.provider, model: i.model, effort: i.effort, mode: i.mode, skills: i.skills })) });
};
$('#runCsvBtn').onclick = () => {
  if (!currentRun) return;
  const blind = isBlind();
  const cols = blind
    ? ['label', 'mode', 'status', 'durationMs', 'turns', 'tokensIn', 'tokensOut', 'verifyPassed', 'verifyTotal', 'checkScore', 'score']
    : ['provider', 'model', 'effort', 'mode', 'status', 'durationMs', 'turns', 'tokensIn', 'cacheRead', 'tokensOut', 'costUsd', 'costEstimate', 'verifyPassed', 'verifyTotal', 'checkScore', 'score', 'cliVersion'];
  const val = (i, c) => c === 'label' ? instTitle(i)
    : c === 'cacheRead' ? i.usage?.cacheRead
    : c === 'verifyPassed' ? i.verify?.passed
    : c === 'verifyTotal' ? i.verify?.total
    : i[c];
  const csv = [cols.join(','), ...visibleRunInstances().map((i) => cols.map((c) => { const v = val(i, c); return v == null ? '' : `"${String(v).replace(/"/g, '""')}"`; }).join(','))].join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }));
  a.download = `modelmark-${currentRun.id}.csv`;
  a.click();
  toast('CSV baixado');
};
$('#runTotals').addEventListener('click', (e) => {
  if (!e.target.closest('[data-go-cost]')) return;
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
  sortState = key ? { key, dir: key === 'nota' || key === 'testes' ? -1 : 1 } : null;
  renderCards(true);
});
$$('#runViewSeg button[data-run-view]').forEach((b) => b.onclick = () => {
  runViewMode = b.dataset.runView;
  applyRunViewMode();
});

// ---------------- HISTÓRICO E USO ----------------
let historyData = null;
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
  renderHistory();
}
// Chave do prompt: título da biblioteca, ou o começo do texto quando é prompt livre (para não juntar prompts diferentes).
const promptKey = (r) => r.promptTitle || `Livre: ${shortTitle(r.prompt, 8)}`;
function filteredRows() {
  const q = $('#hSearch').value.trim().toLowerCase(), prov = $('#hProvider').value, days = Number($('#hPeriod').value), pt = $('#hPrompt').value, cat = $('#hCategory').value;
  const since = days ? Date.now() - days * 86400000 : 0;
  return historyData.rows.filter((r) => (!prov || r.provider === prov) && (!since || new Date(r.createdAt) >= since) &&
    (!pt || promptKey(r) === pt) && (!cat || r.category === cat) &&
    (!q || `${r.prompt} ${r.modelLabel} ${r.model} ${r.providerLabel}`.toLowerCase().includes(q)));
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
  for (const r of rows) (rg[`${r.provider}|${r.model}|${r.effort}|${r.mode}|${(r.skills || []).join('+')}`] ||= []).push(r);
  const rankBy = $('#hRankBy').value;
  const entries = Object.values(rg).map((g) => {
    const fin = g.filter((r) => r.status === 'done');
    return { g, n: g.length, ok: fin.length, score: stats(g.map((r) => r.score)), ck: stats(g.map((r) => ckFrac(r, r.checkTotal))),
      cost: stats(fin.map((r) => costOf(r)?.v), 'low'), time: stats(fin.map((r) => r.durationMs), 'low'), prompts: new Set(g.map(promptKey)).size, est: fin.some((r) => costOf(r) && !costOf(r).exact) };
  });
  const key = { score: (e) => e.score?.mean, check: (e) => e.ck?.mean, cost: (e) => e.cost?.mean, time: (e) => e.time?.mean }[rankBy];
  const dir = rankBy === 'cost' || rankBy === 'time' ? 1 : -1;
  entries.sort((a, b) => { const x = key(a), y = key(b); if (x == null && y == null) return b.n - a.n; if (x == null) return 1; if (y == null) return -1; return (x - y) * dir || b.n - a.n; });
  // Modo e aviso vão como segunda linha (Ferramenta e Modelo) e o total de amostras é o denominador de Sucesso: a tabela cabe a partir de 1280px.
  $('#hRank').innerHTML = `<thead><tr><th class="r">Posição</th><th>Modelo</th><th>Ferramenta e modo</th><th class="r">Sucesso</th>
    <th class="r">Nota</th><th class="r">Checklist</th><th class="r">Custo</th><th class="r">Tempo</th></tr></thead><tbody>` +
    (entries.map((e, idx) => { const r0 = e.g[0];
      const note = [e.n < 3 ? 'poucas amostras' : '', e.prompts > 1 ? `mistura ${e.prompts} prompts` : ''].filter(Boolean).join(', ');
      return `<tr><td class="r">${key(e) != null ? idx + 1 : '—'}</td>
      <td class="strong${note ? ' has-note' : ''}">${esc(r0.modelLabel)}${r0.effort ? ` <span class="c3">${esc(r0.effort)}</span>` : ''}${note ? `<span class="cell-note text-warning">${note}</span>` : ''}</td><td class="has-note">${esc(r0.providerLabel)}<span class="cell-note c2">${MODE_LABEL[r0.mode]}</span></td>
      <td class="r">${e.ok}/${e.n}</td><td class="r">${fmtStat(e.score, fmtScore)}</td><td class="r">${fmtStat(e.ck, fmtPctN)}</td>
      <td class="r">${e.cost && e.est ? '~' : ''}${fmtStat(e.cost, fmtUsd)}</td><td class="r">${fmtStat(e.time, (x) => fmtDur(x))}</td></tr>`; }).join('') ||
      '<tr class="empty-row"><td colspan="8">Nenhuma instância no filtro atual.</td></tr>') + '</tbody>';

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
    (rows.map((r) => `<tr><td class="c2">${esc(fmtDateTime(r.createdAt))}</td><td><a href="#/run/${r.runId}">${esc(runName({ name: r.runName, title: r.promptTitle, prompt: r.prompt }))}</a></td>
      <td>${esc(r.providerLabel)}</td><td class="strong">${esc(r.modelLabel)}</td><td class="c2">${esc(r.effort || '—')}</td><td class="c2">${MODE_LABEL[r.mode]}</td>
      <td>${statusHtml(r.status)}</td><td>${r.askedQuestion ? '<span class="text-warning">perguntou</span>' : '<span class="c3">—</span>'}</td>
      <td class="r">${fmtDur(r.durationMs)}</td><td class="r">${fmtTok(r.tokensIn)}</td><td class="r">${fmtTok(r.usage?.cacheRead)}</td><td class="r">${fmtTok(r.tokensOut)}</td>
      <td class="r">${fmtCost(r)}</td><td class="r">${pct(r.quotaStart?.windows?.five_hour?.utilization)}</td>
      <td class="r">${r.verifyTotal != null ? `${r.verifyPassed}/${r.verifyTotal}` : '—'}</td>
      <td class="r">${r.checkScore != null ? `${r.checkScore}/${r.checkTotal}` : '—'}</td><td class="r">${r.score ?? '—'}</td></tr>`).join('') ||
      '<tr class="empty-row"><td colspan="17">Nenhuma instância no filtro atual.</td></tr>') + '</tbody>';
}
['hSearch', 'hProvider', 'hPeriod', 'hPrompt', 'hCategory', 'hRankBy'].forEach((id) => $('#' + id).addEventListener('input', renderHistory));
$('#csvBtn').onclick = () => {
  if (!historyData) return;
  const cols = ['createdAt', 'runId', 'promptTitle', 'type', 'verifyPassed', 'verifyTotal', 'checkScore', 'checkTotal', 'prompt', 'provider', 'model', 'effort', 'mode', 'status', 'durationMs', 'turns', 'tokensIn', 'cacheRead', 'tokensOut', 'costUsd', 'costEstimate', 'billing', 'quota5hStart', 'quota7dStart', 'score', 'askedQuestion', 'cliVersion'];
  const val = (r, c) => c === 'cacheRead' ? r.usage?.cacheRead : c === 'quota5hStart' ? r.quotaStart?.windows?.five_hour?.utilization : c === 'quota7dStart' ? r.quotaStart?.windows?.seven_day?.utilization : r[c];
  const csv = [cols.join(','), ...filteredRows().map((r) => cols.map((c) => { const v = val(r, c); return v == null ? '' : `"${String(v).replace(/"/g, '""')}"`; }).join(','))].join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
  a.download = `modelmark-historico-${new Date().toISOString().slice(0, 10)}.csv`;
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
    } else if (msg.type === 'run') {
      if (currentRun?.id === msg.runId) { currentRun.quota = msg.quota; currentRun.probe = msg.probe; renderCards(); }
    } else if (msg.type === 'quota') {
      config.quota[msg.provider] = msg.quota; renderQuotaBox();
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

// ---------------- COMPARTILHAR ----------------
function renderShareList() {
  const shares = currentRun?.shares || [];
  $('#shareList').innerHTML = shares.length ? [...shares].reverse().map((s) => {
    const left = s.expiresAt ? new Date(s.expiresAt) - Date.now() : null;
    const state = s.revoked ? 'Revogado' : left != null && left <= 0 ? 'Expirado' : left == null ? 'Sem validade' : `Expira em ${left >= 86400000 ? Math.ceil(left / 86400000) + ' d' : Math.max(1, Math.ceil(left / 3600000)) + ' h'}`;
    const live = s.url && !s.revoked && !(left != null && left <= 0);
    const act = s.url
      ? `<span class="row">${live ? `<button type="button" class="btn btn-text" data-copy="${esc(s.url)}">Copiar link</button><a class="btn btn-text" href="${esc(s.url)}" target="_blank" rel="noopener">Abrir</a><button type="button" class="btn btn-text danger" data-revoke="${s.id}">Revogar</button>` : ''}</span>`
      : `<button type="button" class="btn btn-text" data-open="${esc(s.file || s.folder)}">Mostrar na pasta</button>`;
    return `<li><span>${esc(fmtDateTime(s.createdAt))} · ${s.blind ? 'Cego' : 'Identificado'} · ${s.url ? 'Link' : 'Zip'}${s.url ? ` · <span class="${live ? '' : 'c3'}">${state}</span>` : ''}</span>${act}</li>`;
  }).join('') : '<li class="c3">Nenhum pacote gerado ainda.</li>';
}
async function refreshRun() { currentRun = await api(`/api/runs/${currentRun.id}`); renderCards(); renderShareList(); }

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
  if (cloudOk()) {
    const host = (cloud.baseUrl || '').replace(/^https:\/\//, '');
    $('#cloudWhere').innerHTML = `<span>Publica em <span class="strong-text">${esc(host)}</span>${cloud.accountName ? `, conta ${esc(cloud.accountName)}` : ''}.</span><button type="button" class="btn btn-text" id="cloudChangeBtn">Alterar</button>`;
  }
}
$('#shareBtn').onclick = async () => {
  $('#shareResult').textContent = ''; renderShareList(); $('#shareModal').classList.remove('hidden');
  try { cloud = await api('/api/cloud/status'); } catch { cloud = { configured: false }; }
  syncShareUi();
};
$$('input[name="shareVia"]').forEach((r) => r.onchange = syncShareUi);
// Configurar ou alterar a Cloudflare leva à tela de Configurações, lembrando de qual benchmark o usuário veio.
const goCloudSettings = () => { settingsReturn = currentRun?.id || null; location.hash = '#/settings'; };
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
async function showSettings() {
  showView('settings');
  currentRun = null; markHistory();
  cfEditing = false; $('#cfResult').textContent = ''; $('#cfToken').value = ''; $('#cfAccountField').classList.add('hidden');
  try { cloud = await api('/api/cloud/status'); } catch { cloud = { configured: false }; }
  $('#cfProject').value = cloud.projectName || 'modelmark-shares';
  renderSettings();
}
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
$$('[data-dialog-close]').forEach((b) => b.onclick = () => $('#shareModal').classList.add('hidden'));
$$('input[name="shareType"]').forEach((r) => r.onchange = () => { const open = $('input[name="shareType"]:checked').value === 'open'; $('#shareLogs').disabled = !open; if (!open) $('#shareLogs').checked = false; });
$('#shareGo').onclick = async () => {
  const btn = $('#shareGo'); btn.disabled = true; btn.textContent = 'Gerando…';
  try {
    const s = await api(`/api/runs/${currentRun.id}/share`, { method: 'POST', body: { blind: $('input[name="shareType"]:checked').value === 'blind', includeLogs: $('#shareLogs').checked, publish: via() === 'link', days: Number($('#shareDays').value) } });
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
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') $('#shareModal').classList.add('hidden'); });

// ---------------- ROTEAMENTO ----------------
function route() {
  closeModals();
  const m = location.hash.match(/^#\/run\/(.+)$/);
  if (m) showRun(decodeURIComponent(m[1]));
  else if (location.hash === '#/history') showHistory();
  else if (location.hash === '#/settings') showSettings();
  else showNew();
}

(async function init() {
  renderThemeBtn();
  $('#themeBtn').onclick = () => { MMUI.theme.toggle(); renderThemeBtn(true); };
  document.addEventListener('mm-theme', () => renderThemeBtn(false));
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => renderThemeBtn(false));

  config = await api('/api/config');
  config.quota ||= {};
  config.prompts = await api('/api/prompts');
  ['promptLib', 'permissions', 'schedule', 'runSort', 'hProvider', 'hPrompt', 'hCategory', 'hPeriod', 'hRankBy', 'previewView'].forEach((id) => enhanceSelect($('#' + id)));
  MMUI.enhanceSegmented($('#runViewSeg'));
  MMUI.enhanceSegmented($('#deviceSeg'));
  renderPromptLib();
  $('#promptLib').onchange = (e) => selectLibPrompt(e.target.value);
  $('#prompt').addEventListener('input', updatePromptLibInfo);
  renderQuotaBox();
  $('#rules').value = config.rules;
  $('#resetRules').onclick = () => { $('#rules').value = config.rules; };
  $('#addInstBtn').onclick = () => { const last = readInstances().at(-1); addInstanceRow(last ? { ...last } : {}); };
  $('#tripleBtn').onclick = () => {
    const last = readInstances().at(-1);
    if (!last) return;
    $$('#instances .inst-row').at(-1).remove();
    ['pure', 'skills', 'full'].forEach((mode) => addInstanceRow({ ...last, mode }));
  };
  $('#runBtn').onclick = submitRun;
  ['permissions', 'timeoutMin', 'schedule'].forEach((id) => $('#' + id).addEventListener('change', renderNeutrality));
  connectEvents();
  await loadHistory();
  window.addEventListener('hashchange', route);
  route();
})();
