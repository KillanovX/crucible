// 2 a 12 s: o campo se divide em três cards, os previews nascem, os nomes somem e os cards viram linhas.
(function (FM) {
  const M = window.MARKS, E = FM.E;

  function cardRect(t, i) {
    const L = FM.L, F = L.field;
    const third = F.w / 3;
    const start = { x: F.x + third * i, y: F.y, w: third, h: F.h };
    const from = L.pos[i], to = L.pos[FM.ORDER[i]];
    const row = { x: L.rows.x, y: L.rows.y + FM.ORDER[i] * L.rows.h, w: L.rows.w, h: L.rows.h };

    const ox = FM.p(t, M.split, 0.7, E.out), oy = FM.p(t, M.split + 0.12 + i * 0.05, 0.85, E.out);
    let r = { x: FM.mix(start.x, from.x, ox), w: FM.mix(start.w, from.w, ox), y: FM.mix(start.y, from.y, oy), h: FM.mix(start.h, from.h, oy) };
    const sh = FM.p(t, M.shuffle + i * 0.05, 0.85, E.inOut);
    r = FM.mixRect(r, to, sh);
    // Arco leve: quem vai mais longe passa por cima
    const raw = FM.clamp((t - M.shuffle - i * 0.05) / 0.85);
    const far = Math.abs(FM.ORDER[i] - i) > 1;
    const lift = (far ? -24 : 8) * Math.sin(Math.PI * raw);
    r = { ...r, y: FM.L.tall ? r.y : r.y + lift, x: FM.L.tall ? r.x + lift : r.x };
    const c0 = M.collapse + FM.ORDER[i] * 0.07;
    const co = FM.p(t, c0, 0.58, E.inOut), coX = FM.p(t, c0 + 0.42, 0.68, E.inOut);
    r = { x: FM.mix(r.x, row.x, coX), w: FM.mix(r.w, row.w, coX), y: FM.mix(r.y, row.y, co), h: FM.mix(r.h, row.h, co) };
    return { r, co, coX, far, raw };
  }

  FM.scenes.push(function cards(t) {
    const L = FM.L, R = FM.R;
    R.cards.forEach((c, i) => {
      const alive = t >= M.split && t < M.fold + 0.04;
      c.el.style.display = alive ? 'block' : 'none';
      if (!alive) return;

      const { r, co, coX, far, raw } = cardRect(t, i);
      FM.place(c.el, r);
      c.el.style.zIndex = raw > 0 && raw < 1 && far ? 5 : 2;

      // Superfície: nasce com a cor do campo e assenta no token de superfície
      const settle = FM.p(t, M.split + 0.1, 0.6, E.soft);
      const base = FM.tint('var(--field)', 'var(--surface)', settle);
      c.el.style.background = co > 0 ? `color-mix(in srgb, ${base} ${((1 - FM.clamp(co * 1.6)) * 100).toFixed(1)}%, transparent)` : base;

      // Borda: acende quando a instância conclui
      const done = M.done[i];
      const flash = FM.p(t, done, 0.12, E.soft) * (1 - FM.p(t, done + 0.12, 0.6, E.soft));
      const edge = FM.tint('var(--border)', 'var(--border-strong)', flash);
      const borderIn = FM.p(t, M.split + 0.15, 0.4, E.soft);
      c.el.style.borderColor = `color-mix(in srgb, ${edge} ${(borderIn * (1 - FM.clamp(co * 1.6)) * 100).toFixed(1)}%, transparent)`;

      // Cabeçalho
      const headIn = FM.p(t, M.split + 0.32 + i * 0.05, 0.5);
      const nameOut = FM.p(t, M.namesOut + i * 0.09, 0.4, E.inOut);
      const letterIn = FM.p(t, M.lettersIn + FM.ORDER[i] * 0.125, 0.55, E.out);
      for (const [n, l] of [[c.nameN, c.nameL], [c.subN, c.subL]]) {
        n.style.transform = `translateY(${(1 - headIn) * 110 - nameOut * 110}%)`;
        l.style.transform = `translateY(${(1 - letterIn) * 110}%)`;
      }
      c.title.style.left = FM.mix(L.titleX || 16, L.nameX, co) + 'px';
      c.title.style.top = FM.mix(16, 16, co) + 'px';
      c.sub.style.left = (L.titleX || 16) + 'px';
      c.sub.style.opacity = 1 - FM.clamp(co * 3);

      const isDone = t >= done;
      c.st.textContent = t < M.split + 0.4 ? '' : isDone ? 'Concluído' : 'Rodando';
      c.st.style.color = isDone ? 'var(--text-secondary)' : 'var(--text)';
      c.st.style.fontWeight = isDone ? 400 : 500;
      c.st.style.opacity = headIn * (1 - FM.clamp(co * 3));

      // Preview: prompt primeiro, depois os blocos nascem, cada instância no seu ritmo
      const T = L.card.thumb;
      const thumbR = FM.mixRect(T, L.swatch, co);
      FM.place(c.thumb, thumbR);
      c.thumb.style.opacity = FM.p(t, M.split + 0.22, 0.4, E.soft);
      c.thumb.style.borderRadius = FM.mix(0, 4, co) + 'px';
      c.frame.style.transform = `scale(${thumbR.w / 1280})`;
      const b0 = M.buildStart + [0, 0.12, 0.05][i], b1 = done;
      const build = FM.clamp((t - b0) / (b1 - b0));
      c.tail.style.opacity = FM.p(t, M.split + 0.45, 0.3, E.soft) * (1 - FM.p(t, b0 - 0.05, 0.2, E.soft));
      c.frame.style.opacity = t >= b0 ? 1 : 0;
      const n = c.blocks.length;
      c.blocks.forEach((el, k) => {
        const a = FM.clamp((build * (n + 0.6) - k) / 0.9);
        const e = E.out(a);
        el.style.opacity = e;
        el.style.transform = `translateY(${(1 - e) * 14}px)`;
      });

      // Métricas: só existem depois das letras
      const statsIn = FM.p(t, M.split + 0.55 + i * 0.05, 0.45, E.soft);
      const count = E.settle(FM.clamp((t - (M.valuesIn + FM.ORDER[i] * 0.09)) / 0.95));
      for (const key of Object.keys(c.stats)) {
        const s = c.stats[key], P = L.statPos[key];
        const right = L.cols[key];
        if (right != null) {
          const tx = right - s.vw;
          // Na fase estreita a primeira linha de métricas se compacta à direita do nome; depois abre nas colunas
          const firstRow = P.y === L.statPos.tempo.y;
          const mid = L.tall || !firstRow ? (L.tall ? tx : P.x) : 160 + (P.x - 16) * 0.6;
          s.el.style.left = FM.mix(FM.mix(P.x, mid, co), tx, coX) + 'px';
          s.el.style.top = FM.mix(P.y, 0, co) + 'px';
          s.k.style.opacity = 1 - FM.clamp(co * 2.4);
          s.el.style.opacity = statsIn * (firstRow || L.tall ? 1 : Math.max(1 - FM.clamp(co * 3), coX * coX));
          s.el.style.paddingTop = '';
          s.v.style.transform = co > 0 ? `translateY(${FM.mix(0, 0, co)}px)` : '';
        } else {
          s.el.style.opacity = statsIn * (1 - FM.clamp(co * 3));
        }
        const started = t >= M.valuesIn + FM.ORDER[i] * 0.09;
        s.v.textContent = started ? s.fmt(s.final * count) : '—';
        s.v.style.color = 'var(--text)';
      }
    });
  });
})(window.FM);
