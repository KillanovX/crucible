// Só o dono: define validade e revogação de um link.  POST /api/share?token=..  corpo { id, expiresAt|null, revoked }
const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
export async function onRequestPost({ request, env }) {
  const token = new URL(request.url).searchParams.get('token') || '';
  if (!env.ADMIN_TOKEN || token !== env.ADMIN_TOKEN) return json({ error: 'Não autorizado.' }, 401);
  let b; try { b = await request.json(); } catch { return json({ error: 'JSON inválido.' }, 400); }
  if (!/^[a-f0-9]{8}$/.test(String(b.id))) return json({ error: 'Id inválido.' }, 400);
  const prev = (await env.MM_REVIEWS.get(`m:${b.id}`, 'json')) || {};
  const meta = { ...prev, expiresAt: b.expiresAt === undefined ? prev.expiresAt ?? null : b.expiresAt, revoked: b.revoked === undefined ? !!prev.revoked : !!b.revoked };
  await env.MM_REVIEWS.put(`m:${b.id}`, JSON.stringify(meta));
  return json({ ok: true, meta });
}
