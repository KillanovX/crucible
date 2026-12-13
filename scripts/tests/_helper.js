// Utilitários dos testes (Node puro). Sobe uma CÓPIA do app na porta 4399 e nunca toca na 4317,
// em runs/, data/ nem em CLIs reais. MM_SRC=<pasta> testa outra versão (ex.: uma cópia da main, para ver o "antes").
const { spawn } = require('child_process');
const http = require('http');
const path = require('path');
const fs = require('fs');
const os = require('os');

const net = require('net');
// O servidor lê a cota dos CLIs detectados ao subir (sonda do Claude, agy /quota, codex app-server). Nesta máquina `where claude`
// acha o CLI real: os testes desligam essas leituras sempre. Vale para todo processo filho que herda process.env
// (startServer, cr04b, cr06-host...). Só o ft07 religa, com CLIs falsos na frente do PATH.
process.env.CRUCIBLE_STARTUP_QUOTA = '0';
process.env.CRUCIBLE_SKIP_ONBOARDING = '1';
const state = { port: 4399 }; // preferida: 4399; se estiver ocupada (outro agente/teste), usa a próxima livre. Nunca a 4317.
const origin = () => `http://127.0.0.1:${state.port}`;
function freePort(p) { return new Promise((res) => { const s = net.createServer(); s.once('error', () => res(freePort(p + 1))); s.listen(p, '127.0.0.1', () => s.close(() => res(p))); }); }
const REPO = path.resolve(__dirname, '..', '..');
const SKIP = new Set(['.git', 'data', 'runs', 'shares', 'suites', 'node_modules', 'dist', 'mobile']);

function makeCopy() {
  const src = path.resolve(process.env.MM_SRC || REPO);
  const dst = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-test-'));
  fs.cpSync(src, dst, {
    recursive: true,
    filter: (f) => {
      const rel = path.relative(src, f);
      const top = rel.split(path.sep)[0];
      return !SKIP.has(top)
        && !rel.startsWith(path.join('cloudflare', 'site'))
        && !/wrangler\.toml$/.test(rel)
        && !/\.db(-wal|-shm)?$/.test(rel)
        && rel !== path.join('desktop', 'build-info.json');
    },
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
  // Outros testes (ou agentes) podem ocupar a porta entre a checagem e o listen: nesse caso o servidor avisa EADDRINUSE
  // (a mensagem também tem "rodando") e encerra. Só vale a linha de início com a própria porta; senão tenta a próxima.
  let from = 4399, last = '';
  for (let attempt = 0; attempt < 6; attempt++) {
    state.port = await freePort(from);
    const mergedEnv = { ...process.env, CRUCIBLE_STARTUP_QUOTA: '0', CRUCIBLE_SKIP_ONBOARDING: '1', PORT: String(state.port), ...env };
    const envPathKey = Object.keys(env).find((k) => k.toUpperCase() === 'PATH');
    if (envPathKey) {
      for (const k of Object.keys(mergedEnv)) if (k.toUpperCase() === 'PATH' && k !== envPathKey) delete mergedEnv[k];
    }
    const child = spawn(process.execPath, [path.join(app, 'server.js')], { cwd: app, env: mergedEnv });
    const s = { child, out: '', exited: null };
    child.stdout.on('data', (c) => (s.out += c)); child.stderr.on('data', (c) => (s.out += c));
    child.on('exit', (code) => (s.exited = code));
    const up = new RegExp(`rodando em http://localhost:${state.port}\\b`);
    for (let i = 0; i < 80 && !up.test(s.out) && !/EADDRINUSE/.test(s.out) && s.exited === null; i++) await sleep(100);
    if (up.test(s.out)) return s;
    last = s.out;
    await stopServer(s);
    if (!/EADDRINUSE/.test(s.out)) break;
    from = state.port + 2;
  }
  throw new Error('servidor não subiu: ' + last.slice(0, 300));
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
// CLIs falsos de cota (ft07): claude, agy e codex viram scripts/tests/_fake-quota-cli.js, num diretório posto na FRENTE do PATH
// do servidor. A cópia fica só com esses três providers (OpenCode/Cursor/Aider chamariam os CLIs reais ao serem detectados).
// `safe` diz se `where`/`which` resolve os três nomes para os falsos; se for false, o teste não pode subir o servidor.
// env(extra) devolve o ambiente do servidor com a leitura de cota no início LIGADA (CRUCIBLE_STARTUP_QUOTA=1).
function addFakeQuotaClis(app) {
  const IS_WIN = process.platform === 'win32';
  const fake = path.join(__dirname, '_fake-quota-cli.js');
  const normDir = (p) => {
    try { return (fs.realpathSync.native || fs.realpathSync)(p).toLowerCase(); }
    catch { return path.resolve(p).toLowerCase(); }
  };
  const rawShim = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-shims-'));
  const shimDir = (() => { try { return (fs.realpathSync.native || fs.realpathSync)(rawShim); } catch { return rawShim; } })();
  const callLog = path.join(shimDir, 'calls.log');
  for (const tool of ['claude', 'agy', 'codex']) {
    if (IS_WIN) fs.writeFileSync(path.join(shimDir, `${tool}.cmd`), `@echo off\r\n"${process.execPath}" "${fake}" ${tool} %*\r\n`);
    else { const f = path.join(shimDir, tool); fs.writeFileSync(f, `#!/bin/sh\nexec "${process.execPath}" "${fake}" ${tool} "$@"\n`); fs.chmodSync(f, 0o755); }
  }
  const pf = path.join(app, 'providers.json');
  const prov = JSON.parse(fs.readFileSync(pf, 'utf8'));
  fs.writeFileSync(pf, JSON.stringify({ claude: prov.claude, antigravity: prov.antigravity, codex: prov.codex }, null, 2));
  const env = (extra = {}) => {
    const e = { ...process.env };
    const key = Object.keys(e).find((k) => k.toUpperCase() === 'PATH') || 'PATH';
    const pathVals = Object.entries(e).filter(([k]) => k.toUpperCase() === 'PATH').map(([, v]) => v).filter(Boolean);
    const cur = pathVals.join(path.delimiter);
    for (const k of Object.keys(e)) if (k.toUpperCase() === 'PATH') delete e[k];
    e[key] = shimDir + path.delimiter + cur;
    return { ...e, CRUCIBLE_STARTUP_QUOTA: '1', FAKE_QUOTA_LOG: callLog, ...extra };
  };
  const diag = [];
  const resolves = (tool) => {
    try {
      const out = require('child_process').execFileSync(IS_WIN ? 'where' : 'which', [tool], { env: env(), shell: IS_WIN, encoding: 'utf8', windowsHide: true });
      const first = out.split(/\r?\n/).find(Boolean) || '';
      const ok = !!first && normDir(path.dirname(first)) === normDir(shimDir);
      if (!ok) diag.push(`${tool}: got=${first} want=${shimDir}`);
      return ok;
    } catch (err) {
      diag.push(`${tool}: err=${err.message?.split('\n')[0] || err.code}`);
      return false;
    }
  };
  const lines = () => { try { return fs.readFileSync(callLog, 'utf8').split('\n').filter(Boolean); } catch { return []; } };
  return { shimDir, callLog, env, safe: ['claude', 'agy', 'codex'].every(resolves), safeDetail: diag.join('; '), lines, calls: (what) => lines().filter((l) => l === what).length };
}
const api = async (method, p, body) => {
  const r = await request(method, p, { headers: { 'content-type': 'application/json', origin: origin() }, body: body ? JSON.stringify(body) : undefined });
  let data = r.body; try { data = JSON.parse(r.body); } catch {}
  return { status: r.status, data };
};
async function waitFor(fn, ms = 20000, step = 100) { const t = Date.now(); while (Date.now() - t < ms) { const v = await fn(); if (v) return v; await sleep(step); } return null; }
module.exports = { addFakeProvider, addFakeQuotaClis, api, waitFor, freePortNumber, cleanup, state, origin, makeCopy, request, sleep, startServer, stopServer, makeRun, checker, fs, path };
