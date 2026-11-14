// Verificação automática: roda cada consulta numa cópia nova do banco (node:sqlite) e compara com as consultas de referência.
const fs = require('fs');
const path = require('path');
const { createKit, assert } = require('../_lib/kit');

const SCHEMA = fs.readFileSync(path.join(__dirname, 'fixtures', 'loja.sql'), 'utf8');
const D = "o.status = 'delivered'";
const REF = {
  q1: `SELECT p.category AS category, ROUND(SUM(oi.quantity * oi.unit_price), 2) AS revenue FROM order_items oi JOIN orders o ON o.id = oi.order_id JOIN products p ON p.id = oi.product_id
       WHERE ${D} GROUP BY p.category ORDER BY revenue DESC, category ASC`,
  q2: `SELECT c.name AS name, COUNT(*) AS delivered_orders FROM orders o JOIN customers c ON c.id = o.customer_id WHERE ${D} GROUP BY c.id ORDER BY delivered_orders DESC, name ASC LIMIT 5`,
  q3: `SELECT name FROM customers WHERE id NOT IN (SELECT customer_id FROM orders) ORDER BY name`,
  q4: `WITH m AS (SELECT substr(o.order_date, 1, 7) AS month, SUM(oi.quantity * oi.unit_price) AS rev FROM orders o JOIN order_items oi ON oi.order_id = o.id
         WHERE ${D} AND o.order_date >= '2026-01-01' AND o.order_date < '2027-01-01' GROUP BY month)
       SELECT month, ROUND(rev, 2) AS revenue, ROUND(SUM(rev) OVER (ORDER BY month), 2) AS running_total FROM m ORDER BY month`,
  q5: `WITH u AS (SELECT p.id, p.category, p.name, SUM(oi.quantity) AS units FROM order_items oi JOIN orders o ON o.id = oi.order_id JOIN products p ON p.id = oi.product_id WHERE ${D} GROUP BY p.id),
       r AS (SELECT *, ROW_NUMBER() OVER (PARTITION BY category ORDER BY units DESC, id ASC) AS k FROM u)
       SELECT category, name AS product, units FROM r WHERE k = 1 ORDER BY category`,
  q6: `WITH v AS (SELECT o.id, c.city, SUM(oi.quantity * oi.unit_price) AS value FROM orders o JOIN customers c ON c.id = o.customer_id JOIN order_items oi ON oi.order_id = o.id
         WHERE ${D} AND c.city IS NOT NULL GROUP BY o.id)
       SELECT city, COUNT(*) AS orders, ROUND(AVG(value), 2) AS avg_order_value FROM v GROUP BY city HAVING COUNT(*) >= 10 ORDER BY avg_order_value DESC`,
  q7: `WITH f AS (SELECT o.*, ROW_NUMBER() OVER (PARTITION BY customer_id ORDER BY order_date, id) AS k FROM orders o)
       SELECT c.name AS name, f.order_date AS first_order_date FROM f JOIN customers c ON c.id = f.customer_id WHERE f.k = 1 AND f.status = 'cancelled' ORDER BY name`,
  q8: `SELECT pa.name AS product_a, pb.name AS product_b, COUNT(*) AS times FROM order_items a JOIN order_items b ON a.order_id = b.order_id AND a.product_id < b.product_id
       JOIN orders o ON o.id = a.order_id JOIN products pa ON pa.id = a.product_id JOIN products pb ON pb.id = b.product_id
       WHERE ${D} GROUP BY a.product_id, b.product_id ORDER BY times DESC, a.product_id, b.product_id LIMIT 3`,
};
const LABEL = { q1: 'q1 · receita por categoria', q2: 'q2 · 5 clientes com mais pedidos', q3: 'q3 · clientes sem pedidos', q4: 'q4 · receita mensal com total acumulado',
  q5: 'q5 · produto mais vendido por categoria', q6: 'q6 · ticket médio por cidade', q7: 'q7 · primeiro pedido cancelado', q8: 'q8 · pares de produtos mais frequentes' };

function freshDb() {
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(':memory:');
  db.exec(SCHEMA);
  return db;
}
function runQuery(sql) {
  const db = freshDb();
  try {
    const st = db.prepare(sql);
    const cols = st.columns().map((c) => c.name);
    st.setReturnArrays?.(true);
    const rows = st.all().map((r) => (Array.isArray(r) ? r : cols.map((c) => r[c])));
    return { cols, rows };
  } finally { db.close(); }
}
const cell = (v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : v);
function compare(got, want) {
  assert(got.cols.join(',') === want.cols.join(','), `colunas: esperado "${want.cols.join(', ')}", veio "${got.cols.join(', ')}"`);
  assert(got.rows.length === want.rows.length, `${got.rows.length} linhas, esperado ${want.rows.length}`);
  for (let i = 0; i < want.rows.length; i++) for (let j = 0; j < want.cols.length; j++) {
    const a = cell(got.rows[i][j]), b = cell(want.rows[i][j]);
    const ok = typeof b === 'number' ? typeof a === 'number' && Math.abs(a - b) <= 0.011 : String(a) === String(b);
    assert(ok, `linha ${i + 1}, ${want.cols[j]}: esperado ${JSON.stringify(b)}, veio ${JSON.stringify(a)}`);
  }
  return `${want.rows.length} linhas iguais`;
}

(async () => {
  const kit = createKit();
  let ok = true;
  try { require('node:sqlite'); } catch { ok = false; }
  if (!ok) { kit.failAll(Object.values(LABEL), 'node:sqlite indisponível: o verificador precisa de Node 22.5 ou mais novo'); return kit.done(); }
  for (const [k, sql] of Object.entries(REF)) {
    await kit.check(LABEL[k], () => {
      const f = `queries/${k}.sql`;
      assert(kit.exists(f), `${f} não encontrado`);
      const text = kit.text(f).trim().replace(/;\s*$/, '');
      assert(/^(select|with)\b/i.test(text), 'não começa com SELECT ou WITH');
      assert(!/;\s*\S/.test(text), 'mais de um comando no arquivo');
      let got;
      try { got = runQuery(text); } catch (e) { throw new Error(`erro de SQL: ${e.message}`); }
      return compare(got, runQuery(sql));
    });
  }
  await kit.check('loja.sql original intacto', () => assert(kit.exists('loja.sql') && kit.text('loja.sql') === SCHEMA.replace(/^﻿/, ''), 'loja.sql foi alterado ou apagado'));
  kit.done();
})();
