// Gera fixtures/loja.sql (esquema + dados). Determinístico. node prompts/12-consultas-sql/make-fixture.js
const fs = require('fs');
const path = require('path');
let seed = 77123;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const pick = (a) => a[Math.floor(rnd() * a.length)];
const q = (s) => (s == null ? 'NULL' : typeof s === 'number' ? String(s) : `'${String(s).replace(/'/g, "''")}'`);
const p2 = (n) => String(n).padStart(2, '0');

const FIRST = ['Ana', 'Bruno', 'Carla', 'Diego', 'Elisa', 'Fábio', 'Gabriela', 'Heitor', 'Iara', 'João', 'Kátia', 'Leandro', 'Marina', 'Nuno', 'Olívia', 'Paulo', 'Quésia', 'Rafael', 'Sofia', 'Túlio'];
const LAST = ['Almeida', 'Barros', 'Cardoso', 'Duarte', 'Esteves', 'Freitas', "D'Ávila", 'Guedes', 'Holanda', 'Lacerda'];
const CITIES = ['Recife', 'Curitiba', 'Belém', 'Goiânia', 'Porto Alegre', 'Salvador', 'Campinas'];
const CATS = { 'Café': [['Café Serra Alta 250g', 34.9], ['Café Vale Verde 500g', 52], ['Café Lote Raro 250g', 89.5], ['Café Descafeinado 250g', 41], ['Cápsulas Intenso (10un)', 24.9], ['Café Moído Fino 500g', 46.5]],
  'Acessórios': [['Filtro de Pano', 19.9], ['Suporte V60', 74], ['Jarra de Vidro 600ml', 98], ['Termômetro Culinário', 59.9], ['Colher Medidora', 12.5], ['Escova para Moedor', 15]],
  'Equipamentos': [['Moedor Elétrico', 459], ['Chaleira Elétrica Bico Fino', 389.9], ['Prensa Francesa 1L', 159], ['Balança com Timer', 219], ['Cafeteira Italiana 6 xícaras', 189.9], ['Máquina de Espresso Compacta', 1890]],
  'Chás': [['Chá Verde Sencha 100g', 39], ['Chá Preto Assam 100g', 36.5], ['Rooibos 80g', 29.9], ['Camomila 50g', 18.9]],
  'Cursos': [['Curso Barista Online', 297], ['Oficina de Latte Art', 180], ['Degustação Guiada', 95]] };

const lines = [
  '-- Loja Grão & Prosa · esquema e dados (SQLite)',
  'CREATE TABLE customers (id INTEGER PRIMARY KEY, name TEXT NOT NULL, city TEXT, signup_date TEXT NOT NULL);',
  'CREATE TABLE products (id INTEGER PRIMARY KEY, name TEXT NOT NULL, category TEXT NOT NULL, price REAL NOT NULL);',
  "CREATE TABLE orders (id INTEGER PRIMARY KEY, customer_id INTEGER NOT NULL REFERENCES customers(id), order_date TEXT NOT NULL, status TEXT NOT NULL CHECK (status IN ('delivered','cancelled','pending')));",
  'CREATE TABLE order_items (order_id INTEGER NOT NULL REFERENCES orders(id), product_id INTEGER NOT NULL REFERENCES products(id), quantity INTEGER NOT NULL, unit_price REAL NOT NULL, PRIMARY KEY (order_id, product_id));',
  '',
];
const customers = [];
const used = new Set();
for (let id = 1; id <= 64; id++) {
  let name; do { name = `${pick(FIRST)} ${pick(LAST)}`; } while (used.has(name)); used.add(name);
  customers.push({ id, name, city: rnd() < 0.08 ? null : pick(CITIES), signup: `2025-${p2(int(1, 10))}-${p2(int(1, 28))}` });
}
for (const c of customers) lines.push(`INSERT INTO customers VALUES (${c.id}, ${q(c.name)}, ${q(c.city)}, ${q(c.signup)});`);
const products = [];
for (const [cat, list] of Object.entries(CATS)) for (const [name, price] of list) products.push({ id: products.length + 1, name, cat, price });
for (const p of products) lines.push(`INSERT INTO products VALUES (${p.id}, ${q(p.name)}, ${q(p.cat)}, ${p.price});`);
// 6 clientes nunca compram.
const buyers = customers.filter((c) => c.id % 11 !== 0);
for (let id = 1; id <= 520; id++) {
  const c = pick(buyers);
  const m = int(1, 10), y = m <= 2 ? 2025 + (rnd() < 0.5 ? 0 : 1) : 2026;
  const month = y === 2025 ? int(11, 12) : m;
  const date = `${y}-${p2(month)}-${p2(int(1, 28))}`;
  const r = rnd();
  const status = r < 0.74 ? 'delivered' : r < 0.9 ? 'cancelled' : 'pending';
  lines.push(`INSERT INTO orders VALUES (${id}, ${c.id}, ${q(date)}, ${q(status)});`);
  const n = int(1, 4), chosen = new Set();
  while (chosen.size < n) chosen.add(rnd() < 0.35 ? pick(products.filter((p) => p.cat === 'Café')).id : pick(products).id);
  for (const pid of chosen) {
    const p = products[pid - 1];
    const price = rnd() < 0.2 ? Math.round(p.price * 0.9 * 100) / 100 : p.price; // 20% com desconto
    lines.push(`INSERT INTO order_items VALUES (${id}, ${pid}, ${int(1, 3)}, ${price});`);
  }
}
fs.mkdirSync(path.join(__dirname, 'fixtures'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'fixtures', 'loja.sql'), lines.join('\n') + '\n');
console.log(`loja.sql: ${customers.length} clientes, ${products.length} produtos, 520 pedidos`);
