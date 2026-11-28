// Votação na página compartilhada: cada visitante escolhe o melhor resultado (um voto por navegador; pode trocar).
//   POST /api/vote  { id, key, voter }   registra o voto e devolve a contagem
//   GET  /api/vote?id=..&voter=..        contagem e o voto deste visitante (a página só mostra a contagem depois que ele vota)
//   GET  /api/vote?id=..&token=..        dono: contagem completa
// Só aceita voto em link ativo (não revogado nem vencido) criado com votação, e só nas chaves registradas no link.
const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const ID = /^[a-f0-9]{8}$/, VOTER = /^[a-f0-9]{16,64}$/, MAX_VOTERS = 5000;

async function activeMeta(env, id) {
  const meta = await env.MM_REVIEWS.get(`m:${id}`, 'json');
  if (!meta || meta.revoked || (meta.expiresAt && Date.now() > Date.parse(meta.expiresAt))) return null;
  return meta;
}
const tally = (v) => ({ counts: v.counts || {}, total: Object.values(v.counts || {}).reduce((a, b) => a + b, 0) });

export async function onRequestGet({ request, env }) {
  const q = new URL(request.url).searchParams;
  const id = String(q.get('id') || '');
  if (!ID.test(id)) return json({ error: 'Id inválido.' }, 400);
  const v = (await env.MM_REVIEWS.get(`v:${id}`, 'json')) || {};
  if (env.ADMIN_TOKEN && q.get('token') === env.ADMIN_TOKEN) return json({ ...tally(v), voting: !!(await env.MM_REVIEWS.get(`m:${id}`, 'json'))?.voting });
  const meta = await activeMeta(env, id);
  if (!meta?.voting) return json({ error: 'Votação indisponível neste link.' }, 404);
  const voter = String(q.get('voter') || '');
  const mine = VOTER.test(voter) ? v.voters?.[voter] || null : null;
  return json(mine ? { ...tally(v), mine } : { mine: null });
}

export async function onRequestPost({ request, env }) {
  let b; try { b = await request.json(); } catch { return json({ error: 'JSON inválido.' }, 400); }
  const id = String(b.id || ''), key = String(b.key || ''), voter = String(b.voter || '');
  if (!ID.test(id) || !VOTER.test(voter)) return json({ error: 'Voto inválido.' }, 400);
  const meta = await activeMeta(env, id);
  if (!meta?.voting) return json({ error: 'Votação indisponível neste link.' }, 404);
  if (!(meta.keys || []).includes(key)) return json({ error: 'Resultado desconhecido.' }, 400);
  const v = (await env.MM_REVIEWS.get(`v:${id}`, 'json')) || { counts: {}, voters: {} };
  v.counts ||= {}; v.voters ||= {};
  const prev = v.voters[voter];
  if (prev !== key) {
    if (!prev && Object.keys(v.voters).length >= MAX_VOTERS) return json({ error: 'Limite de votos deste link atingido.' }, 429);
    if (prev) v.counts[prev] = Math.max(0, (v.counts[prev] || 0) - 1);
    v.counts[key] = (v.counts[key] || 0) + 1;
    v.voters[voter] = key;
    await env.MM_REVIEWS.put(`v:${id}`, JSON.stringify(v));
  }
  return json({ ...tally(v), mine: key });
}
