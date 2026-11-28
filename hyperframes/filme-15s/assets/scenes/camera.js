// Câmera: uma sequência de movimentos, cada um parte de onde o anterior parou.
(function (FM) {
  const M = window.MARKS;
  FM.scenes = FM.scenes || [];

  FM.camAt = function (t) {
    const C = FM.L.cams;
    const moves = [
      { at: M.split - 0.08, dur: 1.15, to: C.wide, ease: FM.E.out },
      { at: 3.1, dur: 1.85, to: C.drift, ease: FM.E.soft },
      { at: M.namesOut - 0.05, dur: 1.0, to: C.cards, ease: FM.E.inOut },
      { at: M.collapse, dur: 1.1, to: C.table, ease: FM.E.inOut },
    ];
    let cur = { ...C.field };
    for (const m of moves) {
      const k = FM.p(t, m.at, m.dur, m.ease);
      if (k <= 0) break;
      const next = {};
      for (const key of Object.keys(cur)) next[key] = FM.mix(cur[key], m.to[key], k);
      cur = next;
    }
    return cur;
  };

  FM.scenes.push(function camera(t) {
    const R = FM.R, c = FM.camAt(t);
    R.world.style.transform = `translate(${c.x}px, ${c.y}px) scale(${c.s / FM.ZOOM})`;
    R.tilt.style.transform = c.rx || c.ry ? `perspective(2600px) rotateX(${c.rx}deg) rotateY(${c.ry}deg)` : 'none';
  });
})(window.FM);
