// ModelMark, filme de 15s (1920x1080, 60 fps). Tudo é função pura de t: o mesmo t gera o mesmo quadro.
// Ideia: um prompt vira uma linha, a linha vira três, as três viram previews, barras e, por fim, o logo.
// Grade musical: 120 BPM (1 tempo = 0,5s). Os cortes caem nos tempos e batem com scripts/audio.mjs.
(() => {
  const W = 1920, H = 1080;
  const cv = document.getElementById('c');
  const g = cv.getContext('2d', { alpha: false });
  const C = { bg: '#0A0A0A', surface: '#0F0F0F', el: '#171717', field: '#1A1A1A', border: '#262626', strong: '#666666', dim: '#3D3D3D', text: '#EDEDED', sec: '#A3A3A3', muted: '#858585' };

  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, p) => a + (b - a) * p;
  const prog = (t, a, b) => clamp((t - a) / (b - a));
  const outExpo = (p) => (p >= 1 ? 1 : 1 - Math.pow(2, -10 * p));
  const inExpo = (p) => (p <= 0 ? 0 : Math.pow(2, 10 * p - 10));
  const inOut = (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
  const outBack = (p, s = 1.7) => 1 + (s + 1) * Math.pow(p - 1, 3) + s * Math.pow(p - 1, 2);
  const rng = (seed) => { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let r = Math.imul(a ^ (a >>> 15), 1 | a); r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r; return ((r ^ (r >>> 14)) >>> 0) / 4294967296; }; };

  function txt(s, x, y, size, o = {}) {
    const { w = 500, c = C.text, mono = false, ls = 0, align = 'left' } = o;
    g.font = `${w} ${size}px ${mono ? "'Geist Mono'" : "'Geist'"}`;
    g.letterSpacing = `${ls * size}px`;
    g.textAlign = align; g.textBaseline = 'alphabetic'; g.fillStyle = c;
    g.fillText(s, x, y);
    g.letterSpacing = '0px';
  }
  function measure(s, size, o = {}) {
    const { w = 500, mono = false, ls = 0 } = o;
    g.font = `${w} ${size}px ${mono ? "'Geist Mono'" : "'Geist'"}`;
    g.letterSpacing = `${ls * size}px`;
    const m = g.measureText(s).width; g.letterSpacing = '0px'; return m;
  }
  const rect = (x, y, w, h, c) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
  const rr = (x, y, w, h, r, c) => { g.fillStyle = c; g.beginPath(); g.roundRect(x, y, w, h, r); g.fill(); };
  const GLYPHS = 'abcdefghijklmnopqrstuvwxyz0123456789/<>{}=+';
  function scramble(s, p, t, seed = 1) {
    const n = Math.floor(p * s.length), f = Math.floor(t * 30);
    let out = s.slice(0, n);
    for (let i = n; i < s.length; i++) out += s[i] === ' ' ? ' ' : GLYPHS[(f * 7 + i * 13 + seed * 5) % GLYPHS.length];
    return out;
  }

  // Fundo: grade com ondas de luz disparadas pelo bumbo.
  const KICKS = []; for (let b = 2; b < 12.5; b += 0.5) KICKS.push(b);
  const ORIGIN = (b) => (b < 3.5 ? [620, 540] : b < 8.5 ? [960, 560] : b < 11 ? [1450, 880] : [1320, 540]);
  function background(t) {
    const cell = 60, fade = 1 - prog(t, 12.2, 12.8) * 0.75, live = KICKS.filter((b) => t >= b && t - b < 0.6);
    if (live.length) for (let cy = 0; cy < 18; cy++) for (let cx = 0; cx < 32; cx++) {
      let v = 0; const px = cx * cell + 30, py = cy * cell + 30;
      for (const b of live) {
        const [ox, oy] = ORIGIN(b), age = t - b, d = Math.hypot(px - ox, py - oy);
        v = Math.max(v, Math.max(0, 1 - Math.abs(d - age * 2700) / 190) * (1 - age / 0.6));
      }
      if (v > 0.02) rect(cx * cell, cy * cell, cell, cell, `rgba(255,255,255,${(v * 0.1 * fade).toFixed(3)})`);
    }
    g.fillStyle = '#151515';
    for (let i = 0; i <= 32; i++) g.fillRect(i * cell, 0, 1, H);
    for (let i = 0; i <= 18; i++) g.fillRect(0, i * cell, W, 1);
  }

  // Cena 1: o prompt é digitado e esmagado até virar uma linha.
  const PROMPT = 'Crie uma landing page para um café';
  function sceneType(t) {
    if (t >= 2.02) return;
    const n = Math.floor(prog(t, 0.2, 1.35) * PROMPT.length), s = PROMPT.slice(0, n);
    const size = 92, X = 128, Y = 572, sq = inExpo(prog(t, 1.68, 2));
    g.save();
    g.translate(0, 540); g.scale(1, Math.max(0.012, 1 - sq)); g.translate(0, -540);
    const lab = outExpo(prog(t, 0.05, 0.5));
    txt('Um prompt.', X, 440 + (1 - lab) * 24, 44, { c: lab > 0.05 ? C.muted : C.bg });
    txt(s, X, Y, size, { ls: -0.03 });
    const end = X + measure(s, size, { ls: -0.03 });
    if (t < 1.5 ? Math.floor(t * 6) % 2 === 0 || n < PROMPT.length : true) rect(end + 8, Y - 72, 8, 88, C.text);
    g.restore();
    if (sq > 0.75) rect(X, 538, measure(PROMPT, size, { ls: -0.03 }) + 16, 4, C.text);
  }

  // Cena 2: a linha dispara e se divide em três.
  const LANE_Y = [232, 540, 848], JX = 620;
  const lanePts = (y) => { const d = Math.abs(y - 540); return [[128, 540], [JX, 540], [JX + d, y], [W + 40, y]]; };
  function partial(pts, a, b, lw, c) {
    const segs = []; let total = 0;
    for (let i = 1; i < pts.length; i++) { const l = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); segs.push(l); total += l; }
    const A = a * total, B = b * total; let run = 0, open = false;
    g.strokeStyle = c; g.lineWidth = lw; g.lineJoin = 'miter'; g.beginPath();
    for (let i = 0; i < segs.length; i++) {
      const s0 = run, s1 = run + segs[i]; run = s1;
      if (s1 < A || s0 > B) continue;
      const u0 = clamp((A - s0) / segs[i]), u1 = clamp((B - s0) / segs[i]);
      const p0 = [lerp(pts[i][0], pts[i + 1][0], u0), lerp(pts[i][1], pts[i + 1][1], u0)], p1 = [lerp(pts[i][0], pts[i + 1][0], u1), lerp(pts[i][1], pts[i + 1][1], u1)];
      if (!open) { g.moveTo(p0[0], p0[1]); open = true; }
      g.lineTo(p1[0], p1[1]);
    }
    g.stroke();
  }
  const LANES = [['Claude Code', 'Opus 5.5'], ['Antigravity', 'Gemini 4 Hydrogen'], ['Codex', 'GPT-5 Codex']];
  function sceneSplit(t) {
    if (t < 2 || t > 3.8) return;
    const head = outExpo(prog(t, 2, 2.62)), tail = inOut(prog(t, 2.1, 2.62)) * 0.22, morph = prog(t, 3.3, 3.42);
    LANE_Y.forEach((y, i) => {
      const pts = lanePts(y);
      if (morph <= 0) partial(pts, tail, head, 4, C.text);
      if (t > 2.3 && morph <= 0) for (let k = 0; k < 9; k++) {
        const u = ((t - 2.3) * (0.62 + i * 0.09) + k / 9) % 1, px = lerp(JX + Math.abs(y - 540), W, u);
        if (px < lerp(0, W, head)) rect(px, y - 6, 28 + (k % 3) * 28, 12, C.text);
      }
      const lp = prog(t, 2.42 + i * 0.08, 2.86 + i * 0.08);
      if (lp > 0 && t < 3.34) {
        const lx = 1010;
        txt(scramble(LANES[i][0], lp, t, i), lx, y - 64, 52, { w: 600, ls: -0.015 });
        txt(scramble(LANES[i][1], lp, t, i + 3), lx, y - 24, 32, { c: C.sec, w: 400 });
      }
    });
    const hp = outExpo(prog(t, 2.36, 2.8));
    if (t < 3.34) { g.save(); g.beginPath(); g.rect(128, 150, 700, 110); g.clip(); txt('Vários modelos.', 128, 236 + (1 - hp) * 100, 72, { ls: -0.03 }); g.restore(); }
  }

  // Cena 3: três páginas diferentes nascem do mesmo prompt.
  const CODE = ['<section class="hero">', '  <h1>Café da manhã</h1>', '  <p>Torra da semana</p>', '  <a href="#menu">Ver menu</a>', '</section>', '.hero { display: grid; }', '.hero h1 { font-size: 64px; }', 'const menu = await load();', 'menu.forEach(renderItem);', '<nav aria-label="Menu">', '  <ul class="items">', '@media (max-width: 720px) {', '  .grid { columns: 1; }', '}', 'export function Footer() {', '  return <footer />;', '<img src="cup.svg" alt="">', 'grid-template-columns: 1fr 1fr;', 'padding: 24px 32px;', 'await page.goto("/");'];
  function cup(cx, cy, r, fg, bg) {
    g.fillStyle = fg; g.beginPath(); g.arc(cx, cy, r, 0, 7); g.fill();
    g.fillStyle = bg; g.beginPath(); g.arc(cx, cy, r * 0.8, 0, 7); g.fill();
    g.strokeStyle = fg; g.lineWidth = Math.max(2, r * 0.06);
    g.beginPath(); g.arc(cx, cy, r * 0.5, 0.3, 4.1); g.stroke();
    g.beginPath(); g.arc(cx, cy, r * 0.24, 3.4, 7); g.stroke();
    g.lineWidth = r * 0.16; g.beginPath(); g.moveTo(cx + r * 0.72, cy - r * 0.72); g.lineTo(cx + r * 1.08, cy - r * 1.08); g.stroke();
  }
  function bars3(x, y, widths, c, h = 8, gap = 16) { widths.forEach((w, i) => rect(x, y + i * gap, w, h, c)); }
  function page(i, w, h) {
    if (i === 0) {
      rect(0, 0, w, h, '#101010');
      txt('Aurora', 24, 40, 22, { w: 600 }); bars3(w - 150, 30, [], C.dim);
      [0, 1, 2].forEach((k) => rect(w - 156 + k * 48, 30, 36, 6, C.strong));
      txt('Café de', 24, 136, 68, { w: 600, ls: -0.035 }); txt('origem', 24, 204, 68, { w: 600, ls: -0.035 });
      bars3(24, 236, [260, 196], C.strong);
      rr(24, 284, 136, 44, 4, C.text); txt('Ver menu', 92, 313, 18, { c: C.bg, align: 'center' });
      cup(w - 118, 214, 84, C.text, '#101010');
      [0, 1, 2].forEach((k) => {
        const cw = (w - 64) / 3, cx = 24 + k * (cw + 8);
        rect(cx, 368, cw, h - 392, C.field);
        cup(cx + cw / 2, 368 + (h - 392) * 0.38, 32, C.sec, C.field);
        txt(['Espresso', 'Coado', 'Latte'][k], cx + 12, h - 56, 18, { w: 500 });
        txt(['R$ 9', 'R$ 12', 'R$ 14'][k], cx + 12, h - 34, 16, { mono: true, c: C.sec, w: 400 });
      });
    } else if (i === 1) {
      rect(0, 0, w, h, '#EDEDED');
      const ink = '#111111';
      rect(0, 0, w, 260, '#111111');
      for (let k = 0; k < 5; k++) cup(62 + k * 98, 130 + (k % 2 ? 34 : -34), 40, '#EDEDED', '#111111');
      txt('Grão & Brasa', 24, 330, 52, { w: 600, c: ink, ls: -0.03 });
      bars3(24, 356, [w - 96, w - 170, w - 240], '#8C8C8C');
      rr(24, 420, w - 48, 48, 4, ink); txt('Reservar mesa', w / 2, 451, 19, { c: '#EDEDED', align: 'center' });
      [0, 1].forEach((k) => {
        const cw = (w - 56) / 2, cx = 24 + k * (cw + 8);
        rect(cx, 484, cw, h - 508, '#DADADA');
        txt(['Torra média', 'Torra escura'][k], cx + 12, 516, 18, { c: ink });
        bars3(cx + 12, 532, [cw - 60, cw - 90], '#8C8C8C', 6, 14);
      });
    } else {
      rect(0, 0, w, h, '#050505');
      txt('Torra', 24, 104, 104, { w: 600, ls: -0.04 }); txt('lenta', 24, 196, 104, { w: 400, ls: -0.04, c: C.sec });
      rect(24, 224, w - 48, 2, C.strong);
      const cols = 3, rows = 2, gw = (w - 48 - 16) / cols, gh = (h - 332) / rows;
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const cx = 24 + c * (gw + 8), cy = 244 + r * (gh + 8), hot = (r + c) % 3 === 0;
        rect(cx, cy, gw, gh, hot ? C.text : C.el);
        cup(cx + gw / 2, cy + gh / 2, Math.min(gw, gh) * 0.3, hot ? '#050505' : C.muted, hot ? C.text : C.el);
      }
      txt('Assinar a torra', 24, h - 36, 26, { w: 500 });
      txt('R$ 39', w - 24, h - 36, 26, { mono: true, align: 'right' });
    }
  }

  const PX = [96, 684, 1272], PY = 168, PW = 552, PH = 784;
  const SCAN = [[4.2, 5.9], [4.35, 6.4], [4.5, 6.85]];
  const P1 = [2, 0, 1], P2 = [1, 2, 0];
  const FINAL = ['B', 'C', 'A'];
  const TOK = [0.84, 1.31, 1.08];
  const barRect = (k, h) => [1080 + k * 272, 880 - h, 200, h];
  const panelPos = (i, t) => {
    const a = inOut(prog(t, 7.5, 7.82)), b = inOut(prog(t, 8, 8.32));
    let x = lerp(PX[i], PX[P1[i]], a); x = lerp(x, PX[P2[i]], b);
    const arc = Math.sin(a * Math.PI) * (i === 0 ? -64 : 48) + Math.sin(b * Math.PI) * (i === 1 ? -64 : 48);
    return [x, PY + arc];
  };

  function panelContent(i, px, py, t) {
    const name = t < 7.08 ? `Instância ${i + 1}` : scramble(`Modelo ${FINAL[i]}`, prog(t, 7.14, 7.46), t, i);
    const [s0, s1] = SCAN[i], done = t >= s1, sp = prog(t, s0, s1);
    txt(name, px + 20, py + 44, 28, { w: 600 });
    if (t < 7.08) txt(done ? 'Concluído' : 'Gerando', px + PW - 20, py + 44, 24, { c: done ? C.sec : C.text, w: done ? 400 : 500, align: 'right' });
    const ax = px + 20, ay = py + 68, aw = PW - 40, ah = PH - 148;
    g.save(); g.beginPath(); g.rect(ax, ay, aw, ah); g.clip();
    rect(ax, ay, aw, ah, C.el);
    const scroll = (t - 3.5) * (54 + i * 12), lh = 32;
    g.save(); g.globalAlpha = 1;
    if (sp < 1) for (let l = Math.floor(scroll / lh); l < scroll / lh + ah / lh + 1; l++) {
      const y = ay + l * lh - scroll + 24, row = CODE[(l + i * 5 + 200) % CODE.length];
      const cut = Math.floor(clamp((t - 3.55 - l * 0.045) * 60) * row.length);
      txt(row.slice(0, cut), ax + 16, y, 19, { mono: true, w: 400, c: (l + i) % 4 === 0 ? C.text : C.muted });
    }
    g.restore();
    const reveal = inOut(sp) * ah;
    if (reveal > 0) {
      g.save(); g.beginPath(); g.rect(ax - 2, ay - 2, aw + 4, reveal + 2); g.clip();
      rect(ax - 2, ay - 2, aw + 4, ah + 4, i === 1 ? '#111111' : i === 0 ? '#101010' : '#050505');
      g.translate(ax, ay); page(i, aw, ah); g.restore();
      if (sp < 1) rect(ax, ay + reveal - 2, aw, 4, C.text);
    }
    g.restore();
    const blind = t >= 7.08;
    const tk = TOK[i] * clamp((t - 3.6) / (s1 - 3.6));
    if (!blind) {
      txt(`${tk.toFixed(2).replace('.', ',')}M`, px + 20, py + PH - 36, 30, { mono: true });
      txt('tokens', px + 20 + measure('0,00M', 30, { mono: true }) + 12, py + PH - 36, 22, { c: C.muted, w: 400 });
    } else {
      txt('Identidade oculta', px + 20, py + PH - 36, 26, { c: C.sec, w: 400 });
    }
    rect(px + 20, py + PH - 16, PW - 40, 4, C.border);
    rect(px + 20, py + PH - 16, (PW - 40) * clamp((t - 3.6) / (s1 - 3.6)), 4, C.text);
  }

  function scenePanels(t) {
    if (t < 3.3 || t >= 8.82) return;
    if (t >= 3.72 && t < 8.5) {
      const hb = t < 7 ? 'Preview ao vivo' : 'Avaliação às cegas', right = t < 7 ? '3 instâncias' : 'Ordem sorteada';
      const hp = outExpo(prog(t, t < 7 ? 3.7 : 7, (t < 7 ? 3.7 : 7) + 0.4));
      g.save(); g.beginPath(); g.rect(96, 72, 1728, 72); g.clip();
      txt(hb, 96, 128 + (1 - hp) * 64, 48, { ls: -0.02 });
      txt(right, 1824, 124 + (1 - hp) * 64, 32, { c: C.sec, w: 400, align: 'right' });
      g.restore();
    }
    [0, 1, 2].forEach((i) => {
      const inP = outExpo(prog(t, 3.3 + i * 0.05, 3.76 + i * 0.05));
      const [fx, fy] = panelPos(i, t);
      const outP = outExpo(prog(t, 8.5 + i * 0.015, 8.8));
      const k = P2[i];
      const [bx, by, bw, bh] = barRect(k, METRICS[0].h[k]);
      let rx = lerp(928 + (i === 1 ? -308 : 0), fx, inP), ry = lerp(LANE_Y[i] - 2, fy, inP), rw = lerp(1000, PW, inP), rh = lerp(4, PH, inP);
      if (outP > 0) { rx = lerp(fx, bx, outP); ry = lerp(fy, by, outP); rw = lerp(PW, bw, outP); rh = lerp(PH, bh, outP); }
      if (inP < 0.985) { const v = Math.round(lerp(237, 15, inP)); rect(rx, ry, rw, rh, `rgb(${v},${v},${v})`); return; }
      if (outP > 0) { rect(rx, ry, rw, rh, k === METRICS[0].best ? C.text : C.dim); return; }
      g.fillStyle = C.surface; g.fillRect(rx, ry, rw, rh);
      g.strokeStyle = C.border; g.lineWidth = 1; g.strokeRect(rx + 0.5, ry + 0.5, rw - 1, rh - 1);
      panelContent(i, rx, ry, t);
    });
  }

  // Cena 4: números. As barras usam base zero e os valores são ilustrativos.
  const MAXH = 560;
  const METRICS = [
    { l: 'Tokens', v: ['1,08M', '0,84M', '1,31M'], n: [1.08, 0.84, 1.31], best: 1, c: 'Modelo B, menor uso' },
    { l: 'Custo', v: ['$0,68', '$0,52', '$0,91'], n: [0.68, 0.52, 0.91], best: 1, c: 'Modelo B, menor custo' },
    { l: 'Tempo', v: ['4m12s', '3m38s', '5m04s'], n: [252, 218, 304], best: 1, c: 'Modelo B, mais rápido' },
    { l: 'Testes', v: ['12/12', '11/12', '10/12'], n: [12, 11, 10], best: 0, c: 'Modelo A, passou em todos' },
  ];
  METRICS.forEach((m) => { const max = Math.max(...m.n); m.h = m.n.map((v) => (v / max) * MAXH); });

  const LOGO = [
    [[4, 5], [7, 8], [10, 11], [10, 27], [4, 27]],
    [[13, 14], [16, 17], [19, 14], [19, 27], [13, 27]],
    [[22, 11], [25, 8], [28, 5], [28, 27], [22, 27]],
  ];
  const logoAt = (ox, oy, s) => LOGO.map((p) => p.map(([x, y]) => [ox + x * s, oy + y * s]));
  const BIG = [1320 - 16 * 22, 540 - 16 * 22, 22], LOCK = [128 - 4 * 7, 348 - 5 * 7, 7];

  function barHeights(t) {
    const idx = clamp(Math.floor((t - 8.5) / 0.5), 0, 3), m = METRICS[idx], prev = METRICS[Math.max(0, idx - 1)];
    const p = idx === 0 ? 1 : outBack(prog(t, 8.5 + idx * 0.5, 8.5 + idx * 0.5 + 0.24), 2.2);
    return { idx, m, h: m.h.map((v, k) => lerp(prev.h[k], v, p)) };
  }

  function sceneMetrics(t) {
    if (t < 8.5 || t >= 10.74) return;
    const { idx, m, h } = barHeights(t), local = t - (8.5 + idx * 0.5);
    const exit = inExpo(prog(t, 10.5, 10.74));
    g.save(); g.translate(-exit * 1100, 0);
    const lp = outExpo(prog(local, 0, 0.14));
    g.save(); g.beginPath(); g.rect(96, 200, 900, 110); g.clip();
    txt(m.l, 96, 288 + (1 - lp) * 96, 80, { w: 500, ls: -0.025 }); g.restore();
    const vs = 1.34 - 0.34 * outExpo(prog(local, 0, 0.16));
    g.save(); g.translate(96, 620); g.scale(vs, vs);
    txt(m.v[m.best], 0, 0, 240, { mono: true, ls: -0.08 }); g.restore();
    txt(m.c, 96, 716, 44, { c: C.sec, w: 400 });
    txt('Valores ilustrativos', 96, 952, 26, { c: C.muted, w: 400 });
    g.restore();
    if (t < 10.5) ['A', 'B', 'C'].forEach((L, k) => {
      const [bx, by] = barRect(k, h[k]), vp = prog(t, 8.68, 8.82);
      if (vp <= 0) return;
      txt(m.v[k], bx + 100, by - 20, 40, { mono: true, align: 'center', c: k === m.best ? C.text : C.sec });
      txt(L, bx + 100, 932, 36, { w: 500, align: 'center', c: k === m.best ? C.text : C.sec });
    });
  }

  function poly(pts, c) { g.fillStyle = c; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fill(); }

  function sceneMark(t) {
    if (t < 8.8) return;
    const { m, h } = barHeights(Math.min(t, 10.49));
    const big = logoAt(...BIG), lock = logoAt(...LOCK);
    [0, 1, 2].forEach((k) => {
      const [bx, by, bw] = barRect(k, h[k]);
      const barPts = [[bx, by], [bx + bw / 2, by], [bx + bw, by], [bx + bw, 880], [bx, 880]];
      const raw = prog(t, 10.54 + k * 0.03, 11);
      const anticip = raw < 0.4 ? -Math.sin((raw / 0.4) * Math.PI) * 0.06 : inExpo((raw - 0.4) / 0.6);
      const settle = prog(t, 11, 11.2), ov = t >= 11 ? Math.sin(settle * Math.PI * 2) * (1 - settle) * 0.05 : 0;
      const s = prog(t, 12 + k * 0.02, 12.46), sE = outExpo(s);
      const pts = barPts.map((p, n) => {
        let x = lerp(p[0], big[k][n][0], anticip + ov), y = lerp(p[1], big[k][n][1], anticip + ov);
        if (t >= 12) { x = lerp(big[k][n][0], lock[k][n][0], sE); y = lerp(big[k][n][1], lock[k][n][1], sE); }
        return [x, y];
      });
      const col = t < 10.54 ? (k === m.best ? C.text : C.dim) : C.text;
      poly(pts, col);
    });
  }

  // Impacto do logo: contornos e estilhaços quadrados.
  function sceneImpact(t) {
    if (t < 11 || t > 12) return;
    const age = t - 11, cx = 1320, cy = 556;
    g.lineWidth = 2;
    for (let i = 0; i < 5; i++) {
      const p = outExpo(clamp((age - i * 0.05) / 0.72)); if (p <= 0 || p >= 1) continue;
      const r = 300 + p * (640 + i * 200), v = Math.round(lerp(190, 16, p));
      g.strokeStyle = `rgb(${v},${v},${v})`; g.strokeRect(cx - r, cy - r, r * 2, r * 2);
    }
    const R = rng(77);
    for (let i = 0; i < 90; i++) {
      const a = R() * Math.PI * 2, sp = 320 + R() * 1500, sz = 4 + Math.floor(R() * 4) * 4, life = 0.4 + R() * 0.5;
      const p = clamp(age / life); if (p >= 1) continue;
      const d = outExpo(p) * sp * 0.72;
      const v = Math.round(lerp(237, 40, p));
      rect(cx + Math.cos(a) * (240 + d) - sz / 2, cy + Math.sin(a) * (240 + d) - sz / 2, sz, sz, `rgb(${v},${v},${v})`);
    }
    const tp = outExpo(prog(t, 11.04, 11.34)), tx = inExpo(prog(t, 11.82, 12));
    g.save(); g.beginPath(); g.rect(96, 400, 940, 280); g.clip();
    txt('Você', 128 - tx * 900, 524 + (1 - tp) * 140, 136, { w: 600, ls: -0.04 });
    txt('decide.', 128 - tx * 900, 660 + (1 - outExpo(prog(t, 11.1, 11.4))) * 160, 136, { w: 600, ls: -0.04, c: C.sec });
    g.restore();
  }

  // Assinatura final, alinhada à esquerda como pede o DNA.
  function sceneEnd(t) {
    if (t < 12.18) return;
    const NAME = 'ModelMark', x = 336, y = 500, size = 176;
    g.save(); g.beginPath(); g.rect(320, 320, 1400, 240); g.clip();
    let cx = x;
    for (let i = 0; i < NAME.length; i++) {
      const p = outExpo(prog(t, 12.2 + i * 0.024, 12.62 + i * 0.024));
      txt(NAME[i], cx, y + (1 - p) * 210, size, { w: 600 });
      cx += measure(NAME.slice(0, i + 1), size, { w: 600, ls: -0.045 }) - measure(NAME.slice(0, i), size, { w: 600, ls: -0.045 }) ;
    }
    g.restore();
    const tag = 'Mesmo prompt, vários modelos, lado a lado.';
    const tp = outExpo(prog(t, 12.62, 13.05));
    g.save(); g.beginPath(); g.rect(120, 560, 1500, 116); g.clip();
    txt(tag, 128, 632 + (1 - tp) * 84, 60, { c: C.sec, w: 400, ls: -0.015 }); g.restore();
    const bp = outExpo(prog(t, 13, 13.36));
    if (bp > 0) {
      rr(128, 696, lerp(0, 512, bp), 88, 8, C.field);
      const cmd = 'node server.js', n = Math.floor(prog(t, 13.14, 13.62) * cmd.length);
      g.save(); g.beginPath(); g.rect(128, 696, lerp(0, 512, bp), 88); g.clip();
      txt(cmd.slice(0, n), 160, 754, 40, { mono: true, w: 400 });
      if (Math.floor(t * 4) % 2 === 0 || n < cmd.length) rect(160 + measure(cmd.slice(0, n), 40, { mono: true, w: 400 }) + 4, 720, 4, 40, C.text);
      g.restore();
      const lp = outExpo(prog(t, 13.5, 13.9));
      txt('Roda local, sem dependências.', 680 - (1 - lp) * 24, 752, 36, { c: lp > 0.04 ? C.muted : C.bg, w: 400 });
    }
  }

  const HITS = [[2, 16], [3.5, 12], [7, 12], [8.5, 18], [9, 14], [9.5, 14], [10, 14], [11, 34], [12, 8]];
  function camera(t) {
    let sx = 0, sy = 0, z = 1;
    for (const [b, a] of HITS) {
      const age = t - b; if (age < 0 || age > 0.34) continue;
      const k = a * Math.exp(-age * 15);
      sx += Math.sin(age * 91 + b * 7) * k; sy += Math.cos(age * 77 + b * 3) * k; z += (a / 1500) * Math.exp(-age * 12);
    }
    if (t < 1.68) z += prog(t, 0, 1.68) * 0.035;
    if (t >= 3.8 && t < 7) z += prog(t, 3.8, 7) * 0.018;
    if (t >= 12.5) z += prog(t, 12.5, 15) * 0.012;
    const ox = t >= 12.5 ? 128 : W / 2, oy = H / 2;
    g.translate(ox + sx, oy + sy); g.scale(z, z); g.translate(-ox, -oy);
  }

  function isInverted(t) {
    if (t >= 9 && t < 9.5) return true;
    if (t >= 10 && t < 10.5) return true;
    return [2, 3.5, 7, 11].some((b) => t >= b && t < b + 2 / 60);
  }

  function renderAt(t) {
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
    rect(0, 0, W, H, C.bg);
    g.save();
    camera(t);
    background(t);
    sceneType(t); sceneSplit(t); scenePanels(t); sceneMetrics(t); sceneImpact(t); sceneMark(t); sceneEnd(t);
    g.restore();
    if (isInverted(t)) { g.globalCompositeOperation = 'difference'; rect(0, 0, W, H, '#FFFFFF'); g.globalCompositeOperation = 'source-over'; }
    const out = prog(t, 14.8, 15);
    if (out > 0) { g.globalAlpha = out; rect(0, 0, W, H, C.bg); g.globalAlpha = 1; }
  }

  const need = ['400 40px Geist', '500 40px Geist', '600 40px Geist', "400 40px 'Geist Mono'", "500 40px 'Geist Mono'"];
  window.filmReady = Promise.all(need.map((f) => document.fonts.load(f, 'Café 0,12'))).then(() => { renderAt(0); return true; });
  window.renderAt = renderAt;
})();
