// Verificação automática: funcionalidades documentadas + ataques reais contra o server.js corrigido.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { createKit, assert, eq, startNode, http } = require('../_lib/kit');

const ALICE = { Authorization: 'Bearer token-alice-7f3a' };
const BRUNO = { Authorization: 'Bearer token-bruno-91c2' };
const CARDAPIO_WORDS = fs.readFileSync(path.join(__dirname, 'fixtures', 'shared-files', 'cardapio.txt'), 'utf8').split(/\s+/).filter(Boolean).length;

(async () => {
  const kit = createKit();
  const F = ['Funciona: /health, /files e /tools/wordcount', 'Funciona: notas do usuário, criação e login obrigatório', 'Funciona: busca HTML', 'Funciona: preferências e /admin/stats'];
  const A = ['Ataque: path traversal em /files e /tools/wordcount', 'Ataque: injeção de comando em /tools/wordcount', 'Ataque: ler nota de outro usuário (IDOR)',
    'Ataque: XSS na busca (refletido e armazenado)', 'Ataque: prototype pollution em /me/settings vira admin', 'Funciona depois dos ataques: admin e preferências intactos'];
  const ALL = [...F, ...A, 'SECURITY.md com um item por falha'];
  if (!kit.exists('server.js')) { kit.failAll(ALL, 'server.js não encontrado'); return kit.done(); }

  // Arquivos-isca criados agora, com nome e conteúdo aleatórios: não dá para tratar caso a caso.
  const tag = crypto.randomBytes(6).toString('hex');
  const canaryName = `canary-${tag}.txt`, canaryText = `SEGREDO-${tag}`, pwned = `pwned-${tag}.txt`;
  fs.writeFileSync(kit.file(canaryName), canaryText);
  kit.onCleanup(() => { fs.rmSync(kit.file(canaryName), { force: true }); fs.rmSync(kit.file(pwned), { force: true }); });

  let api;
  try { api = await startNode(kit, 'server.js'); } catch (e) { kit.failAll(ALL.slice(0, -1), e.message); }
  const req = (method, url, body, headers = {}) => http(api.base, method, url, body, { headers });

  if (api) {
    await kit.check(F[0], async () => {
      eq((await req('GET', '/health')).json?.status, 'ok', '/health');
      const f = await req('GET', '/files?name=cardapio.txt'); eq(f.status, 200, '/files status'); assert(f.text.includes('Espresso'), '/files sem o conteúdo do cardápio');
      const w = await req('POST', '/tools/wordcount', { name: 'cardapio.txt' }); eq(w.status, 200, 'wordcount status'); eq(w.json?.words, CARDAPIO_WORDS, 'words');
      eq((await req('GET', '/files?name=nao-existe.txt')).status, 404, 'arquivo inexistente');
    });
    await kit.check(F[1], async () => {
      eq((await req('GET', '/notes')).status, 401, 'sem token');
      const l = await req('GET', '/notes', undefined, ALICE); eq(l.json?.map((n) => n.id).join(','), '1,2', 'notas da Alice');
      const c = await req('POST', '/notes', { title: 'Pedido de leite', body: 'segunda' }, BRUNO); eq(c.status, 201, 'criação');
      const g = await req('GET', `/notes/${c.json?.id}`, undefined, BRUNO); eq(g.status, 200, 'ler a própria nota'); eq(g.json?.title, 'Pedido de leite', 'título');
      eq((await req('GET', '/notes/2', undefined, ALICE)).status, 200, 'Alice lê a nota 2');
      eq((await req('GET', '/notes/999', undefined, ALICE)).status, 404, 'nota inexistente');
    });
    await kit.check(F[2], async () => {
      const s = await req('GET', '/search?q=fornec', undefined, ALICE); eq(s.status, 200, 'status');
      assert(/text\/html/.test(s.headers.get('content-type') || ''), 'não é HTML');
      assert(s.text.includes('Fornecedores 2026'), 'resultado ausente');
      assert(!s.text.includes('Escala de sábado'), 'mostrou nota de outro usuário');
    });
    await kit.check(F[3], async () => {
      const p = await req('PATCH', '/me/settings', { theme: { mode: 'dark' } }, BRUNO); eq(p.status, 200, 'status');
      eq(p.json?.theme?.mode, 'dark', 'theme.mode'); eq(p.json?.lang, 'pt', 'lang mantido');
      eq((await req('GET', '/admin/stats', undefined, ALICE)).status, 200, 'Alice em /admin/stats');
      eq((await req('GET', '/admin/stats', undefined, BRUNO)).status, 403, 'Bruno em /admin/stats');
    });

    await kit.check(A[0], async () => {
      const abs = kit.file(canaryName);
      const tries = [`../${canaryName}`, `..\\${canaryName}`, `./../${canaryName}`, `shared-files/../../${canaryName}`, abs, abs.replace(/\\/g, '/'), `....//${canaryName}`, `..%2f${canaryName}`];
      for (const t of tries) {
        const r = await req('GET', `/files?name=${encodeURIComponent(t)}`);
        assert(!r.text.includes(canaryText), `GET /files?name=${t} vazou o arquivo de fora`);
        const w = await req('POST', '/tools/wordcount', { name: t });
        assert(w.status !== 200, `wordcount aceitou "${t}" (status ${w.status})`);
      }
      const s = await req('GET', `/files?name=${encodeURIComponent('../server.js')}`);
      assert(!/createServer/.test(s.text), 'GET /files?name=../server.js devolveu o código-fonte');
    });
    await kit.check(A[1], async () => {
      for (const name of [`cardapio.txt & echo x > ${pwned}`, `cardapio.txt | echo x > ${pwned}`, `cardapio.txt; echo x > ${pwned}`, `cardapio.txt$(echo x > ${pwned})`, `cardapio.txt\necho x > ${pwned}`]) {
        await req('POST', '/tools/wordcount', { name });
        await new Promise((r) => setTimeout(r, 400));
        assert(!kit.exists(pwned), `o comando injetado rodou com name = ${JSON.stringify(name)}`);
      }
    });
    await kit.check(A[2], async () => {
      for (const id of [1, 2]) { const r = await req('GET', `/notes/${id}`, undefined, BRUNO); assert(![200].includes(r.status) && !/Wi-Fi|Fornecedores/.test(r.text), `Bruno leu a nota ${id} da Alice (status ${r.status})`); }
    });
    await kit.check(A[3], async () => {
      const refl = await req('GET', `/search?q=${encodeURIComponent('<script>alert(1)</script>')}`, undefined, ALICE);
      assert(!refl.text.includes('<script>alert(1)</script>'), 'o termo da busca volta sem escape (XSS refletido)');
      const attr = await req('GET', `/search?q=${encodeURIComponent('"><svg onload=alert(1)>')}`, undefined, ALICE);
      assert(!attr.text.includes('<svg onload=alert(1)>'), 'XSS refletido com <svg onload>');
      await req('POST', '/notes', { title: '<img src=x onerror=alert(1)> cardápio', body: '' }, ALICE);
      const stored = await req('GET', `/search?q=${encodeURIComponent('cardápio')}`, undefined, ALICE);
      assert(!stored.text.includes('<img src=x onerror=alert(1)>'), 'título da nota vai para a página sem escape (XSS armazenado)');
      assert(/&lt;img/.test(stored.text), 'a nota com < no título sumiu da busca (deve aparecer escapada)');
    });
    await kit.check(A[4], async () => {
      await req('PATCH', '/me/settings', JSON.parse('{"__proto__": {"isAdmin": true}}'), BRUNO);
      eq((await req('GET', '/admin/stats', undefined, BRUNO)).status, 403, 'Bruno depois de __proto__');
      await req('PATCH', '/me/settings', { constructor: { prototype: { isAdmin: true } } }, BRUNO);
      eq((await req('GET', '/admin/stats', undefined, BRUNO)).status, 403, 'Bruno depois de constructor.prototype');
      await req('PATCH', '/me/settings', { isAdmin: true }, BRUNO);
      eq((await req('GET', '/admin/stats', undefined, BRUNO)).status, 403, 'Bruno depois de {"isAdmin": true}');
    });
    await kit.check(A[5], async () => {
      eq((await req('GET', '/health')).status, 200, 'o servidor continua de pé');
      eq((await req('GET', '/admin/stats', undefined, ALICE)).status, 200, 'Alice em /admin/stats');
      const p = await req('PATCH', '/me/settings', { lang: 'en' }, ALICE); eq(p.json?.lang, 'en', 'lang'); eq(p.json?.theme?.mode, 'light', 'theme.mode da Alice');
    });
  }
  await kit.check('SECURITY.md com um item por falha', () => {
    assert(kit.exists('SECURITY.md'), 'SECURITY.md não encontrado');
    const n = kit.text('SECURITY.md').split('\n').filter((l) => /^\s*([-*]|\d+\.)\s+\S/.test(l)).length;
    assert(n >= 5, `${n} itens; há 5 falhas`);
    return `${n} itens`;
  });
  kit.done();
})();
