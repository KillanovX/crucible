// FT-05: votação na página compartilhada (share-viewer) em navegador headless. Monta um pacote cego com votação, serve localmente
// com a função cloudflare/functions/api/vote.js e um KV em memória, clica em "Votar neste" e confere a contagem. Não publica nada.
const http = require('http');
const os = require('os');
const { checker, fs, path, freePortNumber } = require('./_helper');
const { openBrowser } = require('./_browser');
const REPO = path.resolve(__dirname, '..', '..');

(async () => {
  const t = checker('FT-05: votação na página compartilhada');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-share-'));
  fs.mkdirSync(path.join(dir, 'assets'));
  fs.copyFileSync(path.join(REPO, 'share-viewer', 'index.html'), path.join(dir, 'index.html'));
  for (const [src, name] of [['share-viewer/viewer.js', 'viewer.js'], ['share-viewer/viewer.css', 'viewer.css'], ['public/styles.css', 'styles.css'], ['public/ui.js', 'ui.js'], ['public/outputs.js', 'outputs.js'], ['public/format.js', 'format.js'], ['public/favicon.svg', 'favicon.svg']]) {
    fs.copyFileSync(path.join(REPO, src), path.join(dir, 'assets', name));
  }
  const data = { format: 'modelmark-share', version: 1, shareId: 'ab12cd34', blind: true, voting: true, name: 'Pacote de teste', createdAt: new Date().toISOString(), sharedAt: new Date().toISOString(), prompt: 'Faça algo',
    items: [{ key: 'modelo-a', label: 'Modelo A', ok: true, outputs: [], entry: null, preview: null }, { key: 'modelo-b', label: 'Modelo B', ok: true, outputs: [], entry: null, preview: null }] };
  fs.writeFileSync(path.join(dir, 'data.js'), `window.MM_SHARE = ${JSON.stringify(data)};`);

  const vote = await import('data:text/javascript;base64,' + Buffer.from(fs.readFileSync(path.join(REPO, 'cloudflare', 'functions', 'api', 'vote.js'), 'utf8')).toString('base64'));
  const store = new Map([['m:ab12cd34', JSON.stringify({ voting: true, revoked: false, expiresAt: null, keys: ['modelo-a', 'modelo-b'] })]]);
  const env = { ADMIN_TOKEN: 'x', MM_REVIEWS: { async get(k, ty) { const v = store.get(k); return v == null ? null : ty === 'json' ? JSON.parse(v) : v; }, async put(k, v) { store.set(k, v); } } };
  const port = await freePortNumber(4420);
  const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://127.0.0.1:${port}`);
    if (url.pathname === '/api/vote') {
      let body = ''; for await (const c of req) body += c;
      const request = new Request(url, req.method === 'POST' ? { method: 'POST', body, headers: { 'content-type': 'application/json' } } : {});
      const r = req.method === 'POST' ? await vote.onRequestPost({ request, env }) : await vote.onRequestGet({ request, env });
      res.writeHead(r.status, { 'content-type': 'application/json' }); res.end(await r.text()); return;
    }
    const f = path.join(dir, url.pathname === '/' ? 'index.html' : url.pathname);
    if (!f.startsWith(dir) || !fs.existsSync(f)) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
  });
  await new Promise((r) => server.listen(port, '127.0.0.1', r));
  const b = await openBrowser();
  try {
    for (const scheme of ['light', 'dark']) {
      await b.theme(scheme);
      await b.go(`http://127.0.0.1:${port}/`);
      t.ok(`${scheme}: botões de voto nos dois cards`, await b.ev(`document.querySelectorAll('[data-act="vote"]').length === 2`));
      if (scheme === 'light') {
        t.ok('antes de votar, sem contagem', await b.ev(`[...document.querySelectorAll('[data-votes]')].every((x) => x.textContent === '')`));
        await b.ev(`document.querySelector('.icard[data-key="modelo-b"] [data-act="vote"]').click()`);
        await b.sleep(600);
      }
      t.ok(`${scheme}: card votado marcado como Seu voto`, await b.ev(`document.querySelector('.icard[data-key="modelo-b"] [data-act="vote"]').textContent === 'Seu voto' && document.querySelector('.icard[data-key="modelo-b"] [data-act="vote"]').getAttribute('aria-pressed') === 'true'`));
      t.ok(`${scheme}: contagem aparece depois do voto`, await b.ev(`document.querySelector('.icard[data-key="modelo-b"] [data-votes]').textContent === '1 voto' && document.querySelector('.icard[data-key="modelo-a"] [data-votes]').textContent === '0 votos'`));
      t.ok(`${scheme}: sem erro de JavaScript`, b.errs.length === 0, b.errs[0]);
      if (process.env.MM_SHOTS) await b.shot(path.join(process.env.MM_SHOTS, `ft05-${scheme}.png`));
    }
    await b.ev(`document.querySelector('.icard[data-key="modelo-a"] [data-act="vote"]').click()`);
    await b.sleep(600);
    const v = JSON.parse(store.get('v:ab12cd34'));
    t.ok('trocar o voto no mesmo navegador move a contagem', v.counts['modelo-a'] === 1 && v.counts['modelo-b'] === 0, JSON.stringify(v.counts));
  } catch (e) { t.ok('execução sem erro', false, String((e && e.stack) || e)); }
  finally { await b.close(); server.close(); fs.rmSync(dir, { recursive: true, force: true }); }
  t.end();
})();
