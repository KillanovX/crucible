/* ModelMark — visualização das saídas por tipo (página, imagem, vídeo, tabela, JSON, texto e testes automáticos).
   Usado pelo app e pela página compartilhada. Um "item" tem: preview {kind, path}, outputs [{path, kind, size}],
   verify {status, passed, total, checks, error}, e opcionalmente texts {path: conteúdo} (pacote compartilhado). */
(() => {
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const KIND_LABEL = { html: 'Página', image: 'Imagem', video: 'Vídeo', table: 'Tabela', data: 'JSON', text: 'Texto ou código', report: 'Testes automáticos' };
  const TEXT_KINDS = new Set(['table', 'data', 'text']);
  const dec = (s) => String(s).replace('.', ',');
  const fmtSize = (b) => (b == null ? '' : b < 1024 ? `${b} B` : b < 1048576 ? `${dec((b / 1024).toFixed(1))} KB` : `${dec((b / 1048576).toFixed(1))} MB`);

  function parseCsv(text, maxRows = Infinity) {
    const rows = []; let row = [], cell = '', q = false;
    const sep = text.split('\n', 1)[0].includes('\t') && !text.split('\n', 1)[0].includes(',') ? '\t' : ',';
    for (let i = 0; i < text.length && rows.length < maxRows; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
      else if (c === '"') q = true;
      else if (c === sep) { row.push(cell); cell = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
      else cell += c;
    }
    if ((cell !== '' || row.length) && rows.length < maxRows) { row.push(cell); rows.push(row); }
    return rows.filter((r) => !(r.length === 1 && r[0] === ''));
  }
  const countLines = (text) => text.split(/\r?\n/).filter((l) => l.trim()).length;
  const isNum = (s) => /^\s*[-+]?[\d.,]+\s*$/.test(s);

  // Visões disponíveis para o seletor do preview: testes (se houver) + cada saída.
  function viewsOf(item) {
    const out = [];
    if (item.verify && (item.verify.status === 'done' || item.verify.status === 'error' || item.verify.status === 'running' || item.verify.total != null)) out.push({ kind: 'report', path: null, label: KIND_LABEL.report });
    for (const o of item.outputs || []) out.push({ kind: o.kind, path: o.path, label: `${o.path}${o.size != null ? ` · ${fmtSize(o.size)}` : ''}` });
    if (!out.length && item.entry) out.push({ kind: 'html', path: item.entry, label: item.entry });
    return out;
  }
  const defaultView = (item) => item.preview || (item.entry ? { kind: 'html', path: item.entry } : null);
  const sameView = (a, b) => !!a && !!b && a.kind === b.kind && (a.path || null) === (b.path || null);

  // ---------- relatório de testes ----------
  function verifySummary(v) {
    if (!v) return '';
    if (v.status === 'running') return 'Verificando…';
    if (v.status === 'error') return 'Verificação falhou';
    return `${v.passed}/${v.total}`;
  }
  function reportThumb(v) {
    if (!v || v.status === 'running') return `<div class="thumb-report"><div class="tr-head">Verificando…</div></div>`;
    if (v.status === 'error') return `<div class="thumb-report"><div class="tr-head text-danger">Verificação falhou</div><p class="c3">${esc(v.error || '')}</p></div>`;
    return `<div class="thumb-report"><div class="tr-head"><span class="num">${v.passed}/${v.total}</span> testes passaram</div><ul>${(v.checks || []).map((c) =>
      `<li><span class="tr-st ${c.ok ? 'c3' : 'text-danger'}">${c.ok ? 'Passou' : 'Falhou'}</span><span class="tr-name">${esc(c.name)}</span></li>`).join('')}</ul></div>`;
  }
  function reportStage(v, opts) {
    const action = opts.reverify ? `<button type="button" class="btn btn-text" data-reverify>${v?.status === 'running' ? 'Verificando…' : 'Verificar de novo'}</button>` : '';
    if (!v || v.status === 'running') return `<div class="report"><div class="report-head"><div><h2>Verificando…</h2><p class="c3 t-small">Os testes automáticos estão rodando.</p></div>${action}</div></div>`;
    const when = v.at ? (opts.fmtDateTime ? opts.fmtDateTime(v.at) : v.at) : '';
    if (v.status === 'error') return `<div class="report"><div class="report-head"><div><h2>Verificação falhou</h2><p class="c3 t-small">${esc(when)}</p></div>${action}</div><p class="text-danger t-small">${esc(v.error || '')}</p></div>`;
    const dur = v.durationMs != null ? `, em ${dec((v.durationMs / 1000).toFixed(1))}s` : '';
    return `<div class="report"><div class="report-head"><div><h2><span class="num">${v.passed}</span> de <span class="num">${v.total}</span> testes passaram</h2>
      <p class="c3 t-small">${when ? `Verificado em ${esc(when)}${dur}. ` : ''}Mesmo verificador para todas as instâncias.</p></div>${action}</div>
      <ul class="report-list">${(v.checks || []).map((c) => `<li><span class="report-st ${c.ok ? 'c2' : 'text-danger'}">${c.ok ? 'Passou' : 'Falhou'}</span>
        <div class="report-body"><div>${esc(c.name)}</div>${c.detail ? `<div class="c3 t-small">${esc(c.detail)}</div>` : ''}</div></li>`).join('')}</ul></div>`;
  }

  // ---------- texto: tabela, JSON, texto ----------
  function tableHtml(text, maxRows, small) {
    const rows = parseCsv(text, maxRows + 1);
    if (!rows.length) return '<p class="c3">Arquivo vazio.</p>';
    const [head, ...body] = rows;
    const numCol = head.map((_, k) => body.length > 0 && body.every((r) => r[k] == null || r[k] === '' || isNum(r[k])));
    return `<table class="${small ? 'mini-table' : ''}"><thead><tr>${head.map((h, k) => `<th class="${numCol[k] ? 'r' : ''}">${esc(h)}</th>`).join('')}</tr></thead>
      <tbody>${body.slice(0, maxRows).map((r) => `<tr>${head.map((_, k) => `<td class="${numCol[k] ? 'r num' : ''}">${esc(r[k] ?? '')}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  }
  function prettyJson(text) { try { return JSON.stringify(JSON.parse(text), null, 2); } catch { return text; } }
  // Array de objetos (ex.: extração estruturada) vira tabela; valores aninhados ficam compactos na célula.
  function jsonRows(text) {
    let v; try { v = JSON.parse(text); } catch { return null; }
    if (!Array.isArray(v) || !v.length || !v.every((o) => o && typeof o === 'object' && !Array.isArray(o))) return null;
    const keys = [...new Set(v.flatMap((o) => Object.keys(o)))];
    return { keys, rows: v };
  }
  const jsonCell = (x) => (x == null ? '<span class="c3">null</span>' : Array.isArray(x) && x.every((i) => i && typeof i === 'object')
    ? esc(x.map((i) => Object.values(i).join(' × ')).join(', ')) : esc(typeof x === 'object' ? JSON.stringify(x) : x));
  function jsonTableHtml(t, maxRows, small) {
    return `<table class="${small ? 'mini-table' : ''}"><thead><tr>${t.keys.map((k) => `<th>${esc(k)}</th>`).join('')}</tr></thead>
      <tbody>${t.rows.slice(0, maxRows).map((o) => `<tr>${t.keys.map((k) => `<td class="${typeof o[k] === 'number' ? 'r num' : ''}">${jsonCell(o[k])}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  }
  function textThumb(kind, text) {
    if (kind === 'table') return `<div class="thumb-text thumb-table">${tableHtml(text, 8, true)}</div>`;
    const jt = kind === 'data' && jsonRows(text);
    if (jt) return `<div class="thumb-text thumb-table">${jsonTableHtml(jt, 8, true)}</div>`;
    const t = kind === 'data' ? prettyJson(text) : text;
    return `<pre class="thumb-text">${esc(t.split('\n').slice(0, 24).join('\n'))}</pre>`;
  }
  // meta (pacote compartilhado): { rows: total real de linhas da tabela, partial: o texto embutido é só o começo do arquivo }.
  const ICON_EXT = '<svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M9 3h4v4M13 3L7.5 8.5M12 9.5V13H3V4h3.5"/></svg>';
  // Linha de aviso acima do conteúdo, com a ação de abrir o arquivo inteiro como botão de texto.
  const docNote = (msg, url, label) => `<div class="doc-note"><p class="c3 t-small">${msg}</p>${url ? `<a class="btn btn-text" href="${esc(url)}" target="_blank" rel="noopener">${ICON_EXT}${label}</a>` : ''}</div>`;
  function textStage(kind, text, meta = {}, url) {
    if (kind === 'table') {
      const total = meta.rows ?? Math.max(0, countLines(text) - 1), shown = Math.min(total, 1000);
      return `<div class="doc-stage">${shown < total ? docNote(`Mostrando ${shown} de ${total} linhas.`, url, 'Abrir o arquivo completo') : `<p class="c3 t-small">${total} linhas.</p>`}<div class="table-wrap">${tableHtml(text, 1000, false)}</div></div>`;
    }
    const note = meta.partial ? docNote('Mostrando o começo do arquivo.', url, 'Abrir o arquivo completo') : '';
    const jt = kind === 'data' && !meta.partial && jsonRows(text);
    if (jt) return `<div class="doc-stage">${docNote(`${jt.rows.length} objetos.`, url, 'Abrir o JSON completo')}<div class="table-wrap">${jsonTableHtml(jt, 1000, false)}</div></div>`;
    const t = kind === 'data' && !meta.partial ? prettyJson(text) : text;
    return `<div class="doc-stage">${note}<pre class="doc-pre">${esc(t.length > 400000 ? t.slice(0, 400000) + '\n…' : t)}</pre></div>`;
  }

  // ---------- miniatura ----------
  const iframeSandbox = (url) => {
    try {
      if (new URL(url, location.href).origin !== location.origin) {
        return 'allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-pointer-lock';
      }
    } catch {}
    return 'allow-scripts';
  };
  // Retorna o HTML de dentro do .thumb. Saídas de texto são preenchidas depois por hydrate().
  function thumbHtml(item, urlOf, fallbackText) {
    const v = defaultView(item);
    if (!v) return `<div class="tail">${esc(fallbackText || 'Nenhuma saída visualizável.')}</div>`;
    if (v.kind === 'report') return reportThumb(item.verify);
    const url = urlOf(v.path);
    if (v.kind === 'html') return `<iframe loading="lazy" sandbox="${iframeSandbox(url)}" src="${esc(url)}" tabindex="-1" title="Miniatura"></iframe>`;
    if (v.kind === 'image') return `<img class="thumb-media" src="${esc(url)}" alt="" loading="lazy">`;
    if (v.kind === 'video') return `<video class="thumb-media" src="${esc(url)}" muted loop autoplay playsinline preload="metadata" tabindex="-1"></video>`;
    return `<div class="thumb-text" data-text-kind="${v.kind}" data-text-path="${esc(v.path)}"></div>`;
  }
  // Preenche miniaturas de texto. getText(path) => Promise<string>.
  function hydrate(root, getText) {
    for (const el of root.querySelectorAll('[data-text-path]:not([data-hydrated])')) {
      el.dataset.hydrated = '1';
      getText(el.dataset.textPath).then((t) => { el.outerHTML = textThumb(el.dataset.textKind, t); }).catch(() => { el.textContent = 'Não foi possível mostrar o arquivo aqui.'; });
    }
  }

  // ---------- palco do preview ----------
  // opts: { width (html), reverify (bool), fmtDateTime }
  async function renderStage(el, item, view, urlOf, getText, opts = {}) {
    el.dataset.kind = view?.kind || '';
    const token = {}; el._mmToken = token; // navegação rápida: só a última leitura de arquivo desenha
    if (!view) { el.innerHTML = '<div class="doc-stage"><p class="c3">Nenhuma saída visualizável.</p></div>'; return; }
    if (view.kind === 'report') { el.innerHTML = reportStage(item.verify, opts); return; }
    const url = urlOf(view.path);
    if (view.kind === 'html') { el.innerHTML = `<iframe class="stage-frame" sandbox="${iframeSandbox(url)}" src="${esc(url)}" title="Preview" style="width:${esc(opts.width || '100%')}"></iframe>`; return; }
    if (view.kind === 'image') { el.innerHTML = `<div class="media-stage"><img src="${esc(url)}" alt="${esc(view.path)}"></div>`; return; }
    if (view.kind === 'video') { el.innerHTML = `<div class="media-stage"><video src="${esc(url)}" controls autoplay loop muted playsinline></video></div>`; return; }
    el.innerHTML = '<div class="doc-stage"><p class="c3">Carregando…</p></div>';
    try { const t = await getText(view.path); if (el._mmToken === token) el.innerHTML = textStage(view.kind, t, item.textMeta?.[view.path], url); }
    catch { if (el._mmToken === token) el.innerHTML = `<div class="doc-stage">${docNote('Não foi possível mostrar o arquivo aqui.', url, 'Abrir em outra aba')}</div>`; }
  }

  window.MMOut = { KIND_LABEL, TEXT_KINDS, viewsOf, defaultView, sameView, thumbHtml, hydrate, renderStage, verifySummary, parseCsv, fmtSize };
})();
