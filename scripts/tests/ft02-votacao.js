// FT-02: funções da Cloudflare de votação e metadados do link (cloudflare/functions/api/vote.js e share.js), rodadas em Node
// com um KV em memória. Não publica nada nem acessa a Cloudflare.
const { checker, fs, path } = require('./_helper');
const REPO = path.resolve(__dirname, '..', '..');
const load = (rel) => import('data:text/javascript;base64,' + Buffer.from(fs.readFileSync(path.join(REPO, rel), 'utf8')).toString('base64'));
const kv = () => { const m = new Map(); return { m, async get(k, t) { const v = m.get(k); return v == null ? null : t === 'json' ? JSON.parse(v) : v; }, async put(k, v) { m.set(k, v); } }; };
const req = (url, body) => new Request(`https://x.pages.dev${url}`, body ? { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {});

(async () => {
  const t = checker('FT-02: votação na página compartilhada');
  const vote = await load('cloudflare/functions/api/vote.js');
  const share = await load('cloudflare/functions/api/share.js');
  const env = { ADMIN_TOKEN: 'segredo', MM_REVIEWS: kv() };
  const id = 'ab12cd34', voter = 'f'.repeat(32), voter2 = 'e'.repeat(32);
  const post = async (b) => { const r = await vote.onRequestPost({ request: req('/api/vote', b), env }); return { status: r.status, data: await r.json() }; };
  const get = async (q) => { const r = await vote.onRequestGet({ request: req(`/api/vote?${q}`), env }); return { status: r.status, data: await r.json() }; };

  t.ok('link inexistente recusa voto', (await post({ id, key: 'modelo-a', voter })).status === 404);
  // Link sem votação.
  await share.onRequestPost({ request: req('/api/share?token=segredo', { id, expiresAt: null, revoked: false }), env });
  t.ok('link sem votação recusa voto', (await post({ id, key: 'modelo-a', voter })).status === 404);
  // Dono liga a votação.
  const sh = await share.onRequestPost({ request: req('/api/share?token=segredo', { id, voting: true, keys: ['modelo-a', 'modelo-b', '../x'] }), env });
  const meta = (await sh.json()).meta;
  t.ok('metadados guardam votação e chaves válidas', meta.voting === true && meta.keys.join() === 'modelo-a,modelo-b', JSON.stringify(meta));
  t.ok('share.js sem token recusa', (await share.onRequestPost({ request: req('/api/share?token=errado', { id, voting: false }), env })).status === 401);

  t.ok('chave desconhecida recusada', (await post({ id, key: 'modelo-z', voter })).status === 400);
  t.ok('votante inválido recusado', (await post({ id, key: 'modelo-a', voter: 'xyz' })).status === 400);
  t.ok('antes de votar, a contagem fica oculta', (await get(`id=${id}&voter=${voter}`)).data.counts === undefined);
  const v1 = await post({ id, key: 'modelo-a', voter });
  t.ok('voto registrado', v1.status === 200 && v1.data.counts['modelo-a'] === 1 && v1.data.mine === 'modelo-a', JSON.stringify(v1.data));
  const v1b = await post({ id, key: 'modelo-a', voter });
  t.ok('repetir o mesmo voto não conta em dobro', v1b.data.total === 1);
  const v2 = await post({ id, key: 'modelo-b', voter });
  t.ok('trocar o voto move a contagem', v2.data.counts['modelo-a'] === 0 && v2.data.counts['modelo-b'] === 1 && v2.data.total === 1, JSON.stringify(v2.data));
  await post({ id, key: 'modelo-b', voter: voter2 });
  const mine = await get(`id=${id}&voter=${voter}`);
  t.ok('depois de votar, o visitante vê a contagem e o próprio voto', mine.data.mine === 'modelo-b' && mine.data.total === 2, JSON.stringify(mine.data));
  const owner = await get(`id=${id}&token=segredo`);
  t.ok('dono lê a contagem completa', owner.data.counts['modelo-b'] === 2 && owner.data.voting === true, JSON.stringify(owner.data));
  // Revogado: não aceita mais voto, mas o dono ainda lê.
  await share.onRequestPost({ request: req('/api/share?token=segredo', { id, revoked: true }), env });
  t.ok('link revogado recusa voto', (await post({ id, key: 'modelo-a', voter: 'd'.repeat(32) })).status === 404);
  t.ok('revogar mantém a votação ligada nos metadados', JSON.parse(env.MM_REVIEWS.m.get(`m:${id}`)).voting === true);
  t.ok('dono ainda lê depois de revogar', (await get(`id=${id}&token=segredo`)).data.total === 2);
  // Vencido.
  await share.onRequestPost({ request: req('/api/share?token=segredo', { id, revoked: false, expiresAt: new Date(Date.now() - 1000).toISOString() }), env });
  t.ok('link vencido recusa voto', (await post({ id, key: 'modelo-a', voter: 'c'.repeat(32) })).status === 404);
  t.end();
})().catch((e) => { console.log('FALHOU  execução sem erro  -> ' + e.stack); process.exitCode = 1; });
