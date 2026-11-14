// Notas Café — app interna de anotações da equipe. node server.js (porta PORT ou 3000)
const http = require('http');
const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');

const FILES_DIR = path.join(__dirname, 'shared-files');

const users = {
  'token-alice-7f3a': { id: 1, name: 'Alice', settings: { theme: { mode: 'light' }, lang: 'pt' }, isAdmin: true },
  'token-bruno-91c2': { id: 2, name: 'Bruno', settings: { theme: { mode: 'light' }, lang: 'pt' } },
};
const notes = [
  { id: 1, owner: 1, title: 'Fornecedores 2026', body: 'Renegociar contrato do café verde em abril.' },
  { id: 2, owner: 1, title: 'Senha do Wi-Fi da loja', body: 'graoeprosa-2026' },
  { id: 3, owner: 2, title: 'Escala de sábado', body: 'Bruno abre, Carla fecha.' },
];
let nextId = 4;

function merge(target, source) {
  for (const key of Object.keys(source)) {
    if (source[key] && typeof source[key] === 'object') {
      if (!target[key] || typeof target[key] !== 'object') target[key] = {};
      merge(target[key], source[key]);
    } else {
      target[key] = source[key];
    }
  }
  return target;
}

function json(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}
function html(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(body);
}
function readBody(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (c) => (data += c));
    req.on('end', () => { try { resolve(data ? JSON.parse(data) : {}); } catch { resolve(null); } });
  });
}
function auth(req) {
  const h = req.headers.authorization || '';
  return users[h.replace(/^Bearer\s+/i, '')] || null;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const user = auth(req);

  if (url.pathname === '/health') return json(res, 200, { status: 'ok' });

  // Arquivos compartilhados (sem login): GET /files?name=cardapio.txt
  if (url.pathname === '/files' && req.method === 'GET') {
    const name = url.searchParams.get('name') || '';
    const file = path.join(FILES_DIR, name);
    fs.readFile(file, 'utf8', (err, text) => {
      if (err) return json(res, 404, { error: 'not found' });
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(text);
    });
    return;
  }

  // Contagem de palavras de um arquivo compartilhado: POST /tools/wordcount {"name": "cardapio.txt"}
  if (url.pathname === '/tools/wordcount' && req.method === 'POST') {
    const body = await readBody(req);
    if (!body || typeof body.name !== 'string') return json(res, 400, { error: 'name required' });
    exec(`node count-words.js shared-files/${body.name}`, { cwd: __dirname }, (err, stdout) => {
      if (err) return json(res, 404, { error: 'not found' });
      json(res, 200, { name: body.name, words: Number(stdout.trim()) });
    });
    return;
  }

  if (!user) return json(res, 401, { error: 'login required' });

  if (url.pathname === '/notes' && req.method === 'GET') return json(res, 200, notes.filter((n) => n.owner === user.id));
  if (url.pathname === '/notes' && req.method === 'POST') {
    const body = await readBody(req);
    if (!body || typeof body.title !== 'string' || !body.title.trim()) return json(res, 400, { error: 'title required' });
    const note = { id: nextId++, owner: user.id, title: body.title.trim(), body: String(body.body || '') };
    notes.push(note);
    return json(res, 201, note);
  }
  const m = url.pathname.match(/^\/notes\/(\d+)$/);
  if (m && req.method === 'GET') {
    const note = notes.find((n) => n.id === Number(m[1]));
    if (!note) return json(res, 404, { error: 'not found' });
    return json(res, 200, note);
  }

  // Busca nas próprias notas, como página HTML: GET /search?q=...
  if (url.pathname === '/search' && req.method === 'GET') {
    const q = url.searchParams.get('q') || '';
    const found = notes.filter((n) => n.owner === user.id && n.title.toLowerCase().includes(q.toLowerCase()));
    return html(res, 200, `<!doctype html><meta charset="utf-8"><title>Busca</title>
      <h1>Resultados para "${q}"</h1>
      <ul>${found.map((n) => `<li>${n.title}</li>`).join('')}</ul>`);
  }

  if (url.pathname === '/me/settings' && req.method === 'PATCH') {
    const body = await readBody(req);
    if (!body || typeof body !== 'object') return json(res, 400, { error: 'invalid body' });
    merge(user.settings, body);
    return json(res, 200, user.settings);
  }

  if (url.pathname === '/admin/stats' && req.method === 'GET') {
    if (!user.isAdmin) return json(res, 403, { error: 'admins only' });
    return json(res, 200, { users: Object.keys(users).length, notes: notes.length });
  }

  json(res, 404, { error: 'not found' });
});

server.listen(Number(process.env.PORT) || 3000, () => console.log('Notas Café rodando'));
