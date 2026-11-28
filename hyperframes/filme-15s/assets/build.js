// Monta a árvore do filme. Nada aqui anima: o movimento fica em assets/scenes/.
(function (FM) {
  const LOGO = 'M4 5L10 11V27H4V5ZM13 14L16 17L19 14V27H13V14ZM22 11L28 5V27H22V11Z'; // public/logo.svg

  // Valores sintéticos, nunca atribuídos a um modelo real: só aparecem depois das letras.
  // A ordem [2, 0, 1] leva o card i para a posição order[i] e define a letra.
  FM.INST = [
    { name: 'Opus 5.5', sub: 'Claude Code · Só o modelo', stats: { tempo: 182, entrada: 148.7, saida: 7.9, custo: 0.62, checklist: 13, turnos: 7, arquivos: 1, ferramentas: 9 } },
    { name: 'Gemini 4 Hydrogen', sub: 'Antigravity · Só o modelo', stats: { tempo: 161, entrada: 96.4, saida: 5.2, custo: 0.21, checklist: 14, turnos: 5, arquivos: 2, ferramentas: 6 } },
    { name: 'GPT-5 Codex', sub: 'Codex CLI · Só o modelo', stats: { tempo: 224, entrada: 121.3, saida: 6.8, custo: 0.38, checklist: 15, turnos: 9, arquivos: 1, ferramentas: 12 } },
  ];
  FM.ORDER = [2, 0, 1];
  FM.ZOOM = 2;
  FM.PROMPT = 'Crie a landing page de um app financeiro.';

  FM.fmtStat = {
    tempo: (v) => Math.floor(v / 60) + 'm' + String(Math.floor(v % 60)).padStart(2, '0') + 's',
    entrada: (v) => FM.comma(v, 1) + 'k',
    saida: (v) => FM.comma(v, 1) + 'k',
    custo: (v) => '$' + FM.comma(v, 2),
    checklist: (v) => Math.round(v) + '/15',
    turnos: (v) => String(Math.round(v)),
    arquivos: (v) => String(Math.round(v)),
    ferramentas: (v) => String(Math.round(v)),
  };
  const LABEL = { tempo: 'Tempo', entrada: 'Entrada', saida: 'Saída', custo: 'Custo', checklist: 'Checklist', turnos: 'Turnos', arquivos: 'Arquivos', ferramentas: 'Ferramentas' };
  FM.LABEL = LABEL;

  const h = (tag, cls, html) => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (html != null) el.innerHTML = html;
    return el;
  };

  FM.build = function () {
    const L = FM.L;
    const stage = document.getElementById('stage');
    document.documentElement.dataset.theme = window.FILM.theme;
    if (L.W !== 1920) {
      for (const el of [document.documentElement, document.body]) { el.style.width = L.W + 'px'; el.style.height = L.H + 'px'; }
    }
    const R = (FM.R = { cards: [], caps: [] });

    R.tilt = h('div'); R.tilt.id = 'tilt'; R.tilt.style.perspective = '2600px';
    R.world = h('div'); R.world.id = 'world';
    R.inner = h('div'); R.inner.id = 'inner';
    R.inner.style.width = L.app.w + 'px'; R.inner.style.height = L.app.h + 'px';
    R.world.appendChild(R.inner);
    R.tilt.appendChild(R.world);
    stage.appendChild(R.tilt);

    // Janela
    R.panel = h('div'); R.panel.id = 'panel';
    R.panel.style.width = L.app.w + 'px'; R.panel.style.height = L.app.h + 'px';
    if (L.sidebar) {
      R.panel.innerHTML = `
        <div id="side">
          <div class="brand"><svg viewBox="0 0 32 32"><path d="${LOGO}"/></svg>ModelMark</div>
          <div class="nav">Novo benchmark</div><div class="nav">Histórico e uso</div><div class="nav">Configurações</div>
          <div class="group">Benchmarks</div>
          <div class="item on">Landing page SaaS<small>3 instâncias</small></div>
          <div class="item">Painel de receita<small>4 instâncias</small></div>
          <div class="quota"><div><span>Cota 5 horas</span><span class="v">41%</span></div><div class="track"><i></i></div></div>
        </div>
        <div id="head"><div><h1>Landing page SaaS</h1><p>3 instâncias, mesmas regras</p></div><div class="acts"><span>Reusar configuração</span><span>Compartilhar</span></div></div>`;
    } else {
      R.panel.style.background = 'transparent'; R.panel.style.border = '0';
    }
    R.inner.appendChild(R.panel);

    // Campo de prompt
    R.fieldLine = h('div'); R.fieldLine.id = 'fieldLine';
    R.field = h('div'); R.field.id = 'field';
    R.fieldText = h('div'); R.fieldText.id = 'fieldText';
    R.runBtn = h('div', null, 'Rodar benchmark'); R.runBtn.id = 'runBtn';
    R.field.append(R.fieldText, R.runBtn);
    R.caret = h('div'); R.caret.id = 'caret';
    R.inner.append(R.fieldLine, R.field, R.caret);

    // Tabela
    R.table = h('div'); R.table.id = 'table';
    const title = h('h2', null, 'Comparativo');
    title.style.left = L.rows.x + 12 + 'px'; title.style.top = L.tableTop - 8 + 'px';
    R.table.appendChild(title);
    R.tableTitle = title;
    R.ths = [];
    const addTh = (txt, right) => {
      const th = h('div', 'th', txt);
      th.style.top = L.rows.y - 24 + 'px';
      if (right != null) { th.style.right = L.app.w - (L.rows.x + right) + 'px'; th.style.width = 'auto'; th.style.position = 'absolute'; } else th.style.left = L.rows.x + L.nameX + 'px';
      R.table.appendChild(th); R.ths.push(th);
    };
    R.table.style.width = L.app.w + 'px'; R.table.style.height = L.app.h + 'px';
    addTh('Modelo');
    for (const k of Object.keys(L.cols)) addTh(LABEL[k], L.cols[k]);
    R.rules = [0, 1, 2, 3].map((i) => {
      const r = h('div', 'rule' + (i === 0 ? ' strong' : ''));
      r.style.left = L.rows.x + 'px'; r.style.top = L.rows.y + i * L.rows.h + 'px'; r.style.width = L.rows.w + 'px';
      R.table.appendChild(r);
      return r;
    });
    R.inner.appendChild(R.table);

    // Cards
    FM.INST.forEach((inst, i) => {
      const el = h('div', 'icard');
      const letter = 'Modelo ' + 'ABC'[FM.ORDER[i]];
      const title = h('div', 'mask c-title', `<span class="n">${inst.name}</span><span class="l">${letter}</span>`);
      const sub = h('div', 'mask c-sub', `<span class="n">${inst.sub}</span><span class="l">Só o modelo</span>`);
      const st = h('div', 'c-st');
      const thumb = h('div', 'thumb');
      const tail = h('div', 'tail', FM.PROMPT);
      const frame = h('div', 'frame', FM.PREVIEWS[i]);
      thumb.append(frame, tail);
      el.append(title, sub, st, thumb);

      const stats = {};
      for (const key of Object.keys(LABEL)) {
        const p = L.statPos[key];
        const s = h('div', 'stat', `<span class="k">${LABEL[key]}</span><span class="v"></span>`);
        s.style.left = p.x + 'px'; s.style.top = p.y + 'px';
        el.appendChild(s);
        stats[key] = { el: s, k: s.querySelector('.k'), v: s.querySelector('.v'), final: inst.stats[key], fmt: FM.fmtStat[key] };
      }
      R.inner.appendChild(el);
      R.cards.push({
        el, title, sub, st, thumb, tail, frame, stats,
        nameN: title.querySelector('.n'), nameL: title.querySelector('.l'),
        subN: sub.querySelector('.n'), subL: sub.querySelector('.l'),
        blocks: Array.from(frame.querySelectorAll('.b')),
      });
    });

    // Títulos
    for (const c of window.MARKS.captions) {
      const el = h('div', 'cap', `<span>${c.text}</span>`);
      el.style.left = L.caption.x + 'px'; el.style.top = L.caption.y + 'px';
      el.style.fontSize = L.caption.size + 'px'; el.style.lineHeight = L.caption.lh + 'px';
      stage.appendChild(el);
      R.caps.push({ el, inner: el.firstChild, c });
    }

    // Assinatura
    const NS = 'http://www.w3.org/2000/svg';
    R.ink = document.createElementNS(NS, 'svg');
    R.ink.id = 'ink';
    R.ink.setAttribute('viewBox', `0 0 ${L.W} ${L.H}`);
    R.ink.setAttribute('width', L.W); R.ink.setAttribute('height', L.H);
    R.bars = [0, 1, 2].map(() => { const p = document.createElementNS(NS, 'path'); R.ink.appendChild(p); return p; });
    stage.appendChild(R.ink);

    R.word = h('div', null, '<span>ModelMark</span>'); R.word.id = 'word';
    Object.assign(R.word.style, { left: L.word.x + 'px', top: L.word.y + 'px', width: L.word.w + 'px', height: L.word.lh + 'px', fontSize: L.word.size + 'px', lineHeight: L.word.lh + 'px' });
    R.tag = h('div', null, '<span>Mesmo prompt, vários modelos, lado a lado.</span>'); R.tag.id = 'tag';
    Object.assign(R.tag.style, { left: L.tag.x + 'px', top: L.tag.y + 'px', fontSize: L.tag.size + 'px', lineHeight: L.tag.lh + 'px' });
    if (L.tag.wrap) { R.tag.style.width = L.tag.wrap + 'px'; R.tag.style.whiteSpace = 'normal'; R.tag.style.textWrap = 'balance'; }
    stage.append(R.word, R.tag);

    // Mede a largura final dos valores para alinhar à direita na tabela
    R.cards.forEach((c) => {
      for (const s of Object.values(c.stats)) {
        s.v.textContent = s.fmt(s.final);
        s.vw = s.v.offsetWidth;
        s.v.textContent = '';
      }
    });

    // Mede o prompt letra a letra para o cursor; depois rasteriza a interface em 2x para ela seguir nítida sob a câmera
    R.promptW = [];
    for (let n = 0; n <= FM.PROMPT.length; n++) { R.fieldText.textContent = FM.PROMPT.slice(0, n); R.promptW.push(R.fieldText.offsetWidth); }
    R.fieldText.textContent = '';
    R.inner.style.zoom = FM.ZOOM;
  };
})(window.FM);
