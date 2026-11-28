// Primitivas de movimento. O filme inteiro é uma função pura do tempo: render(t).
window.FM = window.FM || {};
(function (FM) {
  function bezier(x1, y1, x2, y2) {
    const f = (a, b, u) => 3 * a * u * (1 - u) * (1 - u) + 3 * b * u * u * (1 - u) + u * u * u;
    const df = (a, b, u) => 3 * a * (1 - u) * (1 - u) + 6 * (b - a) * u * (1 - u) + 3 * (1 - b) * u * u;
    return (x) => {
      if (x <= 0) return 0;
      if (x >= 1) return 1;
      let u = x;
      for (let i = 0; i < 8; i++) {
        const d = df(x1, x2, u);
        if (Math.abs(d) < 1e-5) break;
        u -= (f(x1, x2, u) - x) / d;
        u = Math.max(0, Math.min(1, u));
      }
      return f(y1, y2, u);
    };
  }

  FM.E = {
    out: bezier(0.16, 1, 0.3, 1),
    inOut: bezier(0.76, 0, 0.24, 1),
    soft: bezier(0.4, 0, 0.2, 1),
    settle: bezier(0.22, 1, 0.36, 1),
  };
  FM.clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
  FM.p = (t, t0, dur, ease = FM.E.out) => ease(FM.clamp((t - t0) / dur));
  FM.mix = (a, b, k) => a + (b - a) * k;
  FM.mixRect = (a, b, k) => ({ x: FM.mix(a.x, b.x, k), y: FM.mix(a.y, b.y, k), w: FM.mix(a.w, b.w, k), h: FM.mix(a.h, b.h, k) });
  FM.place = (el, r) => {
    el.style.left = r.x + 'px';
    el.style.top = r.y + 'px';
    el.style.width = r.w + 'px';
    el.style.height = r.h + 'px';
  };
  // Entra e sai por máscara: devolve o deslocamento vertical em % da própria altura.
  FM.maskY = (t, tIn, tOut, dIn = 0.6, dOut = 0.35) => {
    const a = FM.p(t, tIn, dIn, FM.E.out);
    const b = tOut == null ? 0 : FM.p(t, tOut, dOut, FM.E.inOut);
    return (1 - a) * 112 - b * 112;
  };
  FM.tint = (a, b, k) => `color-mix(in srgb, ${b} ${(FM.clamp(k) * 100).toFixed(2)}%, ${a})`;
  FM.comma = (x, d) => x.toFixed(d).replace('.', ',');
})(window.FM);
