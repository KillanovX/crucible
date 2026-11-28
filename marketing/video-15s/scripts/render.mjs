// Renderiza o filme quadro a quadro em Chrome headless, com vários processos.
// Uso: node render.mjs <pasta-de-quadros> [--at=0.5,2.1] (--at grava só esses instantes, para conferência)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const FPS = 60, DUR = 15, TOTAL = FPS * DUR, WORKERS = Math.min(10, Math.max(2, os.cpus().length - 4));
const out = path.resolve(process.argv[2] || 'frames');
const atArg = process.argv.find((a) => a.startsWith('--at='));
const jobs = atArg
  ? atArg.slice(5).split(',').map((s) => ({ name: `at-${Number(s).toFixed(3)}`, t: Number(s) }))
  : Array.from({ length: TOTAL }, (_, i) => ({ name: `f${String(i).padStart(4, '0')}`, t: i / FPS }));
fs.mkdirSync(out, { recursive: true });

function findBrowser() {
  if (process.env.MM_BROWSER) return process.env.MM_BROWSER;
  const root = path.join(os.homedir(), '.cache', 'puppeteer', 'chrome-headless-shell');
  for (const v of fs.existsSync(root) ? fs.readdirSync(root) : []) {
    const p = path.join(root, v, 'chrome-headless-shell-win64', 'chrome-headless-shell.exe');
    if (fs.existsSync(p)) return p;
  }
  throw new Error('Navegador não encontrado. Defina MM_BROWSER.');
}

async function worker(id, next) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-film-'));
  const proc = spawn(findBrowser(), ['--remote-debugging-port=0', `--user-data-dir=${profile}`, '--allow-file-access-from-files', '--disable-gpu', '--hide-scrollbars', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  try {
    const base = await new Promise((ok, no) => {
      let buf = ''; const timer = setTimeout(() => no(new Error('Chrome não respondeu.')), 20000);
      proc.stderr.on('data', (d) => { buf += d; const m = buf.match(/ws:\/\/([^/]+)\//); if (m) { clearTimeout(timer); ok(m[1]); } });
    });
    const targets = await (await fetch(`http://${base}/json`)).json();
    const ws = new WebSocket(targets.find((x) => x.type === 'page').webSocketDebuggerUrl);
    await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
    let seq = 0; const wait = new Map();
    ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && wait.has(m.id)) { wait.get(m.id)(m); wait.delete(m.id); } };
    const send = (method, params = {}) => new Promise((ok) => { const n = ++seq; wait.set(n, ok); ws.send(JSON.stringify({ id: n, method, params })); });
    const evalJs = async (expression) => {
      const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 800));
      return r.result.result.value;
    };
    await send('Page.enable');
    await send('Page.navigate', { url: pathToFileURL(path.join(here, '..', 'index.html')).href + '?render=1' });
    for (let i = 0; i < 200 && !(await evalJs('!!window.filmReady')); i++) await new Promise((r) => setTimeout(r, 50));
    await evalJs('window.filmReady');
    const fonts = await evalJs("document.fonts.check(\"600 40px Geist\") && document.fonts.check(\"400 40px 'Geist Mono'\")");
    if (!fonts) throw new Error('Fontes não carregaram.');
    for (let job = next(); job; job = next()) {
      const url = await evalJs(`window.renderAt(${job.t}); document.getElementById('c').toDataURL('image/png')`);
      fs.writeFileSync(path.join(out, `${job.name}.png`), Buffer.from(url.split(',')[1], 'base64'));
    }
    ws.close();
  } finally {
    proc.kill();
    await new Promise((r) => proc.once('exit', r));
    // No Windows o Chrome pode segurar o perfil por instantes. Falha aqui não invalida os quadros.
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch {}
  }
}

let cursor = 0, last = Date.now();
const next = () => {
  if (cursor >= jobs.length) return null;
  if (Date.now() - last > 15000) { last = Date.now(); console.log(`${cursor}/${jobs.length}`); }
  return jobs[cursor++];
};
await Promise.all(Array.from({ length: Math.min(WORKERS, jobs.length) }, (_, i) => worker(i, next)));
console.log(`ok: ${jobs.length} quadros em ${out}`);
