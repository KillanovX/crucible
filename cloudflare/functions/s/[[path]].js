// Porteiro dos pacotes: só serve /s/<id>/... se o link existe, não foi revogado e não venceu.
// Sem registro = bloqueado (falha fechada).
const GONE = (title, msg) => new Response(
  `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>` +
  `<body style="font:16px/24px system-ui,sans-serif;max-width:440px;margin:96px auto;padding:0 16px;color:#111"><h1 style="font-size:24px;line-height:32px;font-weight:500">${title}</h1><p style="color:#474747">${msg}</p></body></html>`,
  { status: 410, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });

export async function onRequest({ request, env, params }) {
  const id = String((params.path || [])[0] || '');
  if (!/^[a-f0-9]{8}$/.test(id)) return new Response('Não encontrado', { status: 404 });
  const meta = await env.MM_REVIEWS.get(`m:${id}`, 'json');
  if (!meta) return GONE('Link indisponível', 'Este link não existe ou foi removido.');
  if (meta.revoked) return GONE('Link revogado', 'O autor desativou este link.');
  if (meta.expiresAt && Date.now() > Date.parse(meta.expiresAt)) return GONE('Link expirado', 'O prazo deste link terminou. Peça um novo ao autor.');
  const res = await env.ASSETS.fetch(request);
  const out = new Response(res.body, res);
  out.headers.set('cache-control', 'no-store');
  return out;
}
