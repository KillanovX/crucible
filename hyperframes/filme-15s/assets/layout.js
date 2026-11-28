// Geometria do filme por formato. As telas usam as medidas reais do app; a câmera escala.
(function (FM) {
  const fmt = (window.FILM && window.FILM.format) || '16x9';

  const wide = () => {
    const card = { w: 360, h: 405, thumb: { x: 0, y: 64, w: 360, h: 225 } };
    const col = [16, 102, 188, 274];
    const statPos = {
      tempo: { x: col[0], y: 305 }, entrada: { x: col[1], y: 305 }, saida: { x: col[2], y: 305 }, custo: { x: col[3], y: 305 },
      checklist: { x: col[0], y: 353 }, turnos: { x: col[1], y: 353 }, arquivos: { x: col[2], y: 353 }, ferramentas: { x: col[3], y: 353 },
    };
    return {
      W: 1920, H: 1080, sidebar: true,
      app: { w: 1440, h: 576 },
      field: { x: 280, y: 112, w: 640, h: 72 },
      card, statPos,
      pos: [0, 1, 2].map((i) => ({ x: 280 + i * 384, y: 112, w: card.w, h: card.h })),
      rows: { x: 280, y: 168, w: 1128, h: 52 },
      tableTop: 112,
      cols: { checklist: 520, tempo: 680, entrada: 840, saida: 980, custo: 1112 },
      swatch: { x: 12, y: 6, w: 64, h: 40 },
      nameX: 92,
      cams: {
        field: { s: 2.6, x: -600, y: 155.2, rx: 0, ry: 0 },
        wide: { s: 1.2, x: 96, y: 72, rx: 5, ry: -4 },
        drift: { s: 1.23, x: 74, y: 60, rx: 3.5, ry: -2.5 },
        cards: { s: 1.52, x: -321.6, y: -50, rx: 0, ry: 0 },
        table: { s: 1.5, x: -306, y: 130, rx: 0, ry: 0 },
      },
      caption: { x: 104, y: 856, size: 72, lh: 88 },
      logo: { u: 9, cx: 268, cy: 470 },
      word: { x: 416, y: 391, size: 196, lh: 216, w: 1300 },
      tag: { x: 160, y: 628, size: 48, lh: 64 },
      inkTh: 44,
    };
  };

  const tall = () => {
    const card = { w: 640, h: 212, thumb: { x: 0, y: 16 + 0, w: 288, h: 180 } };
    card.thumb = { x: 16, y: 16, w: 288, h: 180 };
    const a = 328, b = 488;
    const statPos = {
      tempo: { x: a, y: 76 }, entrada: { x: b, y: 76 }, saida: { x: a, y: 124 }, custo: { x: b, y: 124 },
      checklist: { x: a, y: 172 - 4 }, turnos: { x: b, y: 168 }, arquivos: { x: -200, y: 168 }, ferramentas: { x: -200, y: 168 },
    };
    return {
      W: 1080, H: 1920, sidebar: false, tall: true,
      app: { w: 720, h: 1280 },
      field: { x: 40, y: 340, w: 640, h: 72 },
      card, statPos,
      pos: [0, 1, 2].map((i) => ({ x: 40, y: 200 + i * 236, w: card.w, h: card.h })),
      rows: { x: 40, y: 400, w: 640, h: 52 },
      tableTop: 344,
      cols: { checklist: 340, tempo: 440, custo: 624 },
      swatch: { x: 12, y: 6, w: 64, h: 40 },
      nameX: 92,
      titleX: 328,
      cams: {
        field: { s: 1.5, x: 0, y: 296, rx: 0, ry: 0 },
        wide: { s: 1.5, x: 0, y: 90, rx: 3, ry: -2 },
        drift: { s: 1.5, x: 0, y: 74, rx: 2, ry: -1.5 },
        cards: { s: 1.5, x: 0, y: 40, rx: 0, ry: 0 },
        table: { s: 1.5, x: 0, y: 150, rx: 0, ry: 0 },
      },
      caption: { x: 60, y: 1500, size: 80, lh: 96 },
      logo: { u: 9, cx: 168, cy: 780 },
      word: { x: 60, y: 900, size: 172, lh: 192, w: 960 },
      tag: { x: 60, y: 1116, size: 48, lh: 64, wrap: 860 },
      inkTh: 40,
    };
  };

  FM.L = fmt === '9x16' ? tall() : wide();
})(window.FM);
