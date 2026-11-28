// 12 a 15 s: as três linhas são preenchidas, giram como uma peça usinada e encaixam nas barras do logo.
// A forma final usa as coordenadas exatas de public/logo.svg.
(function (FM) {
  const M = window.MARKS, E = FM.E;

  // Barras no espaço do logo: base em y = 27; [topo à esquerda, centro, topo à direita]
  const LOGO_BARS = [
    { x0: 4, top: [5, 8, 11] },
    { x0: 13, top: [14, 17, 14] },
    { x0: 22, top: [11, 8, 5] },
  ];

  FM.scenes.push(function signature(t) {
    const L = FM.L, R = FM.R;
    const on = t >= M.ink;
    R.ink.style.display = on ? 'block' : 'none';
    R.word.style.display = t >= M.word ? 'block' : 'none';
    R.tag.style.display = t >= M.tag ? 'block' : 'none';
    if (!on) return;

    const cam = L.cams.table, u = L.logo.u;
    const rows = L.rows;
    const len0 = rows.w * cam.s;
    const pitch0 = rows.h * cam.s;
    const th0 = L.inkTh * cam.s;
    const cx0 = cam.x + (rows.x + rows.w / 2) * cam.s;
    const cy0 = cam.y + (rows.y + rows.h * 1.5) * cam.s;

    const q = FM.p(t, M.fold, M.foldEnd - M.fold, E.inOut);
    const notch = FM.p(t, M.fold + 0.56, 0.44, E.out);
    const a = (-90 * q * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a);
    const cx = FM.mix(cx0, L.logo.cx, q), cy = FM.mix(cy0, L.logo.cy, q);
    const th = FM.mix(th0, 6 * u, q), pitch = FM.mix(pitch0, 9 * u, q);

    R.bars.forEach((path, i) => {
      const ink = FM.p(t, M.ink + i * 0.04, 0.44, E.inOut);
      const B = LOGO_BARS[i];
      // Comprimento local: a base do logo (y = 27) fica em xL; o topo, à direita
      const base = -11 * u;                           // metade da altura do logo (22 u)
      const tip = (v) => base + (27 - v) * u;
      const xL = FM.mix(-len0 / 2, base, q);
      const full = FM.mix(len0 / 2, tip(Math.min(B.top[0], B.top[2])), q);
      const xR = FM.mix(xL, full, ink);
      const y = (i - 1) * pitch;
      const end = (v) => FM.mix(xR, tip(v), notch);
      const pts = [
        [xL, y - th / 2],
        [end(B.top[0]), y - th / 2],
        [end(B.top[1]), y],
        [end(B.top[2]), y + th / 2],
        [xL, y + th / 2],
      ];
      const d = pts.map(([px, py], k) => {
        const sx = cx + px * ca - py * sa, sy = cy + px * sa + py * ca;
        return (k ? 'L' : 'M') + sx.toFixed(2) + ' ' + sy.toFixed(2);
      }).join('') + 'Z';
      path.setAttribute('d', d);
    });

    // O nome sai de trás do logo; a frase entra por máscara
    if (t >= M.word) R.word.firstChild.style.transform = `translateX(${(1 - FM.p(t, M.word, 0.85, E.out)) * -104}%)`;
    if (t >= M.tag) R.tag.firstChild.style.transform = `translateY(${(1 - FM.p(t, M.tag, 0.7, E.out)) * 112}%)`;
  });
})(window.FM);
