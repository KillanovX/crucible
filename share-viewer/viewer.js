/* Página compartilhada do Crucible: só visualização (previews, testes automáticos, prompt e, no modo identificado, métricas). */
(() => {
  const D = window.MM_SHARE;
  const O = window.MMOut;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  if (!D) { document.body.innerHTML = '<p style="padding:32px">Arquivo data.js não encontrado.</p>'; return; }

  const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const fmtDate = (iso) => { const d = new Date(iso); return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`; };
  const fmtDateTime = (iso) => { const d = new Date(iso); return `${fmtDate(iso)}, ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
  const dec = (s) => String(s).replace('.', ',');
  const fmtDur = (ms) => (ms == null ? '—' : ms < 60000 ? `${(ms / 1000).toFixed(0)}s` : `${Math.floor(ms / 60000)}m${String(Math.round((ms % 60000) / 1000)).padStart(2, '0')}s`);
  const fmtTok = (n) => (n == null ? '—' : n >= 1e6 ? `${dec((n / 1e6).toFixed(2))}M` : n >= 1000 ? `${dec((n / 1000).toFixed(1))}k` : String(Math.round(n)));
  const fmtUsd = (v) => (v == null ? '—' : `$${dec(v < 0.01 ? v.toFixed(4) : v.toFixed(v < 1 ? 3 : 2))}`);
  const cost = (m) => (m.costUsd != null ? fmtUsd(m.costUsd) : m.costEstimate != null ? '~' + fmtUsd(m.costEstimate) : '—');
  const fileUrl = (it, p) => `resultados/${encodeURIComponent(it.key)}/${p.split('/').map(encodeURIComponent).join('/')}`;
  // Textos vêm embutidos no data.js (no zip aberto via file:// o fetch é bloqueado); o fetch fica de reserva.
  // Em file:// o fetch sempre falha; o preview então oferece abrir o arquivo em outra aba.
  const getText = (it) => (p) => (it.texts && p in it.texts ? Promise.resolve(it.texts[p])
    : location.protocol === 'file:' ? Promise.reject(new Error('não embutido'))
    : fetch(fileUrl(it, p)).then((r) => { if (!r.ok) throw new Error(r.status); return r.text(); }));
  const withPreview = () => D.items.filter((i) => O.viewsOf(i).length);
  const anyVerify = D.items.some((i) => i.verify);

  document.title = `${D.name} · Crucible`;
  $('#title').textContent = D.name;
  $('#sub').textContent = fmtDate(D.createdAt);
  $('#prompt').textContent = D.prompt;

  // Votação: só no link publicado (precisa do servidor da Cloudflare). Um voto por navegador; dá para trocar.
  const canVote = !!D.voting && /^https?:$/.test(location.protocol);
  const voterId = (() => {
    if (!canVote) return null;
    try { let v = localStorage.getItem('mm.voter'); if (!/^[a-f0-9]{32}$/.test(v || '')) { v = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join(''); localStorage.setItem('mm.voter', v); } return v; }
    catch { return [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join(''); }
  })();
  function showVotes(v) {
    for (const card of $$('#cards .icard')) {
      const key = card.dataset.key, btn = $('[data-act="vote"]', card), out = $('[data-votes]', card);
      if (!btn) continue;
      const mine = v?.mine === key;
      btn.textContent = mine ? 'Seu voto' : 'Votar neste';
      btn.setAttribute('aria-pressed', String(mine));
      // A contagem só aparece depois que o visitante vota, para não influenciar a escolha.
      const n = v?.counts?.[key] || 0;
      out.textContent = v?.mine ? `${n} ${n === 1 ? 'voto' : 'votos'}` : '';
    }
  }
  async function loadVotes() {
    try { const r = await fetch(`/api/vote?id=${D.shareId}&voter=${voterId}`); if (r.ok) showVotes(await r.json()); } catch {}
  }
  async function vote(key, btn) {
    btn.disabled = true;
    try {
      const r = await fetch('/api/vote', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: D.shareId, key, voter: voterId }) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || r.status);
      showVotes(d);
    } catch (e) { $('[data-votes]', btn.closest('.icard')).textContent = `Voto não registrado: ${e.message}`; }
    finally { btn.disabled = false; }
  }

  const ICON_EXT = '<svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M9 3h4v4M13 3L7.5 8.5M12 9.5V13H3V4h3.5"/></svg>';
  // Ícone do harness só no pacote identificado (o cego nem traz o provider); pacote antigo sem MMUI.harnessIcon fica sem ícone.
  const labelHtml = (it) => `${!D.blind && it.provider && window.MMUI?.harnessIcon ? window.MMUI.harnessIcon(it.provider) : ''}${esc(it.label)}`;
  function cardHtml(it) {
    const view = O.defaultView(it);
    const thumb = O.thumbHtml(it, (p) => fileUrl(it, p), it.ok === false ? 'Este modelo não concluiu a tarefa.' : 'Nenhuma saída visualizável.');
    const m = it.metrics;
    const tab = view?.path;
    return `<article class="panel icard" data-key="${esc(it.key)}">
      <div class="icard-head"><div><div class="icard-title">${labelHtml(it)}</div>${it.sub ? `<div class="icard-sub">${esc(it.sub)}</div>` : ''}</div></div>
      <div class="thumb" data-act="preview" role="button" aria-label="Abrir preview" tabindex="${view ? 0 : -1}">${thumb}</div>
      ${m || it.verify ? `<div class="stats">
        ${m ? `<div><span class="k">Tempo</span><span class="v">${fmtDur(m.durationMs)}</span></div>
        <div><span class="k">Entrada</span><span class="v">${fmtTok(m.tokensIn)}</span></div>
        <div><span class="k">Saída</span><span class="v">${fmtTok(m.tokensOut)}</span></div>
        <div><span class="k">Custo</span><span class="v">${cost(m)}</span></div>` : ''}
        ${it.verify ? `<div><span class="k">Testes</span><span class="v">${it.verify.passed}/${it.verify.total}</span></div>` : ''}
      </div>` : ''}
      <div class="icard-actions">
        ${canVote ? `<button type="button" class="btn btn-text" data-act="vote" aria-pressed="false">Votar neste</button><span class="vote-line" data-votes></span>` : ''}
        ${tab ? `<a class="btn btn-text" href="${fileUrl(it, tab)}" target="_blank" rel="noopener">${ICON_EXT}Abrir aba</a>` : ''}
        ${it.verify && view?.kind !== 'report' ? '<button type="button" class="btn btn-text" data-act="tests">Ver testes</button>' : ''}
        ${it.hasLog ? `<a class="btn btn-text" href="logs/${encodeURIComponent(it.key)}.txt" target="_blank" rel="noopener">Ver log</a>` : ''}
      </div>
    </article>`;
  }
  $('#cards').innerHTML = D.items.map(cardHtml).join('');
  for (const card of $$('#cards .icard')) { const it = D.items.find((i) => i.key === card.dataset.key); O.hydrate(card, getText(it)); }
  function scaleThumbs() { $$('.thumb iframe').forEach((f) => { f.style.transform = `scale(${f.parentElement.clientWidth / 1280})`; }); }
  scaleThumbs();
  window.addEventListener('resize', scaleThumbs);

  // Comparativo ordenável (só no pacote identificado). Ciclo por coluna: crescente, decrescente, ordem original.
  const SORT = {
    testes: ['Testes', (m, it) => (it.verify?.total ? it.verify.passed / it.verify.total : null)],
    tempo: ['Tempo', (m) => m.durationMs], entrada: ['Entrada', (m) => m.tokensIn], saida: ['Saída', (m) => m.tokensOut],
    custo: ['Custo', (m) => (m.costUsd != null ? m.costUsd : m.costEstimate)], turnos: ['Turnos', (m) => m.turns], arquivos: ['Arquivos', (m) => m.fileCount],
  };
  let sort = null;
  const sortTh = (key) => {
    const s = sort?.key === key ? sort.dir : 0;
    const d = s === -1 ? 'M2.5 4.5L6 8l3.5-3.5' : 'M2.5 7.5L6 4l3.5 3.5';
    return `<th class="r" aria-sort="${s === 1 ? 'ascending' : s === -1 ? 'descending' : 'none'}"><button type="button" class="th-sort" data-sort="${key}">${SORT[key][0]}<svg class="ico" viewBox="0 0 12 12" aria-hidden="true"><path d="${d}"/></svg></button></th>`;
  };
  function renderCompare() {
    let rows = D.items;
    if (sort) {
      const get = SORT[sort.key][1], val = (it) => { const v = get(it.metrics || {}, it); return typeof v === 'number' && Number.isFinite(v) ? v : null; };
      rows = [...rows].sort((a, b) => { const x = val(a), y = val(b); if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1; return (x - y) * sort.dir; });
    }
    $('#compare').innerHTML = `<thead><tr><th>Modelo</th><th>Ferramenta e modo</th>${anyVerify ? sortTh('testes') : ''}${sortTh('tempo')}${sortTh('entrada')}${sortTh('saida')}${sortTh('custo')}${sortTh('turnos')}${sortTh('arquivos')}</tr></thead><tbody>` +
      rows.map((it) => { const m = it.metrics || {}; return `<tr><td class="strong">${labelHtml(it)}</td><td class="c2">${esc(it.sub || '')}</td>${anyVerify ? `<td class="r">${it.verify ? `${it.verify.passed}/${it.verify.total}` : '—'}</td>` : ''}<td class="r">${fmtDur(m.durationMs)}</td><td class="r">${fmtTok(m.tokensIn)}</td><td class="r">${fmtTok(m.tokensOut)}</td><td class="r">${cost(m)}</td><td class="r">${m.turns ?? '—'}</td><td class="r">${m.fileCount ?? '—'}</td></tr>`; }).join('') + '</tbody>';
  }
  if (!D.blind) {
    $('#comparePanel').classList.remove('hidden');
    renderCompare();
    $('#compare').addEventListener('click', (e) => {
      const b = e.target.closest('[data-sort]');
      if (!b) return;
      const key = b.dataset.sort;
      sort = sort?.key !== key ? { key, dir: 1 } : sort.dir === 1 ? { key, dir: -1 } : null;
      const wrap = $('#compare').parentElement, left = wrap.scrollLeft;
      renderCompare();
      $(`#compare [data-sort="${key}"]`)?.focus({ preventScroll: true });
      wrap.scrollLeft = left;
    });
  }

  // ---------- preview ----------
  const pv = { it: null, view: null, width: '100%' };
  const viewKey = (v) => (v ? `${v.kind}|${v.path || ''}` : '');
  if (window.MMUI) window.MMUI.enhanceSelect($('#previewView'));
  function openPreview(it, view) {
    const list = withPreview();
    if (!it || !list.length) return;
    const views = O.viewsOf(it);
    pv.it = it;
    pv.view = views.find((v) => O.sameView(v, view)) || views.find((v) => v.kind === view?.kind) || O.defaultView(it) || views[0];
    $('#previewTitle').textContent = `${it.label} · ${list.indexOf(it) + 1} de ${list.length}`;
    $('#previewView').innerHTML = views.map((v) => `<option value="${esc(viewKey(v))}">${esc(v.kind === 'report' ? v.label : `${O.KIND_LABEL[v.kind]} · ${v.label}`)}</option>`).join('');
    $('#previewView').value = viewKey(pv.view);
    ($('#previewView').closest('.select') || $('#previewView')).classList.toggle('hidden', views.length < 2);
    renderStage();
    $('#previewModal').classList.remove('hidden');
  }
  function renderStage() {
    $('#deviceSeg').classList.toggle('hidden', pv.view?.kind !== 'html');
    O.renderStage($('#previewStage'), pv.it, pv.view, (p) => fileUrl(pv.it, p), getText(pv.it), { width: pv.width, fmtDateTime });
  }
  const step = (d) => { const list = withPreview(); const k = list.indexOf(pv.it); openPreview(list[(k + d + list.length) % list.length], pv.view); };
  $('#previewView').addEventListener('change', (e) => { pv.view = O.viewsOf(pv.it).find((v) => viewKey(v) === e.target.value) || pv.view; renderStage(); });
  $('#cards').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const it = D.items.find((i) => i.key === btn.closest('.icard').dataset.key);
    if (btn.dataset.act === 'preview' && O.defaultView(it)) openPreview(it, O.defaultView(it));
    if (btn.dataset.act === 'tests') openPreview(it, { kind: 'report', path: null });
    if (btn.dataset.act === 'vote') vote(it.key, btn);
  });
  if (canVote) loadVotes();
  $('#cards').addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.thumb[data-act]')) { e.preventDefault(); e.target.click(); } });
  $('#prevBtn').onclick = () => step(-1);
  $('#nextBtn').onclick = () => step(1);
  $$('#deviceSeg button').forEach((b) => b.onclick = () => {
    $$('#deviceSeg button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    pv.width = b.dataset.w;
    const f = $('#previewStage iframe'); if (f) f.style.width = b.dataset.w;
  });
  const closeModal = () => { $('#previewModal').classList.add('hidden'); $('#previewStage').innerHTML = ''; pv.it = null; };
  $$('[data-close]').forEach((b) => b.onclick = closeModal);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !e.defaultPrevented && !e.target.closest('.select')) closeModal();
    if (!$('#previewModal').classList.contains('hidden') && !e.target.closest('.select, video')) {
      if (e.key === 'ArrowRight') step(1);
      if (e.key === 'ArrowLeft') step(-1);
    }
  });
})();
