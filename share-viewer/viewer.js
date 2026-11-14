/* Página compartilhada do ModelMark: só visualização (previews, prompt e, no modo identificado, métricas). */
(() => {
  const D = window.MM_SHARE;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  if (!D) { document.body.innerHTML = '<p style="padding:32px">Arquivo data.js não encontrado.</p>'; return; }

  const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const fmtDate = (iso) => { const d = new Date(iso); return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`; };
  const dec = (s) => String(s).replace('.', ',');
  const fmtDur = (ms) => (ms == null ? '—' : ms < 60000 ? `${(ms / 1000).toFixed(0)}s` : `${Math.floor(ms / 60000)}m${String(Math.round((ms % 60000) / 1000)).padStart(2, '0')}s`);
  const fmtTok = (n) => (n == null ? '—' : n >= 1e6 ? `${dec((n / 1e6).toFixed(2))}M` : n >= 1000 ? `${dec((n / 1000).toFixed(1))}k` : String(Math.round(n)));
  const fmtUsd = (v) => (v == null ? '—' : `$${dec(v < 0.01 ? v.toFixed(4) : v.toFixed(v < 1 ? 3 : 2))}`);
  const cost = (m) => (m.costUsd != null ? fmtUsd(m.costUsd) : m.costEstimate != null ? '~' + fmtUsd(m.costEstimate) : '—');
  const url = (it) => `resultados/${encodeURIComponent(it.key)}/${it.entry.split('/').map(encodeURIComponent).join('/')}`;
  const withEntry = () => D.items.filter((i) => i.entry);

  document.title = `${D.name} · ModelMark`;
  $('#title').textContent = D.name;
  $('#sub').textContent = fmtDate(D.createdAt);
  $('#prompt').textContent = D.prompt;

  function cardHtml(it) {
    const thumb = it.entry
      ? `<iframe loading="lazy" src="${url(it)}" tabindex="-1" title="Miniatura"></iframe>`
      : `<div class="tail">${it.ok === false ? 'Este modelo não concluiu a tarefa.' : 'Nenhum HTML gerado.'}</div>`;
    const m = it.metrics;
    return `<article class="panel icard" data-key="${esc(it.key)}">
      <div class="icard-head"><div><div class="icard-title">${esc(it.label)}</div>${it.sub ? `<div class="icard-sub">${esc(it.sub)}</div>` : ''}</div></div>
      <div class="thumb" data-act="preview" role="button" aria-label="Abrir preview" tabindex="${it.entry ? 0 : -1}">${thumb}</div>
      ${m ? `<div class="stats">
        <div><span class="k">Tempo</span><span class="v">${fmtDur(m.durationMs)}</span></div>
        <div><span class="k">Entrada</span><span class="v">${fmtTok(m.tokensIn)}</span></div>
        <div><span class="k">Saída</span><span class="v">${fmtTok(m.tokensOut)}</span></div>
        <div><span class="k">Custo</span><span class="v">${cost(m)}</span></div>
      </div>` : ''}
      <div class="icard-actions">
        ${it.entry ? `<a class="btn btn-text" href="${url(it)}" target="_blank" rel="noopener"><svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M9 3h4v4M13 3L7.5 8.5M12 9.5V13H3V4h3.5"/></svg>Abrir aba</a>` : ''}
        ${it.hasLog ? `<a class="btn btn-text" href="logs/${encodeURIComponent(it.key)}.txt" target="_blank" rel="noopener">Ver log</a>` : ''}
      </div>
    </article>`;
  }
  $('#cards').innerHTML = D.items.map(cardHtml).join('');
  function scaleThumbs() { $$('.thumb iframe').forEach((f) => { f.style.transform = `scale(${f.parentElement.clientWidth / 1280})`; }); }
  scaleThumbs();
  window.addEventListener('resize', scaleThumbs);

  // Comparativo ordenável (só no pacote identificado). Ciclo por coluna: crescente, decrescente, ordem original.
  const SORT = {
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
      const get = SORT[sort.key][1], val = (it) => { const v = get(it.metrics || {}); return typeof v === 'number' && Number.isFinite(v) ? v : null; };
      rows = [...rows].sort((a, b) => { const x = val(a), y = val(b); if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1; return (x - y) * sort.dir; });
    }
    $('#compare').innerHTML = `<thead><tr><th>Modelo</th><th>Ferramenta e modo</th>${sortTh('tempo')}${sortTh('entrada')}${sortTh('saida')}${sortTh('custo')}${sortTh('turnos')}${sortTh('arquivos')}</tr></thead><tbody>` +
      rows.map((it) => { const m = it.metrics || {}; return `<tr><td class="strong">${esc(it.label)}</td><td class="c2">${esc(it.sub || '')}</td><td class="r">${fmtDur(m.durationMs)}</td><td class="r">${fmtTok(m.tokensIn)}</td><td class="r">${fmtTok(m.tokensOut)}</td><td class="r">${cost(m)}</td><td class="r">${m.turns ?? '—'}</td><td class="r">${m.fileCount ?? '—'}</td></tr>`; }).join('') + '</tbody>';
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

  $('#cards').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-act="preview"]');
    if (!btn) return;
    const k = withEntry().findIndex((i) => i.key === btn.closest('.icard').dataset.key);
    if (k >= 0) openPreview(k);
  });
  $('#cards').addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.thumb[data-act]')) { e.preventDefault(); e.target.click(); } });

  let pIdx = 0;
  function openPreview(k) {
    const list = withEntry();
    pIdx = (k + list.length) % list.length;
    const it = list[pIdx];
    $('#previewTitle').textContent = `${it.label} · ${pIdx + 1} de ${list.length}`;
    $('#previewFrame').src = url(it);
    $('#previewModal').classList.remove('hidden');
  }
  $('#prevBtn').onclick = () => openPreview(pIdx - 1);
  $('#nextBtn').onclick = () => openPreview(pIdx + 1);
  $$('#deviceSeg button').forEach((b) => b.onclick = () => {
    $$('#deviceSeg button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    $('#previewFrame').style.width = b.dataset.w;
  });
  const closeModal = () => { $('#previewModal').classList.add('hidden'); $('#previewFrame').src = 'about:blank'; };
  $$('[data-close]').forEach((b) => b.onclick = closeModal);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeModal();
    if (!$('#previewModal').classList.contains('hidden')) {
      if (e.key === 'ArrowRight') openPreview(pIdx + 1);
      if (e.key === 'ArrowLeft') openPreview(pIdx - 1);
    }
  });
})();
