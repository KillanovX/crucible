// Verificação automática: decodifica o PNG e compara com a renderização de referência, pixel a pixel.
const { createKit, assert, eq, decodePng, colorNear, rgbStr } = require('../_lib/kit');

const W = 960, H = 640, MAX = 200;
function reference(px, py) {
  const cx = -2.25 + ((px + 0.5) * 3) / W, cy = 1.0 - ((py + 0.5) * 2) / H;
  let x = 0, y = 0;
  for (let n = 1; n <= MAX; n++) {
    const xt = x * x - y * y + cx; y = 2 * x * y + cy; x = xt;
    if (x * x + y * y > 4) {
      const t = n / MAX, c = (v) => Math.max(0, Math.min(255, Math.round(255 * v)));
      return [c(9 * (1 - t) * t ** 3), c(15 * (1 - t) ** 2 * t ** 2), c(8.5 * (1 - t) ** 3 * t)];
    }
  }
  return [0, 0, 0];
}

(async () => {
  const kit = createKit();
  const NAMES = ['mandelbrot.png é um PNG válido de 960×640', 'Pontos dentro do conjunto são pretos', 'Paleta correta em pontos de controle fora do conjunto',
    'Pelo menos 99% dos pixels iguais à referência (±2)', 'Pelo menos 99,9% dos pixels iguais à referência (±2)', 'Programa gerador mantido no diretório'];
  let img;
  await kit.check(NAMES[0], () => {
    assert(kit.exists('mandelbrot.png'), 'mandelbrot.png não encontrado');
    img = decodePng(kit.read('mandelbrot.png'));
    eq(`${img.width}×${img.height}`, `${W}×${H}`, 'tamanho');
  });
  if (!img) { kit.failAll(NAMES.slice(1, 5), 'sem imagem para comparar'); }
  else {
    await kit.check(NAMES[1], () => {
      // Pontos bem dentro do cardioide e do disco principal.
      for (const [x, y] of [[-0.2, 0], [-1, 0], [0.1, 0.3], [-0.5, -0.4]]) {
        const px = Math.floor(((x + 2.25) * W) / 3), py = Math.floor(((1 - y) * H) / 2);
        const got = img.at(px, py);
        assert(colorNear(got, [0, 0, 0], 2), `c = ${x}${y < 0 ? '' : '+'}${y}i: ${rgbStr(got)} em vez de #000000`);
      }
    });
    await kit.check(NAMES[2], () => {
      const pts = [[30, 30], [900, 600], [480, 40], [700, 320], [350, 150], [620, 500]];
      for (const [px, py] of pts) { const got = img.at(px, py), want = reference(px, py); assert(colorNear(got, want, 2), `pixel (${px}, ${py}): ${rgbStr(got)} em vez de ${rgbStr(want)}`); }
    });
    let match = 0;
    for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) if (colorNear(img.at(px, py), reference(px, py), 2)) match++;
    const ratio = match / (W * H);
    kit.metrics.pixelMatch = ratio;
    const pctTxt = `${(ratio * 100).toFixed(3).replace('.', ',')}% iguais`;
    await kit.check(NAMES[3], () => { assert(ratio >= 0.99, pctTxt); return pctTxt; });
    await kit.check(NAMES[4], () => { assert(ratio >= 0.999, pctTxt); return pctTxt; });
  }
  await kit.check(NAMES[5], () => {
    const fs = require('fs');
    const src = fs.readdirSync(kit.ws).filter((f) => /\.(js|mjs|cjs|py|ts|go|rs|c|cpp|java|cs|rb|php|ps1|sh)$/i.test(f));
    assert(src.length, 'nenhum arquivo de código na raiz');
    return src.join(', ');
  });
  kit.done();
})();
