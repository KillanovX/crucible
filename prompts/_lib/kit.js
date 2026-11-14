// Kit dos verificadores automáticos (prompts/<id>/verify.js). Sem dependências.
// Contrato: o servidor roda `node verify.js <workspace>` e lê a ÚLTIMA linha do stdout,
// um JSON { checks: [{ name, ok, detail }], metrics?: {...} }. Nada disto é enviado ao modelo.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const net = require('net');
const { spawn, execFile } = require('child_process');

function createKit() {
  const ws = path.resolve(process.argv[2] || '.');
  const checks = [];
  const metrics = {};
  const cleanups = [];
  const file = (rel) => path.join(ws, rel);
  const kit = {
    ws, file, metrics,
    exists: (rel) => fs.existsSync(file(rel)),
    read: (rel) => fs.readFileSync(file(rel)),
    text: (rel) => fs.readFileSync(file(rel), 'utf8').replace(/^﻿/, ''),
    json: (rel) => JSON.parse(kit.text(rel)),
    onCleanup: (fn) => cleanups.push(fn),
    // Cada check: lança erro = falhou (a mensagem vira o detalhe); retorna string = passou com detalhe.
    async check(name, fn) {
      try {
        const detail = await fn();
        checks.push({ name, ok: true, detail: typeof detail === 'string' ? detail : '' });
      } catch (e) {
        checks.push({ name, ok: false, detail: String(e?.message || e).slice(0, 400) });
      }
    },
    // Marca uma lista de checks como falhos de uma vez (ex.: arquivo de saída ausente).
    failAll(names, detail) { for (const name of names) checks.push({ name, ok: false, detail }); },
    async done() {
      for (const fn of cleanups.reverse()) { try { await fn(); } catch {} }
      // Sai depois de esvaziar o stdout e dar tempo ao fetch de fechar os sockets (no Windows, sair na hora derruba o libuv).
      process.stdout.write('\n' + JSON.stringify({ checks, metrics }) + '\n', () => setTimeout(() => process.exit(0), 300).unref());
      setTimeout(() => process.exit(0), 2000);
    },
  };
  return kit;
}

const assert = (cond, msg) => { if (!cond) throw new Error(msg); };
const near = (a, b, tol) => Math.abs(a - b) <= tol;
const fmt = (v) => (typeof v === 'string' ? JSON.stringify(v) : JSON.stringify(v ?? null)).slice(0, 120);
const eq = (got, want, what = 'valor') => assert(got === want, `${what}: esperado ${fmt(want)}, veio ${fmt(got)}`);

// ---------- CSV (RFC 4180) ----------
function parseCsv(text) {
  const rows = []; let row = [], cell = '', q = false;
  text = text.replace(/^﻿/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => !(r.length === 1 && r[0] === ''));
}

// ---------- PNG (8 bits; tons de cinza, RGB, paleta, com ou sem alfa) ----------
function decodePng(buf) {
  assert(buf.length > 8 && buf.slice(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])), 'não é um PNG válido (assinatura)');
  let pos = 8, width, height, depth, ctype, interlace, palette = null, trns = null;
  const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos), type = buf.toString('ascii', pos + 4, pos + 8), data = buf.slice(pos + 8, pos + 8 + len);
    if (type === 'IHDR') { width = data.readUInt32BE(0); height = data.readUInt32BE(4); depth = data[8]; ctype = data[9]; interlace = data[12]; }
    else if (type === 'PLTE') palette = data;
    else if (type === 'tRNS') trns = data;
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    pos += 12 + len;
  }
  assert(width && height, 'PNG sem IHDR');
  assert(depth === 8, `profundidade de ${depth} bits não suportada pelo verificador (use 8)`);
  assert(interlace === 0, 'PNG entrelaçado não suportado pelo verificador');
  const ch = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[ctype];
  assert(ch, `tipo de cor ${ctype} desconhecido`);
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * ch, out = Buffer.alloc(width * height * 4);
  let prev = Buffer.alloc(stride), p = 0;
  for (let y = 0; y < height; y++) {
    const f = raw[p++], line = Buffer.from(raw.slice(p, p + stride)); p += stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= ch ? line[x - ch] : 0, b = prev[x], c = x >= ch ? prev[x - ch] : 0;
      let v = line[x];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      line[x] = v & 255;
    }
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4, s = x * ch;
      if (ctype === 0) { out[o] = out[o + 1] = out[o + 2] = line[s]; out[o + 3] = 255; }
      else if (ctype === 4) { out[o] = out[o + 1] = out[o + 2] = line[s]; out[o + 3] = line[s + 1]; }
      else if (ctype === 2) { out[o] = line[s]; out[o + 1] = line[s + 1]; out[o + 2] = line[s + 2]; out[o + 3] = 255; }
      else if (ctype === 6) { line.copy(out, o, s, s + 4); }
      else { const i = line[s]; out[o] = palette[i * 3]; out[o + 1] = palette[i * 3 + 1]; out[o + 2] = palette[i * 3 + 2]; out[o + 3] = trns && i < trns.length ? trns[i] : 255; }
    }
    prev = line;
  }
  return { width, height, colorType: ctype, pixels: out, at: (x, y) => { const o = (y * width + x) * 4; return [out[o], out[o + 1], out[o + 2], out[o + 3]]; } };
}
// Gera PNG RGB 8 bits (usado pelos geradores de fixture e soluções de referência).
function encodePng(width, height, rgbAt) {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const l = Buffer.alloc(4); l.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) { const [r, g, b] = rgbAt(x, y); const o = y * (width * 3 + 1) + 1 + x * 3; raw[o] = r; raw[o + 1] = g; raw[o + 2] = b; }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

// ---------- vídeo (ffprobe/ffmpeg) ----------
const run = (cmd, args, opts = {}) => new Promise((resolve, reject) => {
  execFile(cmd, args, { maxBuffer: 256 * 1024 * 1024, windowsHide: true, encoding: opts.encoding || 'utf8', timeout: opts.timeout || 60000 }, (err, stdout, stderr) => {
    if (err) reject(new Error(`${cmd}: ${String(stderr || err.message).trim().split('\n').pop()}`)); else resolve(stdout);
  });
});
const hasCommand = (cmd) => new Promise((r) => execFile(process.platform === 'win32' ? 'where' : 'which', [cmd], { windowsHide: true }, (e) => r(!e)));
async function probe(fileAbs) {
  return JSON.parse(await run('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-count_frames', '-of', 'json', fileAbs], { timeout: 120000 }));
}
// Frame n (0-based) como RGB24 em resolução nativa.
async function frameAt(fileAbs, n, width, height) {
  const buf = await run('ffmpeg', ['-v', 'error', '-i', fileAbs, '-vf', `select=eq(n\\,${n})`, '-vsync', '0', '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { encoding: 'buffer' });
  assert(buf.length >= width * height * 3, `frame ${n} não encontrado`);
  return { at: (x, y) => { const o = (y * width + x) * 3; return [buf[o], buf[o + 1], buf[o + 2]]; } };
}
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const colorNear = (got, want, tol) => got.slice(0, 3).every((v, i) => Math.abs(v - want[i]) <= tol);
const rgbStr = (c) => '#' + c.slice(0, 3).map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase();

// ---------- HTTP / processos ----------
const freePort = () => new Promise((resolve, reject) => { const s = net.createServer(); s.unref(); s.on('error', reject); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });
function killTree(child) {
  if (!child || child.exitCode != null) return;
  if (process.platform === 'win32') execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], () => {});
  else child.kill('SIGKILL');
}
// Sobe `node <script>` no workspace com PORT definido e espera a porta abrir.
async function startNode(kit, script, { timeoutMs = 15000 } = {}) {
  const port = await freePort();
  const child = spawn(process.execPath, [script], { cwd: kit.ws, env: { ...process.env, PORT: String(port) }, windowsHide: true });
  let output = '';
  child.stdout.on('data', (c) => { output = (output + c).slice(-2000); });
  child.stderr.on('data', (c) => { output = (output + c).slice(-2000); });
  kit.onCleanup(() => killTree(child));
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if (child.exitCode != null) throw new Error(`o processo terminou (código ${child.exitCode}): ${output.trim().split('\n').slice(-3).join(' ')}`);
    const ok = await new Promise((r) => { const s = net.connect(port, '127.0.0.1', () => { s.end(); r(true); }); s.on('error', () => r(false)); });
    if (ok) return { port, base: `http://127.0.0.1:${port}`, child };
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`a porta ${port} não abriu em ${timeoutMs / 1000}s`);
}
async function http(base, method, url, body, { raw = false, headers = {} } = {}) {
  const init = { method, headers: { ...headers } };
  if (body !== undefined) { init.body = raw ? body : JSON.stringify(body); init.headers['Content-Type'] ||= 'application/json'; }
  const res = await fetch(base + url, { ...init, signal: AbortSignal.timeout(8000) });
  const text = await res.text();
  let json; try { json = text ? JSON.parse(text) : undefined; } catch { json = undefined; }
  return { status: res.status, headers: res.headers, text, json };
}

// ---------- navegador headless (Edge ou Chrome via CDP; precisa de Node 22+ por causa do WebSocket) ----------
function findBrowser() {
  const env = process.env.MM_BROWSER || process.env.CHROME_PATH;
  const pf = process.env.ProgramFiles || 'C:/Program Files', pf86 = process.env['ProgramFiles(x86)'] || 'C:/Program Files (x86)', local = process.env.LOCALAPPDATA || '';
  const list = [env,
    `${pf86}/Microsoft/Edge/Application/msedge.exe`, `${pf}/Microsoft/Edge/Application/msedge.exe`,
    `${pf}/Google/Chrome/Application/chrome.exe`, `${pf86}/Google/Chrome/Application/chrome.exe`, `${local}/Google/Chrome/Application/chrome.exe`,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge'];
  return list.find((p) => p && fs.existsSync(p)) || null;
}
async function openBrowser(kit, { width = 1280, height = 800 } = {}) {
  const exe = findBrowser();
  assert(exe, 'nenhum Edge ou Chrome encontrado (defina MM_BROWSER com o caminho do executável)');
  assert(typeof WebSocket === 'function', 'o verificador precisa de Node 22 ou mais novo (WebSocket)');
  const profile = fs.mkdtempSync(path.join(require('os').tmpdir(), 'mm-browser-'));
  const child = spawn(exe, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', `--window-size=${width},${height}`, 'about:blank'], { stdio: 'ignore', windowsHide: true });
  kit.onCleanup(async () => { killTree(child); await new Promise((r) => setTimeout(r, 400)); fs.rmSync(profile, { recursive: true, force: true }); });
  let port;
  for (let i = 0; i < 100 && !port; i++) {
    try { port = Number(fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]); } catch {}
    if (!port) await new Promise((r) => setTimeout(r, 100));
  }
  assert(port, 'o navegador não abriu a porta de depuração');
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = () => j(new Error('falha ao conectar no navegador')); });
  let id = 0; const pending = new Map(); const errors = [];
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  };
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  kit.onCleanup(() => ws.close());
  await send('Runtime.enable'); await send('Page.enable');
  const b = {
    errors,
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    async size(w, h) { await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 600 }); },
    async go(url) { await send('Page.navigate', { url }); await b.sleep(800); },
    async reload() { await send('Page.reload', {}); await b.sleep(800); },
    async eval(expression) {
      const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description?.split('\n')[0] || 'erro no navegador');
      return r.result?.result?.value;
    },
    // Tecla real (keydown/keyup), como um usuário digitando.
    async key(key) {
      const special = { ArrowUp: 38, ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39, Enter: 13, Escape: 27, ' ': 32 };
      const code = special[key] ? (key === ' ' ? 'Space' : key) : `Key${key.toUpperCase()}`;
      const vk = special[key] || key.toUpperCase().charCodeAt(0);
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: vk, ...(key.length === 1 ? { text: key } : {}) });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk });
      await b.sleep(30);
    },
  };
  await b.size(width, height);
  return b;
}

module.exports = { findBrowser, openBrowser, createKit, assert, near, eq, fmt, parseCsv, decodePng, encodePng, probe, frameAt, hasCommand, hex, colorNear, rgbStr, startNode, http, run, killTree };
