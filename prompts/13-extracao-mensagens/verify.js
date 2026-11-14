// Verificação automática: compara extracted.json campo a campo com o gabarito (expected.json, nunca enviado ao modelo).
const fs = require('fs');
const path = require('path');
const { createKit, assert, eq } = require('../_lib/kit');

const E = JSON.parse(fs.readFileSync(path.join(__dirname, 'expected.json'), 'utf8'));
const KEYS = ['file', 'kind', 'order_id', 'customer_name', 'customer_email', 'date', 'total', 'currency', 'items'];
const norm = {
  kind: (v) => v, order_id: (v) => (v == null ? null : String(v).trim().toUpperCase()),
  customer_name: (v) => (v == null ? null : String(v).trim().replace(/\s+/g, ' ').toLowerCase()),
  customer_email: (v) => (v == null ? null : String(v).trim().toLowerCase()),
  date: (v) => v, currency: (v) => v,
  total: (v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : v),
  items: (v) => (Array.isArray(v) ? v.map((i) => `${String(i?.sku ?? '').trim().toUpperCase()}×${i?.quantity}`).join(', ') : v),
};
const LABEL = { kind: 'Tipo da mensagem', order_id: 'Número do pedido', customer_name: 'Nome do cliente', customer_email: 'E-mail do cliente', date: 'Data do evento',
  total: 'Valor total', currency: 'Moeda', items: 'Itens (SKU e quantidade, na ordem)' };

(async () => {
  const kit = createKit();
  let got;
  try { got = kit.json('extracted.json'); } catch (e) {
    kit.failAll(['extracted.json com 10 objetos e as chaves exatas', ...Object.values(LABEL)], kit.exists('extracted.json') ? `extracted.json inválido: ${e.message}` : 'extracted.json não encontrado');
    return kit.done();
  }
  await kit.check('extracted.json com 10 objetos e as chaves exatas', () => {
    assert(Array.isArray(got), 'não é um array');
    eq(got.length, E.length, 'objetos');
    eq(got.map((o) => o?.file).join(','), E.map((o) => o.file).join(','), 'ordem dos arquivos');
    const bad = got.filter((o) => Object.keys(o || {}).sort().join() !== [...KEYS].sort().join());
    assert(!bad.length, `chaves diferentes em ${bad.map((o) => o?.file).join(', ')}`);
  });
  const byFile = new Map((Array.isArray(got) ? got : []).map((o) => [o?.file, o]));
  let right = 0, total = 0;
  for (const k of Object.keys(LABEL)) {
    await kit.check(LABEL[k], () => {
      const wrong = [];
      for (const w of E) {
        total++;
        const g = byFile.get(w.file);
        const a = g ? norm[k](g[k]) : undefined, b = norm[k](w[k]);
        if (a === b) right++; else wrong.push(`${w.file}: ${JSON.stringify(a ?? null)} em vez de ${JSON.stringify(b)}`);
      }
      assert(!wrong.length, `${E.length - wrong.length}/${E.length} certos. ${wrong.slice(0, 3).join('; ')}`);
      return `${E.length}/${E.length} certos`;
    });
  }
  kit.metrics.fieldAccuracy = total ? right / total : 0;
  await kit.check('inbox/ original intacto', () => {
    for (const f of fs.readdirSync(path.join(__dirname, 'fixtures', 'inbox'))) {
      assert(kit.exists(`inbox/${f}`), `inbox/${f} foi apagado`);
      assert(kit.read(`inbox/${f}`).equals(fs.readFileSync(path.join(__dirname, 'fixtures', 'inbox', f))), `inbox/${f} foi alterado`);
    }
  });
  kit.done();
})();
