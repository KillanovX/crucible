// A janela do app, a tabela Comparativo e os títulos.
(function (FM) {
  const M = window.MARKS, E = FM.E;

  FM.scenes.push(function chrome(t) {
    const R = FM.R;

    // A janela surge em volta dos cards e some quando a câmera entra neles
    const inn = FM.p(t, M.split + 0.18, 0.75, E.soft);
    const out = FM.p(t, M.namesOut - 0.05, 0.55, E.soft);
    R.panel.style.opacity = inn * (1 - out);
    R.panel.style.display = inn * (1 - out) <= 0 ? 'none' : 'block';

    // Tabela: régua abre, cabeçalho assenta, tudo sai antes da tinta
    const gone = FM.p(t, M.ink + 0.02, 0.3, E.soft);
    const show = t >= M.collapse + 0.3 && gone < 1;
    R.table.style.display = show ? 'block' : 'none';
    if (show) {
      R.tableTitle.style.opacity = FM.p(t, M.collapse + 0.6, 0.5, E.soft) * (1 - gone);
      R.ths.forEach((th, i) => { th.style.opacity = FM.p(t, M.collapse + 0.72 + i * 0.035, 0.45, E.soft) * (1 - gone); });
      R.rules.forEach((r, i) => {
        r.style.transform = `scaleX(${FM.p(t, M.collapse + 0.55 + i * 0.07, 0.8, E.out)})`;
        r.style.opacity = 1 - gone;
      });
    }

    // Títulos: entram e saem por máscara, como um objeto só
    for (const cap of R.caps) {
      const on = t >= cap.c.in && t < cap.c.out + 0.4;
      cap.el.style.display = on ? 'block' : 'none';
      if (on) cap.inner.style.transform = `translateY(${FM.maskY(t, cap.c.in, cap.c.out, 0.7, 0.38)}%)`;
    }
  });
})(window.FM);
