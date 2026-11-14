// Verificação automática: compara clean.csv, summary.json e chart.svg com o gabarito gerado por make-fixture.js.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { createKit, assert, eq, near, parseCsv } = require('../_lib/kit');

const E = JSON.parse(fs.readFileSync(path.join(__dirname, 'expected.json'), 'utf8'));
const FIXTURE = path.join(__dirname, 'fixtures', 'vendas.csv');
const money = (got, want, what) => assert(typeof got === 'number' && near(got, want, 0.011), `${what}: esperado ${want}, veio ${JSON.stringify(got)}`);

(async () => {
  const kit = createKit();
  const CSV = ['clean.csv com o cabeçalho exato', 'Número de linhas e sem pedidos repetidos', 'Ordenado por order_id', 'Datas convertidas para YYYY-MM-DD',
    'Regiões normalizadas', 'Clientes e produtos limpos', 'Quantidade e preço unitário corretos', 'Total com 2 casas e correto'];
  const SUM = ['summary.json: contagens (entrada, saída, duplicatas, inválidas)', 'summary.json: receita total', 'summary.json: receita por região',
    'summary.json: receita por mês', 'summary.json: produto com maior receita'];

  let rows = null;
  if (!kit.exists('clean.csv')) kit.failAll(CSV, 'clean.csv não encontrado');
  else {
    const table = parseCsv(kit.text('clean.csv'));
    const header = table.shift() || [];
    await kit.check(CSV[0], () => eq(header.join(','), 'order_id,date,customer,region,product,quantity,unit_price,total', 'cabeçalho'));
    rows = table.map((c) => Object.fromEntries(header.map((h, k) => [h, c[k] ?? ''])));
    const got = new Map(rows.map((r) => [r.order_id, r]));
    await kit.check(CSV[1], () => { eq(rows.length, E.rows_out, 'linhas'); eq(got.size, rows.length, 'pedidos únicos'); });
    await kit.check(CSV[2], () => { const ids = rows.map((r) => r.order_id); eq(ids.join(), [...ids].sort().join(), 'ordem'); });
    const field = (name, fn) => kit.check(name, () => {
      const bad = [];
      for (const w of E.rows) { const g = got.get(w.order_id); const msg = g ? fn(g, w) : 'pedido ausente'; if (msg) bad.push(`${w.order_id}: ${msg}`); }
      assert(!bad.length, `${bad.length} de ${E.rows.length} errados. Ex.: ${bad.slice(0, 3).join('; ')}`);
      return `${E.rows.length} pedidos conferidos`;
    });
    await field(CSV[3], (g, w) => (g.date === w.date ? '' : `${g.date} em vez de ${w.date}`));
    await field(CSV[4], (g, w) => (g.region === w.region ? '' : `${g.region} em vez de ${w.region}`));
    await field(CSV[5], (g, w) => (g.customer !== w.customer ? `cliente "${g.customer}"` : g.product !== w.product ? `produto "${g.product}"` : ''));
    await field(CSV[6], (g, w) => (g.quantity !== String(w.quantity) ? `quantidade ${g.quantity}` : g.unit_price !== w.unit_price.toFixed(2) ? `preço ${g.unit_price} em vez de ${w.unit_price.toFixed(2)}` : ''));
    await field(CSV[7], (g, w) => (g.total === w.total.toFixed(2) ? '' : `${g.total} em vez de ${w.total.toFixed(2)}`));
  }

  let s = null;
  try { s = kit.json('summary.json'); } catch (e) { kit.failAll(SUM, kit.exists('summary.json') ? `summary.json inválido: ${e.message}` : 'summary.json não encontrado'); }
  if (s) {
    await kit.check(SUM[0], () => { for (const k of ['rows_in', 'rows_out', 'duplicates_removed', 'invalid_removed']) eq(s[k], E[k], k); });
    await kit.check(SUM[1], () => money(s.revenue_total, E.revenue_total, 'revenue_total'));
    await kit.check(SUM[2], () => { for (const [k, v] of Object.entries(E.revenue_by_region)) money(s.revenue_by_region?.[k], v, k); eq(Object.keys(s.revenue_by_region).length, 5, 'número de regiões'); });
    await kit.check(SUM[3], () => {
      eq(Object.keys(s.revenue_by_month || {}).join(), Object.keys(E.revenue_by_month).join(), 'meses em ordem');
      for (const [k, v] of Object.entries(E.revenue_by_month)) money(s.revenue_by_month[k], v, k);
    });
    await kit.check(SUM[4], () => { eq(s.top_product?.name, E.top_product.name, 'nome'); money(s.top_product.revenue, E.top_product.revenue, 'receita'); });
  }

  await kit.check('chart.svg com uma barra e um rótulo por mês', () => {
    assert(kit.exists('chart.svg'), 'chart.svg não encontrado');
    const svg = kit.text('chart.svg');
    assert(/<svg[\s>]/i.test(svg), 'não é um SVG');
    assert(/viewBox\s*=\s*["']\s*0[ ,]+0[ ,]+720[ ,]+400\s*["']/.test(svg), 'viewBox diferente de "0 0 720 400"');
    assert(!/<script|<image|href\s*=\s*["']https?:/i.test(svg), 'tem script, imagem ou recurso externo');
    const rects = (svg.match(/<rect\b/gi) || []).length;
    assert(rects >= 6, `${rects} <rect>, esperado ao menos 6`);
    const missing = Object.keys(E.revenue_by_month).filter((m) => !svg.includes(m));
    assert(!missing.length, `rótulos ausentes: ${missing.join(', ')}`);
  });
  await kit.check('vendas.csv original intacto', () => {
    const h = (b) => crypto.createHash('sha1').update(b).digest('hex');
    assert(kit.exists('vendas.csv'), 'vendas.csv foi apagado');
    eq(h(kit.read('vendas.csv')), h(fs.readFileSync(FIXTURE)), 'hash');
  });
  kit.done();
})();
