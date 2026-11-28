// 0 a 2 s: o cursor vira a linha, a linha vira o campo, o prompt é digitado e o botão é apertado.
(function (FM) {
  const M = window.MARKS;
  // Ritmo humano e determinístico: pausas curtas depois de espaço.
  const stamps = (() => {
    const out = []; let acc = 0;
    for (const ch of FM.PROMPT) { out.push(acc); acc += ch === ' ' ? 1.7 : 1 + (ch.charCodeAt(0) % 3) * 0.14; }
    return out.map((v) => v / acc);
  })();

  FM.scenes.push(function opening(t) {
    const R = FM.R, F = FM.L.field;
    const alive = t < M.split;
    R.field.style.display = alive ? 'block' : 'none';
    R.fieldLine.style.display = alive ? 'block' : 'none';

    // Cursor: aparece, pisca uma vez e passa a seguir o texto
    const typed = FM.clamp((t - M.typeStart) / (M.typeEnd - M.typeStart));
    let n = 0;
    while (n < stamps.length && stamps[n] <= typed) n++;
    if (t < M.typeStart) n = 0;
    R.fieldText.textContent = FM.PROMPT.slice(0, n);
    const textW = R.promptW[n];
    const blinkOff = t >= 0.14 && t < 0.26;
    const caretOn = alive && t >= M.caret && !blinkOff && t < M.click - 0.15;
    R.caret.style.display = caretOn ? 'block' : 'none';
    R.caret.style.left = F.x + 16 + textW + 1 + 'px';
    R.caret.style.top = F.y + 22 + 'px';

    // A linha nasce no cursor e abre o campo de baixo para cima
    const line = FM.p(t, M.fieldDraw - 0.12, 0.5, FM.E.inOut);
    const rise = FM.p(t, M.fieldDraw + 0.14, 0.42, FM.E.out);
    const h = Math.max(0, F.h * rise);
    FM.place(R.fieldLine, { x: F.x, y: F.y + 49, w: F.w * line, h: 1 });
    R.fieldLine.style.top = FM.mix(F.y + 49, F.y + F.h, rise) + 'px';
    R.fieldLine.style.opacity = 1 - FM.p(t, M.fieldDraw + 0.3, 0.2);
    FM.place(R.field, { x: F.x, y: FM.mix(F.y + 49, F.y, rise), w: F.w, h: FM.mix(0, F.h, rise) });
    R.field.style.visibility = h > 0.5 ? 'visible' : 'hidden';

    // Botão
    const b = FM.p(t, M.button, 0.34);
    R.runBtn.style.opacity = b;
    R.runBtn.style.transform = `translateX(${(1 - b) * 8}px)`;
    R.runBtn.style.background = t >= M.click - 0.1 ? 'var(--primary-active)' : 'var(--primary)';
  });
})(window.FM);
