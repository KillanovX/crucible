// Utilitários dos testes (Node puro). Sobe uma CÓPIA do app na porta 4399 e nunca toca na 4317,
// em runs/, data/ nem em CLIs reais. MM_SRC=<pasta> testa outra versão (ex.: uma cópia da main, para ver o "antes").
const { spawn } = require('child_process');
const http = require('http');
const path = require('path');
const fs = require('fs');
const os = require('os');

const net = require('net');
const state = { port: 4399 }; // preferida: 4399; se estiver ocupada (outro agente/teste), usa a próxima livre. Nunca a 4317.
const origin = () => `http://127.0.0.1:${state.port}`;
function freePort(p) { return new Promise((res) => { const s = net.createServer(); s.once('error', () => res(freePort(p + 1))); s.listen(p, '127.0.0.1', () => s.close(() => res(p))); }); }
const REPO = path.resolve(__dirname, '..', '..');
const SKIP = new Set(['.git', 'data', 'runs', 'shares', 'suites', 'node_modules']);

function makeCopy() {
  const src = path.resolve(process.env.MM_SRC || REPO);
  const dst = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-test-'));
  fs.cpSync(src, dst, {
    recursive: true,
    filter: (f) => { const rel = path.relative(src, f); const top = rel.split(path.sep)[0]; return !SKIP.has(top) && !rel.startsWith(path.join('cloudflare', 'site')) && !/wrangler\.toml$/.test(rel); },
  });
  return dst;
}
function request(method, p, { headers = {}, body } = {}) {
  return new Promise((resolve) => {
    const r = http.request({ host: '127.0.0.1', port: state.port, method, path: p, headers }, (res) => {
      let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: b }));
    });
    r.on('error', (e) => resolve({ error: e.code || e.message }));
    if (body) r.write(body);
    r.end();
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function startServer(app, env = {}) {
  state.port = await freePort(4399);
  const child = spawn(process.execPath, [path.join(app, 'server.js')], { cwd: app, env: { ...process.env, PORT: String(state.port), ...env } });
  const s = { child, out: '', exited: null };
  child.stdout.on('data', (c) => (s.out += c)); child.stderr.on('data', (c) => (s.out += c));
  child.on('exit', (code) => (s.exited = code));
  for (let i = 0; i < 80 && !/rodando/.test(s.out); i++) await sleep(100);
  if (!/rodando/.test(s.out)) throw new Error('servidor não subiu: ' + s.out.slice(0, 300));
  return s;
}
async function stopServer(s) { try { if (s.exited === null) s.child.kill(); } catch {} for (let i = 0; i < 50 && s.exited === null; i++) await sleep(100); }
async function cleanup(app) { for (let i = 0; i < 10; i++) { try { fs.rmSync(app, { recursive: true, force: true }); return; } catch { await sleep(300); } } }
function makeRun(app, id, extra = {}) {
  const dir = path.join(app, 'runs', id);
  fs.mkdirSync(path.join(dir, 'logs'), { recursive: true });
  const run = { id, createdAt: new Date().toISOString(), prompt: 'x', settings: { permissions: 'edits', timeoutMin: 1 }, instances: [], ...extra };
  fs.writeFileSync(path.join(dir, 'run.json'), JSON.stringify(run));
  return run;
}
// Registro de checagens: imprime PASSOU/FALHOU e define o código de saída.
function checker(title) {
  let fails = 0;
  console.log(`# ${title} (alvo: ${process.env.MM_SRC || 'repo atual'})`);
  return { ok(name, cond, detail = '') { if (!cond) fails++; console.log(`${cond ? 'PASSOU' : 'FALHOU'}  ${name}${detail ? '  -> ' + detail : ''}`); }, end() { console.log(fails ? `RESULTADO: ${fails} falha(s)` : 'RESULTADO: tudo passou'); process.exitCode = fails ? 1 : 0; } };
}
const freePortNumber = (p) => freePort(p);
// Acrescenta à cópia um provider "fake" (scripts/tests/_fake-cli.js, saída no formato do Claude Code). Não gasta cota.
function addFakeProvider(app, extra = {}) {
  const f = path.join(app, 'providers.json');
  const prov = JSON.parse(fs.readFileSync(f, 'utf8'));
  prov.fake = {
    label: 'Fake CLI', command: process.execPath, shell: false, promptVia: 'stdin',
    args: [path.join(app, 'scripts', 'tests', '_fake-cli.js'), '{continueArgs}', '{modelArgs}'],
    continue: { extra: ['--resume', '{sessionId}'], needsSession: true },
    modelArgs: ['--model', '{model}'], effortArgs: [], permissionArgs: { edits: [], full: [] }, modeArgs: { pure: [], skills: [], full: [] },
    isolation: { pure: 'strict', skills: 'strict' }, parser: 'claude-stream', models: [{ id: 'fake-1', label: 'Fake 1' }, { id: 'fake-2', label: 'Fake 2' }], efforts: [],
    ...extra,
  };
  fs.writeFileSync(f, JSON.stringify(prov, null, 2));
}
const api = async (method, p, body) => {
  const r = await request(method, p, { headers: { 'content-type': 'application/json', origin: origin() }, body: body ? JSON.stringify(body) : undefined });
  let data = r.body; try { data = JSON.parse(r.body); } catch {}
  return { status: r.status, data };
};
async function waitFor(fn, ms = 20000, step = 100) { const t = Date.now(); while (Date.now() - t < ms) { const v = await fn(); if (v) return v; await sleep(step); } return null; }
module.exports = { addFakeProvider, api, waitFor, freePortNumber, cleanup, state, origin, makeCopy, request, sleep, startServer, stopServer, makeRun, checker, fs, path };
