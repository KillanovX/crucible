// Gera fixtures/vendas.csv (bagunçado) e expected.json (gabarito). Determinístico: rodar de novo dá o mesmo resultado.
// node prompts/07-limpeza-csv/make-fixture.js
const fs = require('fs');
const path = require('path');
let seed = 20261114;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));

const PRODUCTS = [['Café Grão Norte 500g', 39.9], ['Moedor Manual Cerâmico', 189], ['Prensa Francesa 600ml', 129.5], ['Filtro de Papel 102 (100un)', 14.9],
  ['Chaleira Bico de Ganso', 249], ['Balança Digital 0,1g', 99.9], ['Xícara Dupla Parede', 59], ['Kit Degustação Anual', 1249]];
const CUSTOMERS = ['Ana Ribeiro', 'Bruno Tavares', 'Souza, Marina', 'Carlos Menezes', 'Débora Lins', 'Eduardo Prates', 'Fernanda Quirino', 'Gustavo Amaral',
  'Helena Vasconcelos', 'Igor Paiva', 'Juliana Moura', 'Lima, Rafael', 'Mariana Cortez', 'Otávio Brandão', 'Patrícia Nóbrega', 'Renato Fagundes'];
const REGIONS = {
  'Norte': ['Norte', 'NORTE', ' norte'], 'Nordeste': ['Nordeste', 'nordeste ', 'NORDESTE'], 'Centro-Oeste': ['Centro-Oeste', 'centro oeste', 'Centro Oeste', 'CENTRO-OESTE'],
  'Sudeste': ['Sudeste', 'SUDESTE', ' sudeste '], 'Sul': ['Sul', 'SUL', 'sul '],
};

const p2 = (n) => String(n).padStart(2, '0');
const fmtDate = (y, m, d) => pick([`${y}-${p2(m)}-${p2(d)}`, `${p2(d)}/${p2(m)}/${y}`, `${p2(d)}.${p2(m)}.${y}`, `${d}/${m}/${y}`]);
const fmtPrice = (v) => {
  const [i, f] = v.toFixed(2).split('.');
  const br = i.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ',' + f;
  return pick([v.toFixed(2), br, `R$ ${br}`, `R$${br.replace(/0$/, '')}`]);
};
const fmtQty = (q) => pick([String(q), ` ${q}`, `${q} `]);
const fmtId = (n) => pick([`P-${String(n).padStart(5, '0')}`, `p-${String(n).padStart(5, '0')}`, ` P-${String(n).padStart(5, '0')} `]);
const fmtCustomer = (c) => pick([c, c, `  ${c}`, c.replace(' ', '  ')]);
const csvCell = (s) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);

const clean = [];
for (let n = 1; n <= 360; n++) {
  const [product, price] = pick(PRODUCTS);
  const m = int(1, 6), d = int(1, m === 2 ? 28 : [4, 6].includes(m) ? 30 : 31);
  clean.push({ n, id: `P-${String(n).padStart(5, '0')}`, m, d, customer: pick(CUSTOMERS), region: pick(Object.keys(REGIONS)), product, qty: int(1, 6), price });
}
const rawRow = (r) => [fmtId(r.n), fmtDate(2026, r.m, r.d), fmtCustomer(r.customer), pick(REGIONS[r.region]), r.product, fmtQty(r.qty), fmtPrice(r.price)];
// Ordem do arquivo: embaralhada (Fisher-Yates com o gerador acima).
const order = [...clean];
for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
const lines = order.map((r) => ({ r, cells: rawRow(r) }));
// Duplicatas: cópias de linhas válidas com outra formatação, sempre DEPOIS da original.
const DUPS = 18;
for (let k = 0; k < DUPS; k++) {
  const src = int(0, lines.length - 2);
  const r = lines[src].r;
  if (!r) { k--; continue; }
  lines.splice(int(src + 1, lines.length), 0, { r: null, cells: rawRow(r) });
}
// Linhas inválidas: ids novos, quantidade ou preço ruins.
const BAD = [['', '39.90'], ['0', '39.90'], ['-2', '129,50'], ['abc', '59.00'], ['3', ''], ['1', 'R$ '], ['', ''], ['2', 'grátis'],
  ['0', '1.249,00'], ['-1', '14,90'], ['x', '99.90'], ['4', '—'], [' ', '249,00'], ['1.5', '39,90']];
BAD.forEach(([q, p], k) => {
  const n = 361 + k;
  lines.splice(int(0, lines.length), 0, { r: null, cells: [`P-${String(n).padStart(5, '0')}`, fmtDate(2026, int(1, 6), int(1, 28)), pick(CUSTOMERS), pick(REGIONS.Sul), pick(PRODUCTS)[0], q, p] });
});
const header = 'pedido,data,cliente,regiao,produto,quantidade,preco_unitario';
fs.mkdirSync(path.join(__dirname, 'fixtures'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'fixtures', 'vendas.csv'), [header, ...lines.map((l) => l.cells.map(csvCell).join(','))].join('\n') + '\n');

const round2 = (v) => Math.round((v + Number.EPSILON) * 100) / 100;
const rows = clean.map((r) => ({ order_id: r.id, date: `2026-${p2(r.m)}-${p2(r.d)}`, customer: r.customer, region: r.region, product: r.product, quantity: r.qty, unit_price: r.price, total: round2(r.qty * r.price) }));
const byRegion = {}, byMonth = {}, byProduct = {};
for (const r of rows) {
  byRegion[r.region] = (byRegion[r.region] || 0) + r.total;
  byMonth[r.date.slice(0, 7)] = (byMonth[r.date.slice(0, 7)] || 0) + r.total;
  byProduct[r.product] = (byProduct[r.product] || 0) + r.total;
}
for (const o of [byRegion, byMonth, byProduct]) for (const k of Object.keys(o)) o[k] = round2(o[k]);
const top = Object.entries(byProduct).sort((a, b) => b[1] - a[1])[0];
const expected = {
  rows_in: lines.length, rows_out: rows.length, duplicates_removed: DUPS, invalid_removed: BAD.length,
  revenue_total: round2(rows.reduce((s, r) => s + r.total, 0)), revenue_by_region: byRegion, revenue_by_month: Object.fromEntries(Object.entries(byMonth).sort()),
  top_product: { name: top[0], revenue: top[1] }, rows,
};
fs.writeFileSync(path.join(__dirname, 'expected.json'), JSON.stringify(expected, null, 1));
console.log(`vendas.csv: ${lines.length} linhas, ${rows.length} válidas, ${DUPS} duplicatas, ${BAD.length} inválidas`);
