// Crucible — benchmark de modelos/CLIs lado a lado. Sem dependências: `node server.js`
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync, execFile, exec } = require('child_process');
const crypto = require('crypto');

const ROOT = __dirname;
const RUNS_DIR = path.join(ROOT, 'runs');
const DATA_DIR = path.join(ROOT, 'data');
const PUBLIC_DIR = path.join(ROOT, 'public');
const SKILLS_DIR = path.join(ROOT, 'skills');
const QUOTA_LOG = path.join(DATA_DIR, 'quota-log.jsonl');
const PRICING_CACHE = path.join(DATA_DIR, 'pricing-sync.json');
const PRICING_TTL_MS = 24 * 60 * 60 * 1000;
const PORT = Number(process.env.PORT) || 4317;
const RULE_FILES = ['CLAUDE.md', 'AGENTS.md', 'GEMINI.md'];
const HIDDEN_ROOT_DIRS = ['.claude', '.agents', '.codex', '.gemini'];
const IS_WIN = process.platform === 'win32';
const MODES = ['pure', 'skills', 'full'];
const ACTIVE = new Set(['queued', 'running']);

for (const d of [RUNS_DIR, DATA_DIR, SKILLS_DIR]) fs.mkdirSync(d, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.webp': 'image/webp', '.ico': 'image/x-icon', '.avif': 'image/avif',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mp3': 'audio/mpeg', '.wav': 'audio/wav',
  '.md': 'text/plain; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.log': 'text/plain; charset=utf-8',
  // CSV como texto: abre no iframe/aba em vez de baixar.
  '.csv': 'text/plain; charset=utf-8', '.tsv': 'text/plain; charset=utf-8', '.sql': 'text/plain; charset=utf-8', '.bmp': 'image/bmp', '.mov': 'video/quicktime',
};

const expandHome = (p) => p.replace(/^~(?=[\\/]|$)/, os.homedir());
const short = (s, n = 160) => { s = String(s ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n) + '…' : s; };
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));

// ---------- providers ----------
const dynamicModels = {};
const providerStats = {};
function cleanChildEnv() {
  const env = { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1' };
  for (const k of Object.keys(env)) if (k.startsWith('ANTIGRAVITY_')) delete env[k];
  return env;
}
const loadProviders = () => {
  const ps = readJson(path.join(ROOT, 'providers.json'));
  if (ps.antigravity && dynamicModels.antigravity?.length) {
    ps.antigravity = { ...ps.antigravity, models: dynamicModels.antigravity };
  }
  if (ps.opencode && !ps.opencode.models?.length && dynamicModels.opencode?.length) {
    ps.opencode = { ...ps.opencode, models: dynamicModels.opencode };
  }
  return ps;
};
const availability = {};
for (const [key, p] of Object.entries(loadProviders())) {
  execFile(IS_WIN ? 'where' : 'which', [p.command], { shell: IS_WIN }, (err) => {
    availability[key] = !err;
    if (!err && key === 'opencode') refreshOpenCodeCache();
    if (!err && key === 'antigravity') { refreshAgyQuota(); refreshAgyModels(); }
  });
}

let agyModelsInFlight = false;
let agyModelsAt = 0;
function refreshAgyModels() {
  if (agyModelsInFlight) return;
  agyModelsInFlight = true;
  exec('agy models', { timeout: 15000, windowsHide: true, env: cleanChildEnv() }, (err, stdout) => {
    agyModelsInFlight = false;
    if (err || !stdout) return;
    const list = [];
    const seen = new Set();
    for (const raw of stdout.split(/\r?\n/)) {
      const m = raw.trim().match(/^([a-z0-9._-]+)\t+(.+)$/i);
      if (!m || seen.has(m[1])) continue;
      seen.add(m[1]);
      list.push({ id: m[1], label: m[2].trim() });
    }
    if (list.length) { dynamicModels.antigravity = list; agyModelsAt = Date.now(); }
  });
}

let agyQuotaInFlight = false;
const agyQuotaWaiters = [];
function refreshAgyQuota(ctx = {}, onDone) {
  if (typeof onDone === 'function') agyQuotaWaiters.push(onDone);
  if (agyQuotaInFlight) return;
  agyQuotaInFlight = true;
  exec('agy -p "/quota" --output-format json', { timeout: 25000, windowsHide: true, env: cleanChildEnv() }, (err, stdout) => {
    agyQuotaInFlight = false;
    const waiters = agyQuotaWaiters.splice(0);
    if (err || !stdout) return;
    let data;
    try { data = JSON.parse(stdout)?.command?.data; } catch { return; }
    if (!data?.groups) return;
    const pools = {};
    const groups = [];
    for (const g of data.groups) {
      const buckets = [];
      for (const b of g.buckets || []) {
        const ms = b.reset_time ? Date.parse(b.reset_time) : NaN;
        const resetsAt = Number.isFinite(ms) && ms > 0 ? Math.floor(ms / 1000) : null;
        const item = { id: b.id, name: b.name, window: b.window, remaining_fraction: b.remaining_fraction, reset_time: b.reset_time, resetsAt };
        if (b.id) pools[b.id] = item;
        buckets.push(item);
      }
      groups.push({ name: g.name, description: g.description || '', buckets });
    }
    if (Object.keys(pools).length) {
      const entry = { at: new Date().toISOString(), pools, groups };
      recordQuota('antigravity', entry, ctx);
      for (const cb of waiters) { try { cb(entry); } catch {} }
    }
  });
}

function refreshOpenCodeCache() {
  exec('opencode stats --days 7 --json', { timeout: 5000, windowsHide: true }, (err, stdout) => {
    if (err || !stdout) return;
    try { providerStats.opencode = JSON.parse(stdout); } catch {}
  });
  exec('opencode models', { timeout: 8000, windowsHide: true }, (err, stdout) => {
    if (err || !stdout) return;
    const seen = new Set();
    const list = [];
    for (const raw of stdout.split(/\r?\n/)) {
      const id = raw.trim();
      if (!/^[a-z0-9._-]+\/[a-z0-9._:@#-]+$/i.test(id) || seen.has(id)) continue;
      seen.add(id);
      list.push({ id, label: id });
      if (list.length >= 60) break;
    }
    if (list.length) dynamicModels.opencode = list;
  });
}

function listClaudePlugins() {
  const installedPath = path.join(os.homedir(), '.claude', 'plugins', 'installed_plugins.json');
  const settingsPath = path.join(os.homedir(), '.claude', 'settings.json');
  let installed = {};
  try { installed = readJson(installedPath).plugins || {}; } catch { return []; }
  let enabledMap = {};
  try { enabledMap = readJson(settingsPath).enabledPlugins || {}; } catch {}
  const out = [];
  for (const [id, entries] of Object.entries(installed)) {
    const entry = Array.isArray(entries) ? entries[0] : entries;
    if (!entry?.installPath || !fs.existsSync(entry.installPath)) continue;
    const [name, marketplace = ''] = id.split('@');
    out.push({ id, name, marketplace, version: entry.version || '', installPath: entry.installPath, enabled: enabledMap[id] !== false });
  }
  return out;
}

function cliVersion(p) {
  return new Promise((resolve) => {
    exec(`${p.command} --version`, { timeout: 15000, windowsHide: true }, (err, stdout, stderr) => {
      resolve(((stdout || '') + (stderr || '')).split(/\r?\n/).find((l) => /\d+\.\d+/.test(l))?.trim() || (err ? 'desconhecida' : (stdout || '').trim()));
    });
  });
}

function buildArgs(p, inst, prompt, permissions, runDir = '') {
  const fill = (s) => s.replaceAll('{model}', inst.model || '').replaceAll('{effort}', inst.effort || '').replaceAll('{prompt}', prompt);
  const opts = inst.options || {};
  const extra = [];
  if (inst.provider === 'claude') {
    const settingsObj = {};
    if (opts.fast) settingsObj.fastMode = true;
    const allPlugins = listClaudePlugins();
    const selectedPlugins = Array.isArray(inst.plugins) ? inst.plugins : [];
    // Desativa explicitamente qualquer plugin instalado não escolhido nesta instância (inclui presets/padrões globais).
    if (allPlugins.length) {
      settingsObj.enabledPlugins = Object.fromEntries(allPlugins.map((pl) => [pl.id, selectedPlugins.includes(pl.id)]));
    }
    if (Object.keys(settingsObj).length) extra.push('--settings', JSON.stringify(settingsObj));
    if (inst.mode !== 'full' && selectedPlugins.length) {
      const byId = new Map(allPlugins.map((pl) => [pl.id, pl]));
      for (const pid of selectedPlugins) { const pl = byId.get(pid); if (pl) extra.push('--plugin-dir', pl.installPath); }
    }
  } else if (inst.provider === 'antigravity') {
    if (opts.sandbox) extra.push('--sandbox');
  } else if (inst.provider === 'opencode') {
    if (opts.thinking) extra.push('--thinking');
    if (opts.agent && /^[a-zA-Z0-9._-]{1,40}$/.test(opts.agent)) extra.push('--agent', opts.agent);
    if (p.promptVia === 'file-or-arg' && runDir) {
      extra.push('-f', path.join(runDir, 'prompt.md'), 'Execute todas as instrucoes descritas no arquivo prompt.md anexado.');
    }
  }

  const permArgs = opts.plan
    ? (inst.provider === 'claude' ? ['--permission-mode', 'plan'] : inst.provider === 'antigravity' ? ['--mode', 'plan'] : (p.permissionArgs?.[permissions] || []))
    : (p.permissionArgs?.[permissions] || []);

  const out = [];
  let placedExtra = false;
  const hasExplicitPlugins = inst.provider === 'claude' && Array.isArray(inst.plugins) && inst.plugins.length > 0;
  for (const a of p.args) {
    if (a === '{modelArgs}') { if (inst.model) out.push(...(p.modelArgs || []).map(fill)); }
    else if (a === '{effortArgs}') { if (inst.effort) out.push(...(p.effortArgs || []).map(fill)); }
    else if (a === '{permissionArgs}') out.push(...permArgs.map(fill));
    else if (a === '{modeArgs}') {
      const mArgs = (p.modeArgs?.[inst.mode] || []).filter((x) => !(hasExplicitPlugins && inst.mode === 'pure' && x === '--disable-slash-commands'));
      out.push(...mArgs.map(fill));
    }
    else if (a === '{extraArgs}') { out.push(...extra); placedExtra = true; }
    else out.push(fill(a));
  }
  if (!placedExtra && extra.length) out.push(...extra);
  return out;
}

function diagnostics() {
  const out = {};
  for (const [key, p] of Object.entries(loadProviders())) {
    out[key] = (p.globalContext || []).map((g) => ({ ...g, exists: fs.existsSync(expandHome(g.path)) }));
  }
  return out;
}

// ---------- preços ----------
let remotePricing = (() => { try { return readJson(PRICING_CACHE); } catch { return { syncedAt: null, source: 'openrouter', models: {} }; } })();
let pricingSyncPromise = null;
const roundPrice = (v) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? Math.round(n * 1e10) / 1e4 : null; };
async function refreshRemotePricing({ force = false } = {}) {
  const age = remotePricing.syncedAt ? Date.now() - new Date(remotePricing.syncedAt).getTime() : Infinity;
  if (!force && age < PRICING_TTL_MS && Object.keys(remotePricing.models || {}).length) {
    return { ok: true, cached: true, syncedAt: remotePricing.syncedAt, count: Object.keys(remotePricing.models).length };
  }
  if (pricingSyncPromise) return pricingSyncPromise;
  pricingSyncPromise = (async () => {
    const r = await fetch('https://openrouter.ai/api/v1/models', { signal: AbortSignal.timeout(10000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const data = await r.json();
    const models = {};
    for (const m of data.data || []) {
      if (!m?.id || m.id.includes(':')) continue;
      const input = roundPrice(m.pricing?.prompt);
      const output = roundPrice(m.pricing?.completion);
      if (input == null || output == null || (input === 0 && output === 0)) continue;
      const cacheRead = roundPrice(m.pricing?.input_cache_read);
      const entry = { input, output, ...(cacheRead != null ? { cacheRead } : {}), _fonte: 'sincronizado automaticamente (OpenRouter)' };
      const shortId = m.id.split('/').pop();
      models[m.id] = entry;
      if (!models[shortId]) models[shortId] = entry;
      const dashed = shortId.replace(/\./g, '-');
      if (!models[dashed]) models[dashed] = entry;
    }
    const next = { syncedAt: new Date().toISOString(), source: 'openrouter', models };
    const tmp = `${PRICING_CACHE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(next));
    fs.renameSync(tmp, PRICING_CACHE);
    remotePricing = next;
    return { ok: true, cached: false, syncedAt: next.syncedAt, count: Object.keys(models).length };
  })();
  try { return await pricingSyncPromise; } finally { pricingSyncPromise = null; }
}
function loadPricing() {
  let local = { models: {} };
  try { local = readJson(path.join(ROOT, 'pricing.json')); } catch {}
  return {
    ...local,
    models: { ...(remotePricing.models || {}), ...(local.models || {}) },
    sync: { syncedAt: remotePricing.syncedAt || null, source: remotePricing.source || 'openrouter', count: Object.keys(remotePricing.models || {}).length },
  };
}
function priceFor(pricing, modelId, when = new Date()) {
  if (!modelId) return null;
  const m = pricing.models || {};
  const base = modelId.replace(/-(minimal|low|medium|high|xhigh|max)$/, '');
  const entry = m[modelId] !== undefined ? m[modelId] : m[base] ?? null;
  if (!entry || !Array.isArray(entry.changes)) return entry;
  // Preço com vigência: aplica a última mudança cuja data já chegou.
  const day = new Date(when).toISOString().slice(0, 10);
  const active = entry.changes.filter((c) => c.from && c.from <= day).sort((a, b) => a.from.localeCompare(b.from)).pop();
  return active ? { ...entry, ...active } : entry;
}
function estimateCost(modelId, u, when) {
  const pricing = loadPricing();
  const p = priceFor(pricing, modelId, when || new Date());
  if (!p || p.input == null || p.output == null) return null;
  const cr = p.cacheRead ?? p.input * 0.1;
  const m5 = pricing.cacheWrite5mMultiplier ?? 1.25, m1 = pricing.cacheWrite1hMultiplier ?? 2;
  return (u.input * p.input + u.cacheRead * cr + u.cacheWrite5m * p.input * m5 + u.cacheWrite1h * p.input * m1 + (u.output + u.thinking) * p.output) / 1e6;
}

// ---------- cota ----------
const latestQuota = {}; // provider -> leitura mais recente
try {
  for (const line of fs.readFileSync(QUOTA_LOG, 'utf8').split('\n').filter(Boolean)) {
    const q = JSON.parse(line); latestQuota[q.provider] = q;
  }
} catch {}
function recordQuota(provider, quota, ctx) {
  const entry = { provider, ...quota, ...ctx };
  latestQuota[provider] = entry;
  fs.appendFileSync(QUOTA_LOG, JSON.stringify(entry) + '\n');
  broadcast({ type: 'quota', provider, quota: entry });
}
function parseClaudeRateLimit(info) {
  const windows = {};
  for (const [k, w] of Object.entries(info.unifiedWindows || {})) windows[k] = { utilization: w.utilization, resetsAt: w.resetsAt, status: w.status };
  if (!Object.keys(windows).length && info.rateLimitType) windows[info.rateLimitType] = { utilization: info.utilization, resetsAt: info.resetsAt, status: info.status };
  return { at: new Date().toISOString(), status: info.status, windows };
}

// ---------- tipos de benchmark ----------
// O tipo decide o que aparece primeiro na miniatura e no preview. "report" = resultado da verificação automática.
const TYPES = {
  web: { label: 'Página ou componente', preview: ['html', 'image', 'video'] },
  backend: { label: 'Backend', preview: ['report', 'html', 'text'] },
  data: { label: 'Dados', preview: ['image', 'table', 'data', 'text', 'html'] },
  calc: { label: 'Cálculo', preview: ['report', 'data', 'text'] },
  image: { label: 'Imagem', preview: ['image', 'html'] },
  video: { label: 'Vídeo', preview: ['video', 'image', 'html'] },
  repo: { label: 'Código existente', preview: ['report', 'text'] },
  sql: { label: 'SQL', preview: ['report', 'text'] },
};
const AUTO_PREVIEW = ['html', 'video', 'image', 'table', 'data', 'text'];
const OUTPUT_KIND = {
  html: /\.html?$/i, image: /\.(png|jpe?g|gif|webp|svg|avif|bmp)$/i, video: /\.(mp4|webm|mov)$/i,
  table: /\.(csv|tsv)$/i, data: /\.json$/i, text: /\.(md|txt|sql)$/i,
};
const outputKind = (name) => Object.keys(OUTPUT_KIND).find((k) => OUTPUT_KIND[k].test(name)) || null;

// Ferramentas externas exigidas por algum prompt (frontmatter "requires: ffmpeg, python").
const toolAvailability = {};
function checkTool(cmd) {
  if (cmd in toolAvailability) return;
  // "browser": Edge ou Chrome, que costumam não estar no PATH. Mesma busca que os verificadores usam.
  if (cmd === 'browser') { try { toolAvailability[cmd] = !!require('./prompts/_lib/kit').findBrowser(); } catch { toolAvailability[cmd] = false; } return; }
  toolAvailability[cmd] = null;
  execFile(IS_WIN ? 'where' : 'which', [cmd], { shell: IS_WIN, windowsHide: true }, (err) => { toolAvailability[cmd] = !err; });
}

// ---------- biblioteca de prompts ----------
// prompts/<id>.md: frontmatter (title, category, type, difficulty, requires) + texto do prompt + "=== CHECKLIST ===" + itens "- ...".
// O checklist NUNCA é enviado ao modelo: serve só para avaliação.
// prompts/<id>/ (opcional): fixtures/ = arquivos de entrada copiados para cada workspace;
// verify.js = verificação automática rodada ao fim de cada instância (nunca copiado para o workspace).
const PROMPTS_DIR = path.join(ROOT, 'prompts');
const VERIFY_DIR = path.join(DATA_DIR, 'verify'); // cópia do verificador por benchmark: o resultado não muda se o prompt for editado depois
fs.mkdirSync(PROMPTS_DIR, { recursive: true });
fs.mkdirSync(VERIFY_DIR, { recursive: true });
function walkRel(dir) {
  const out = [];
  const walk = (d, rel) => { let es; try { es = fs.readdirSync(d, { withFileTypes: true }); } catch { return; } for (const e of es) e.isDirectory() ? walk(path.join(d, e.name), rel + e.name + '/') : out.push(rel + e.name); };
  walk(dir, '');
  return out;
}
function loadPrompts() {
  const out = [];
  for (const f of fs.readdirSync(PROMPTS_DIR).filter((x) => x.endsWith('.md')).sort()) {
    const txt = fs.readFileSync(path.join(PROMPTS_DIR, f), 'utf8').replace(/\r\n/g, '\n');
    const meta = {};
    let body = txt;
    const fm = txt.match(/^---\n([\s\S]*?)\n---\n/);
    if (fm) {
      for (const line of fm[1].split('\n')) { const m = line.match(/^(\w+):\s*(.*)$/); if (m) meta[m[1]] = m[2].trim(); }
      body = txt.slice(fm[0].length);
    }
    const [promptPart, checkPart = ''] = body.split(/^=== CHECKLIST ===$/m);
    const id = f.replace(/\.md$/, '');
    const extra = path.join(PROMPTS_DIR, id);
    const requires = (meta.requires || '').split(/[,\s]+/).filter(Boolean);
    requires.forEach(checkTool);
    out.push({
      id, title: meta.title || f, category: meta.category || '', difficulty: meta.difficulty || '',
      type: TYPES[meta.type] ? meta.type : 'web', requires,
      fixtures: walkRel(path.join(extra, 'fixtures')), verify: fs.existsSync(path.join(extra, 'verify.js')),
      prompt: promptPart.trim(), checklist: checkPart.split('\n').filter((l) => /^\s*-\s+/.test(l)).map((l) => l.replace(/^\s*-\s+/, '').trim()),
    });
  }
  return out;
}
loadPrompts(); // dispara a checagem das ferramentas exigidas

// Copia o prompt (verificador, gabarito, fixtures) e o kit para data/verify/<run>/, uma vez por benchmark.
function snapshotPrompt(runId, promptId) {
  const src = path.join(PROMPTS_DIR, promptId);
  if (!fs.existsSync(src)) return;
  const dst = path.join(VERIFY_DIR, runId);
  fs.cpSync(src, path.join(dst, promptId), { recursive: true });
  const lib = path.join(PROMPTS_DIR, '_lib');
  if (fs.existsSync(lib)) fs.cpSync(lib, path.join(dst, '_lib'), { recursive: true });
}
const promptSnapshot = (run) => (run.promptRef ? path.join(VERIFY_DIR, run.id, run.promptRef.id) : null);
function installFixtures(run, dir) {
  const src = promptSnapshot(run) && path.join(promptSnapshot(run), 'fixtures');
  if (src && fs.existsSync(src)) fs.cpSync(src, dir, { recursive: true });
}

// ---------- skills ----------
function skillSources() {
  return [
    { source: 'crucible', dir: SKILLS_DIR },
    { source: '~/.agents/skills', dir: path.join(os.homedir(), '.agents', 'skills') },
    { source: '~/.claude/skills', dir: path.join(os.homedir(), '.claude', 'skills') },
    { source: '~/.gemini/skills', dir: path.join(os.homedir(), '.gemini', 'skills') },
  ];
}
function listSkills() {
  const out = [];
  for (const { source, dir } of skillSources()) {
    let entries; try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      if (!e.isDirectory()) continue;
      const skillMd = path.join(dir, e.name, 'SKILL.md');
      if (!fs.existsSync(skillMd)) continue;
      const desc = (fs.readFileSync(skillMd, 'utf8').match(/^description:\s*(.+)$/m) || [])[1] || '';
      out.push({ id: `${source}::${e.name}`, name: e.name, source, description: desc.replace(/^["']|["']$/g, '').slice(0, 200) });
    }
  }
  return out;
}
function resolveSkill(id) {
  let [source, name] = id.split('::');
  if (source === 'modelmark') source = 'crucible'; // id usado antes da troca de nome
  const src = skillSources().find((s) => s.source === source);
  if (!src || !name || name.includes('..') || /[\\/]/.test(name)) return null;
  const dir = path.join(src.dir, name);
  return fs.existsSync(path.join(dir, 'SKILL.md')) ? { name, dir } : null;
}

// ---------- estado dos benchmarks ----------
const procs = new Map(); // `${runId}/${instId}` -> child
const probes = new Set(); // sondas de cota em andamento
// Encerra o processo e toda a árvore de filhos (CR-06). Fora do Windows os filhos nascem em grupo próprio (detached), então -pid atinge o grupo.
// soft (só fora do Windows, usado ao cancelar): SIGTERM no grupo e SIGKILL 3 s depois se ainda estiver vivo, para o CLI ter chance de gravar o resultado.
function killTree(child, sync = false, soft = false) {
  const pid = child && child.pid;
  if (!pid) return;
  try {
    if (IS_WIN) {
      if (sync) spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true, timeout: 8000 });
      else execFile('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true }, () => {});
    } else if (soft) {
      const send = (sig) => { try { process.kill(-pid, sig); } catch { process.kill(pid, sig); } };
      send('SIGTERM');
      setTimeout(() => { if (child.exitCode === null && child.signalCode === null) { try { send('SIGKILL'); } catch {} } }, 3000).unref();
    } else { try { process.kill(-pid, 'SIGKILL'); } catch { process.kill(pid, 'SIGKILL'); } }
  } catch {}
}
const clients = new Set();
function broadcast(evt) {
  const data = `data: ${JSON.stringify(evt)}\n\n`;
  for (const res of clients) res.write(data);
}
// Ids de benchmark/instância viram nome de pasta: só caracteres seguros, nunca `.`/`..` nem separadores (CR-03).
const SAFE_ID = /^[A-Za-z0-9._-]+$/;
const validId = (s) => typeof s === 'string' && SAFE_ID.test(s) && s !== '.' && s !== '..';
const runFile = (runId) => path.join(RUNS_DIR, runId, 'run.json');
function readRun(runId) {
  if (!validId(runId)) return null;
  try {
    const r = readJson(runFile(runId));
    if (!r || r.id !== runId) return null;
    for (const inst of r.instances || []) {
      if (inst.provider === 'claude' && inst.loadedContext && inst.isolationVerified) {
        inst.leaks = computeClaudeLeaks(inst, inst.loadedContext);
        inst.isolation = inst.mode === 'full' ? 'none' : inst.leaks.length ? 'partial' : 'strict';
      }
    }
    return r;
  } catch { return null; }
}
const runCache = new Map();
function getRun(runId) {
  if (!validId(runId)) return null;
  if (!runCache.has(runId)) { const r = readRun(runId); if (!r) return null; runCache.set(runId, r); }
  return runCache.get(runId);
}
// Gravação atômica: escreve num temporário ao lado e renomeia por cima.
// Se o processo morrer no meio, o arquivo antigo continua inteiro (o rename é atômico no mesmo disco).
const sleepSync = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
function writeFileAtomic(file, data) {
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, data);
  for (let attempt = 0; ; attempt++) {
    try { fs.renameSync(tmp, file); return; } catch (e) {
      // No Windows, antivírus/indexador podem segurar o arquivo por alguns ms.
      if (attempt >= 6 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) { fs.rmSync(tmp, { force: true }); throw e; }
      sleepSync(25 * (attempt + 1));
    }
  }
}
function saveRun(run) {
  if (!validId(run.id)) throw new Error('id de benchmark inválido');
  runCache.set(run.id, run); writeFileAtomic(runFile(run.id), JSON.stringify(run, null, 2));
}
const allRuns = () => fs.readdirSync(RUNS_DIR).map(getRun).filter(Boolean).sort((a, b) => b.createdAt.localeCompare(a.createdAt));

// Roda só depois que a porta abriu (listen): se já existe outro servidor na porta, não podemos marcar como interrompidas as instâncias dele.
function recoverAfterRestart() {
for (const id of fs.readdirSync(RUNS_DIR)) {
  // Temporários que sobraram de uma queda anterior.
  try { for (const f of fs.readdirSync(path.join(RUNS_DIR, id))) if (f.endsWith('.tmp')) fs.rmSync(path.join(RUNS_DIR, id, f), { force: true }); } catch {}
  const run = readRun(id);
  if (!run) continue;
  let changed = false;
  for (const i of run.instances) {
    if (ACTIVE.has(i.status)) { i.status = 'interrupted'; changed = true; }
    if (i.verify?.status === 'running') { i.verify = { status: 'error', at: new Date().toISOString(), error: 'Verificação interrompida: o servidor reiniciou. Use Verificar de novo.' }; changed = true; }
  }
  if (changed) saveRun(run);
}
}

const slug = (s, n = 40) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9.]+/g, '-').replace(/^-+|-+$/g, '').slice(0, n) || 'x';

const SKIP_DIRS = new Set(['node_modules', '.git', '.next', '.cache', ...HIDDEN_ROOT_DIRS]);
function findEntry(dir) {
  const htmls = [];
  const walk = (d, rel, depth) => {
    if (depth > 4) return;
    let entries; try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) walk(path.join(d, e.name), rel + e.name + '/', depth + 1); }
      else if (/\.html?$/i.test(e.name)) htmls.push({ rel: rel + e.name, depth, index: /^index\.html?$/i.test(e.name) });
    }
  };
  walk(dir, '', 0);
  htmls.sort((a, b) => (b.index - a.index) || (a.depth - b.depth));
  return htmls[0]?.rel || null;
}
// Saídas visualizáveis do workspace, sem os arquivos de entrada (fixtures). Ordem: raiz primeiro, index.html primeiro, depois nome.
function findOutputs(dir, exclude = []) {
  const skip = new Set(exclude);
  const out = [];
  const walk = (d, rel, depth) => {
    if (depth > 4 || out.length > 400) return;
    let entries; try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) walk(path.join(d, e.name), rel + e.name + '/', depth + 1); continue; }
      const p = rel + e.name;
      if (skip.has(p) || (rel === '' && RULE_FILES.includes(e.name))) continue;
      const kind = outputKind(e.name);
      if (kind) { let size = 0; try { size = fs.statSync(path.join(d, e.name)).size; } catch {} out.push({ path: p, kind, size, depth }); }
    }
  };
  walk(dir, '', 0);
  out.sort((a, b) => (a.depth - b.depth) || (/^index\.html?$/i.test(b.path) - /^index\.html?$/i.test(a.path)) || a.path.localeCompare(b.path));
  return out.slice(0, 40).map(({ depth, ...o }) => o);
}
function pickPreview(run, inst) {
  const order = run.promptRef ? TYPES[run.promptRef.type || 'web'].preview : AUTO_PREVIEW;
  for (const kind of order) {
    if (kind === 'report') { if (inst.verify?.status === 'done') return { kind: 'report', path: null }; continue; }
    const o = (inst.outputs || []).find((x) => x.kind === kind && x.size > 0);
    if (o) return { kind, path: o.path };
  }
  return null;
}
// Recalcula saídas, entry (HTML) e preview depois que a instância termina ou é verificada.
function outputsPatch(run, inst) {
  const dir = path.join(RUNS_DIR, run.id, inst.id);
  const fixtures = run.promptRef?.fixtures || [];
  const outputs = findOutputs(dir, fixtures);
  const fx = new Set(fixtures);
  const patch = { outputs, entry: findEntry(dir), fileCount: listFiles(dir).filter((f) => !fx.has(f.path)).length };
  patch.preview = pickPreview(run, { ...inst, ...patch });
  return patch;
}
function listFiles(dir) {
  const out = [];
  const walk = (d, rel) => {
    let entries; try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (e.name === 'node_modules' || e.name === '.git') continue;
      if (rel === '' && (RULE_FILES.includes(e.name) || HIDDEN_ROOT_DIRS.includes(e.name))) continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p, rel + e.name + '/');
      else out.push({ path: rel + e.name, size: fs.statSync(p).size });
    }
  };
  walk(dir, '');
  return out;
}
function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

async function createRun({ prompt, rules, instances, settings, promptId }) {
  const lib = promptId ? loadPrompts().find((x) => x.id === promptId) : null;
  const promptRef = lib ? {
    id: lib.id, title: lib.title, category: lib.category, checklist: lib.checklist, modified: lib.prompt.trim() !== prompt.trim(),
    type: lib.type, verify: lib.verify, fixtures: lib.fixtures, requires: lib.requires,
  } : null;
  const providers = loadProviders();
  const now = new Date();
  const stamp = now.toISOString().slice(0, 16).replace('T', '_').replace(':', '');
  let id = `${stamp}-${slug(prompt, 30)}`;
  for (let n = 2; fs.existsSync(path.join(RUNS_DIR, id)); n++) id = `${stamp}-${slug(prompt, 30)}-${n}`;
  const runDir = path.join(RUNS_DIR, id);
  fs.mkdirSync(path.join(runDir, 'logs'), { recursive: true });
  fs.writeFileSync(path.join(runDir, 'prompt.md'), prompt);
  fs.writeFileSync(path.join(runDir, 'rules.md'), rules);

  const s = {
    permissions: settings?.permissions === 'edits' ? 'edits' : 'full',
    timeoutMin: Math.max(1, Math.min(240, Number(settings?.timeoutMin) || 20)),
    schedule: settings?.schedule === 'sequential' ? 'sequential' : 'parallel',
    measureQuota: settings?.measureQuota !== false,
    repeats: Math.max(1, Math.min(10, Math.round(Number(settings?.repeats)) || 1)),
  };

  const versions = {};
  for (const key of new Set(instances.map((i) => i.provider))) {
    if (!providers[key]) throw new Error(`Provider desconhecido: ${key}`);
    versions[key] = await cliVersion(providers[key]);
  }

  const installedPluginIds = new Set(listClaudePlugins().map((pl) => pl.id));
  const used = new Set();
  // Repetições: cada instância vira N execuções independentes (pasta própria), ligadas por `group`.
  const expanded = instances.flatMap((i, gi) => Array.from({ length: s.repeats }, (_, k) => ({ ...i, gi, rep: k + 1 })));
  const usedGroups = new Set(), groupById = new Map();
  const built = expanded.map((i) => {
    const p = providers[i.provider];
    const mode = MODES.includes(i.mode) ? i.mode : 'pure';
    const skills = mode === 'skills' ? (i.skills || []).filter((x) => resolveSkill(x)) : [];
    const rawOpts = i.options && typeof i.options === 'object' ? i.options : {};
    const options = {
      ...(rawOpts.fast ? { fast: true } : {}),
      ...(rawOpts.plan ? { plan: true } : {}),
      ...(rawOpts.sandbox ? { sandbox: true } : {}),
      ...(rawOpts.thinking ? { thinking: true } : {}),
      ...(typeof rawOpts.agent === 'string' && /^[a-zA-Z0-9._-]{1,40}$/.test(rawOpts.agent.trim()) ? { agent: rawOpts.agent.trim() } : {}),
    };
    const plugins = i.provider === 'claude'
      ? (Array.isArray(i.plugins) ? i.plugins.filter((pid) => installedPluginIds.has(pid)) : [])
      : null;
    const optTag = ['fast', 'plan', 'sandbox', 'thinking'].filter((k) => options[k]).join('-');
    const skTag = skills.map((x) => x.split('::')[1]).join('+');
    const plTag = (plugins || []).map((x) => x.split('@')[0]).join('+');
    const modeTag = mode === 'skills'
      ? `skills-${skTag || (plTag ? 'plugins-' + plTag : 'empty')}`
      : (plTag ? `${mode}-plugins-${plTag}` : mode);
    let iid = slug(`${i.provider}--${i.model || 'default'}--${i.effort || 'default'}--${modeTag}${optTag ? '--' + optTag : ''}`, 90);
    const base = iid;
    // `group` identifica a configuração (mesmo modelo/esforço/modo/skills); as repetições dividem o mesmo group.
    if (!groupById.has(i.gi)) { let g = base; for (let n = 2; usedGroups.has(g); n++) g = `${base}-${n}`; usedGroups.add(g); groupById.set(i.gi, g); }
    const group = groupById.get(i.gi);
    iid = s.repeats > 1 ? `${group}-r${i.rep}` : group;
    used.add(iid);
    const modelLabel = p.models?.find((m) => m.id === i.model)?.label || i.model || 'default';
    return {
      id: iid, group, rep: i.rep, repTotal: s.repeats, provider: i.provider, providerLabel: p.label, model: i.model || '', modelLabel, effort: i.effort || '',
      mode, skills, options, ...(plugins !== null ? { plugins } : {}),
      isolation: mode === 'full' ? 'none' : (p.isolation?.[mode] || 'partial'), isolationVerified: false, leaks: [],
      cliVersion: versions[i.provider], status: 'queued',
      ...(p.billing ? { billing: p.billing } : {}), // agy: cota de assinatura, não cobrança por token
    };
  });
  shuffle(built).forEach((inst, idx) => { inst.blindLabel = `Modelo ${String.fromCharCode(65 + idx)}`; inst.blindOrder = idx; });

  const run = { id, prompt, rules, settings: s, createdAt: now.toISOString(), instances: built, quota: {}, promptRef };
  if (promptRef) snapshotPrompt(id, promptRef.id);
  for (const inst of run.instances) {
    const dir = path.join(runDir, inst.id);
    fs.mkdirSync(dir, { recursive: true });
    installFixtures(run, dir); // antes das regras: uma fixture nunca sobrescreve CLAUDE.md/AGENTS.md/GEMINI.md
    for (const f of RULE_FILES) fs.writeFileSync(path.join(dir, f), rules);
    installSkills(inst, providers[inst.provider], dir);
  }
  const hasAgy = run.instances.some((i) => i.provider === 'antigravity');
  if (hasAgy) {
    const cached = latestQuota.antigravity;
    const fresh = cached?.at && (Date.now() - new Date(cached.at).getTime() < 60000);
    if (fresh) run.agyQuota = { start: cached, end: null };
    refreshAgyQuota({ runId: run.id, phase: 'start' }, (q) => {
      if (!run.agyQuota?.start && !run.finishedAt) updateRun(run, { agyQuota: { start: q, end: run.agyQuota?.end || null } });
    });
  }
  saveRun(run);
  scheduleRun(run);
  return run;
}

function installSkills(inst, p, dir) {
  if (inst.mode !== 'skills' || !inst.skills.length) return;
  const target = path.join(dir, p.skillDir || '.agents/skills');
  for (const sid of inst.skills) {
    const sk = resolveSkill(sid);
    if (sk) fs.cpSync(sk.dir, path.join(target, sk.name), { recursive: true });
  }
}

function scheduleRun(run) {
  const providers = loadProviders();
  if (run.settings.schedule === 'parallel') {
    for (const inst of run.instances) startInstance(run, inst, providers[inst.provider]);
    return;
  }
  // Sequencial: na ordem cega (aleatória), para ninguém ter vantagem sistemática de ir primeiro.
  const queue = [...run.instances].sort((a, b) => a.blindOrder - b.blindOrder);
  const next = () => {
    const inst = queue.shift();
    if (!inst) return;
    if (inst.status !== 'queued') return next();
    startInstance(run, inst, providers[inst.provider], next);
  };
  next();
}

function updateInst(run, inst, patch) {
  Object.assign(inst, patch);
  saveRun(run);
  broadcast({ type: 'instance', runId: run.id, instance: inst });
}
function updateRun(run, patch) {
  Object.assign(run, patch);
  saveRun(run);
  broadcast({ type: 'run', runId: run.id, quota: run.quota, agyQuota: run.agyQuota, probe: run.probe });
}

// Soma o uso de tokens por chamada (id) e publica ao vivo, no máximo 1x por segundo.
function makeTracker(run, inst) {
  const calls = new Map();
  let timer = null;
  const ZERO = { input: 0, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0, output: 0, thinking: 0 };
  const publish = () => {
    timer = null;
    const u = { ...ZERO, calls: 0 };
    for (const [id, c] of calls) { for (const k of Object.keys(ZERO)) u[k] += c[k] || 0; if (id !== '_total') u.calls++; }
    if (calls.has('_total')) u.calls = inst.usage?.calls || u.calls;
    updateInst(run, inst, {
      usage: u,
      tokensIn: u.input + u.cacheRead + u.cacheWrite5m + u.cacheWrite1h,
      tokensOut: u.output + u.thinking,
      costEstimate: estimateCost(inst.model, u, inst.startedAt),
    });
  };
  return {
    set(id, part) {
      const prev = calls.get(id) || {};
      const merged = { ...prev };
      for (const [k, v] of Object.entries(part)) merged[k] = Math.max(prev[k] || 0, v || 0);
      calls.set(id, merged);
      if (!timer) timer = setTimeout(publish, 1000);
    },
    totals(part) { const n = calls.size; calls.clear(); calls.set('_total', { ...ZERO, ...part }); inst.usage = { ...(inst.usage || {}), calls: n }; clearTimeout(timer); publish(); },
    flush() { if (timer) { clearTimeout(timer); publish(); } },
  };
}

function startInstance(run, inst, p, onDone = () => {}) {
  const dir = path.join(RUNS_DIR, run.id, inst.id);
  const logPath = path.join(RUNS_DIR, run.id, 'logs', `${inst.id}.log`);
  const rawPath = path.join(RUNS_DIR, run.id, 'logs', `${inst.id}.raw.log`);
  const log = fs.createWriteStream(logPath, { flags: 'a' });
  const raw = fs.createWriteStream(rawPath, { flags: 'a' });
  const runDir = path.join(RUNS_DIR, run.id);
  const args = buildArgs(p, inst, run.prompt, run.settings.permissions, runDir);
  const writeLog = (line) => {
    line = String(line).replace(/\s+$/, '');
    if (!line) return;
    log.write(line + '\n');
    broadcast({ type: 'log', runId: run.id, instanceId: inst.id, line });
  };
  const shownCmd = `${p.command} ${args.map((a) => (a.includes(run.prompt) ? a.replace(run.prompt, '<prompt>') : a)).join(' ')}`;
  writeLog(`$ ${shownCmd}${p.promptVia === 'stdin' ? '  < prompt via stdin' : ''}`);
  const activeOpts = Object.entries(inst.options || {}).filter(([, v]) => v).map(([k, v]) => (v === true ? k : `${k}=${v}`));
  writeLog(`· modo: ${inst.mode}${inst.skills.length ? ` (${inst.skills.join(', ')})` : ''}${activeOpts.length ? ` · flags: ${activeOpts.join(', ')}` : ''} · isolamento: ${inst.isolation} · permissões: ${run.settings.permissions} · CLI ${inst.cliVersion}`);

  let child;
  try {
    // shell:true é necessário para .cmd/.ps1 no Windows; nesses casos o prompt vai por stdin, nunca pela linha de comando.
    const spawnArgs = p.shell ? args.map((a) => (/[\s"&|<>^]/.test(a) ? `"${a.replace(/"/g, '""')}"` : a)) : args;
    const childEnv = inst.provider === 'antigravity' ? cleanChildEnv() : { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1' };
    child = spawn(p.command, spawnArgs, { cwd: dir, shell: !!p.shell, windowsHide: true, detached: !IS_WIN, env: childEnv });
  } catch (e) {
    writeLog(`Falha ao iniciar: ${e.message}`);
    updateInst(run, inst, { status: 'error', endedAt: new Date().toISOString() });
    return finish();
  }
  procs.set(`${run.id}/${inst.id}`, child);
  updateInst(run, inst, { status: 'running', startedAt: new Date().toISOString(), pid: child.pid, command: shownCmd });

  const timer = setTimeout(() => {
    writeLog(`tempo limite de ${run.settings.timeoutMin} min atingido`);
    killInstance(run, inst, 'timeout');
  }, run.settings.timeoutMin * 60000);

  if (p.promptVia === 'stdin') child.stdin.end(run.prompt);
  else child.stdin.end();

  // Contexto compartilhado pelos parsers
  let lastText = '';
  let asked = false;
  const ctx = {
    run, inst, writeLog, tracker: makeTracker(run, inst),
    onText: (t) => { if (t && t.trim()) lastText = t.slice(-800); },
    markAsked: (why) => { if (!asked) { asked = true; writeLog(`pergunta: tentou perguntar ao usuário (${why})`); } },
  };
  const parser = { 'claude-stream': claudeStreamParser, 'agy-stream': agyStreamParser, 'codex-json': codexJsonParser, 'opencode-json': opencodeJsonParser }[p.parser];
  const parse = parser ? parser(ctx) : (line) => { ctx.onText(line); writeLog(line); };
  const lineSplitter = (onLine) => {
    let buf = '';
    return { push(chunk) { buf += chunk; let i; while ((i = buf.indexOf('\n')) >= 0) { onLine(buf.slice(0, i)); buf = buf.slice(i + 1); } }, flush() { if (buf) onLine(buf); buf = ''; } };
  };
  const out = lineSplitter((l) => {
    if (!l.startsWith('{"type":"stream_event"')) raw.write(l + '\n'); // deltas token a token não vão para o raw (ficaria enorme)
    parse(l);
  });
  const err = lineSplitter((l) => { raw.write(`[stderr] ${l}\n`); writeLog(`[stderr] ${l}`); });
  child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
  child.stdout.on('data', (c) => out.push(c));
  child.stderr.on('data', (c) => err.push(c));
  child.on('error', (e) => writeLog(`Erro: ${e.message}`));
  child.on('close', (code) => {
    clearTimeout(timer);
    out.flush(); err.flush();
    ctx.tracker.flush();
    procs.delete(`${run.id}/${inst.id}`);
    const endedAt = new Date().toISOString();
    const durationMs = new Date(endedAt) - new Date(inst.startedAt);
    const status = ['cancelled', 'timeout'].includes(inst.status) ? inst.status : code === 0 ? 'done' : 'error';
    const endsWithQuestion = /\?["'”)\]*_\s]*$/.test(lastText.trim());
    if (endsWithQuestion) writeLog('pergunta: a instância terminou com uma pergunta em vez de concluir');
    writeLog(`— processo terminou (código ${code}) em ${(durationMs / 1000).toFixed(1)}s`);
    log.end(); raw.end();
    updateInst(run, inst, { status, exitCode: code, endedAt, durationMs, ...outputsPatch(run, inst), askedQuestion: asked || endsWithQuestion });
    if (status !== 'cancelled') runVerify(run, inst);
    finish();
  });

  function finish() {
    onDone();
    if (!run.instances.some((i) => ACTIVE.has(i.status))) onRunFinished(run);
  }
}

// ---------- verificação automática ----------
// Roda `node data/verify/<run>/<prompt>/verify.js <workspace>` (cópia feita no início do benchmark) e guarda o resultado.
// O verificador pode executar o código gerado (ex.: subir o server.js da instância) — com as permissões do usuário, mesmo no modo "Só editar" (o agente lá não executa código). Por isso o ambiente é mínimo (VERIFY_ENV_ALLOW) e não há isolamento de arquivos.
const VERIFY_TIMEOUT_MS = 4 * 60000;
// O verificador executa código gerado pelo modelo: recebe só um ambiente mínimo (lista de permitidos), nunca tokens/chaves do servidor (CR-05).
const VERIFY_ENV_ALLOW = new Set(['PATH', 'PATHEXT', 'SYSTEMROOT', 'WINDIR', 'COMSPEC', 'SYSTEMDRIVE', 'TEMP', 'TMP', 'TMPDIR', 'HOME', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH',
  'LOCALAPPDATA', 'APPDATA', 'PROGRAMFILES', 'PROGRAMFILES(X86)', 'PROGRAMW6432', 'PROGRAMDATA', 'COMMONPROGRAMFILES', 'COMMONPROGRAMFILES(X86)', 'COMMONPROGRAMW6432',
  'OS', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'USERNAME', 'USERDOMAIN', 'COMPUTERNAME', 'LANG', 'LC_ALL', 'TERM', 'MM_BROWSER', 'CHROME_PATH']);
function verifyEnv() {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) if (VERIFY_ENV_ALLOW.has(k.toUpperCase())) env[k] = v;
  return { ...env, FORCE_COLOR: '0', NO_COLOR: '1' };
}
const verifying = new Map(); // `${runId}/${instId}` -> child
function appendInstLog(run, inst, line) {
  try { fs.appendFileSync(path.join(RUNS_DIR, run.id, 'logs', `${inst.id}.log`), line + '\n'); } catch {}
  broadcast({ type: 'log', runId: run.id, instanceId: inst.id, line });
}
function runVerify(run, inst) {
  const snap = promptSnapshot(run);
  const script = snap && path.join(snap, 'verify.js');
  if (!script || !fs.existsSync(script)) return;
  const key = `${run.id}/${inst.id}`;
  if (verifying.has(key)) return;
  const dir = path.join(RUNS_DIR, run.id, inst.id);
  const startedAt = new Date().toISOString();
  updateInst(run, inst, { verify: { status: 'running', startedAt } });
  appendInstLog(run, inst, 'verificação: rodando os testes automáticos');
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'crucible-verify-'));
  const child = spawn(process.execPath, [script, dir], { cwd, windowsHide: true, detached: !IS_WIN, env: verifyEnv() });
  verifying.set(key, child);
  let out = '', err = '';
  child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
  child.stdout.on('data', (c) => { out = (out + c).slice(-2e6); });
  child.stderr.on('data', (c) => { err = (err + c).slice(-8000); });
  const timer = setTimeout(() => {
    err += `\ntempo limite de ${VERIFY_TIMEOUT_MS / 60000} min da verificação`;
    killTree(child);
  }, VERIFY_TIMEOUT_MS);
  child.on('close', () => {
    clearTimeout(timer);
    verifying.delete(key);
    fs.rm(cwd, { recursive: true, force: true }, () => {});
    if (!run.instances.includes(inst) || !getRun(run.id)) return; // benchmark excluído no meio
    const durationMs = Date.now() - Date.parse(startedAt);
    let result = null;
    for (const line of out.split(/\r?\n/).reverse()) { if (line.startsWith('{')) { try { result = JSON.parse(line); break; } catch {} } }
    let verify;
    if (result && Array.isArray(result.checks)) {
      const checks = result.checks.map((c) => ({ name: String(c.name || '').slice(0, 200), ok: !!c.ok, detail: String(c.detail || '').slice(0, 500) }));
      verify = { status: 'done', at: new Date().toISOString(), durationMs, passed: checks.filter((c) => c.ok).length, total: checks.length, checks, metrics: result.metrics || {} };
      appendInstLog(run, inst, `verificação: ${verify.passed}/${verify.total} testes passaram em ${(durationMs / 1000).toFixed(1)}s`);
    } else {
      const why = (err.trim().split('\n').slice(-3).join(' ') || 'o verificador não devolveu resultado').slice(0, 400);
      verify = { status: 'error', at: new Date().toISOString(), durationMs, error: why };
      appendInstLog(run, inst, `aviso: verificação falhou: ${why}`);
    }
    updateInst(run, inst, { verify, preview: pickPreview(run, { ...inst, verify }) });
  });
}

// ---------- parsers de saída ----------
function claudeUsage(u = {}) {
  const hasSplit = u.cache_creation && (u.cache_creation.ephemeral_5m_input_tokens != null || u.cache_creation.ephemeral_1h_input_tokens != null);
  return {
    input: u.input_tokens || 0,
    cacheRead: u.cache_read_input_tokens || 0,
    cacheWrite5m: hasSplit ? u.cache_creation.ephemeral_5m_input_tokens || 0 : u.cache_creation_input_tokens || 0,
    cacheWrite1h: hasSplit ? u.cache_creation.ephemeral_1h_input_tokens || 0 : 0,
    output: u.output_tokens || 0,
    thinking: 0,
  };
}

const CLAUDE_BUILTIN_SKILLS = new Set([
  'deep-research', 'design', 'design-sync', 'dataviz', 'update-config', 'verify', 'debug',
  'code-review', 'simplify', 'batch', 'fewer-permission-prompts', 'doctor', 'claude-approvals',
  'loop', 'schedule', 'claude-api', 'workflow-authoring', 'run', 'run-skill-generator',
  'plugin-authoring', 'keybindings-help', 'remember', 'security-review', 'skill-creator',
  'claude-developer-platform',
]);
const isBuiltinClaudePlugin = (x) => (x && typeof x === 'object' && (x.path === 'builtin' || String(x.source || '').endsWith('@builtin'))) || /^cc-plugin-/.test(String(x?.name || x));
const isBuiltinClaudeSkill = (name, userSkillNames) => CLAUDE_BUILTIN_SKILLS.has(name) && !userSkillNames.has(name);
function computeClaudeLeaks(inst, loaded, rawPlugins = null) {
  if (inst.mode === 'full') return [];
  const allowedSkills = new Set((inst.skills || []).map((s) => s.split('::')[1]));
  const allowedPlugins = new Set((inst.plugins || []).map((pid) => String(pid).split('@')[0]));
  const userSkillNames = new Set(listSkills().map((s) => s.name));
  const extPlugins = (rawPlugins || loaded.plugins || []).filter((x) => !isBuiltinClaudePlugin(x)).map((x) => x?.name || x);
  return [
    ...(loaded.mcp || []).map((n) => `MCP ${n}`),
    ...extPlugins.filter((n) => !allowedPlugins.has(String(n).split('@')[0])).map((n) => `plugin ${n}`),
    ...(loaded.skills || []).filter((n) => !allowedSkills.has(n) && !allowedPlugins.has(String(n).split(':')[0]) && !isBuiltinClaudeSkill(n, userSkillNames)).map((n) => `skill ${n}`),
  ];
}

function claudeStreamParser({ run, inst, writeLog, tracker, onText, markAsked }) {
  const currentMsg = {}; // por agente (principal / subagente) -> id da mensagem em streaming
  return (line) => {
    let msg; try { msg = JSON.parse(line); } catch { return writeLog(line); }
    const agentKey = msg.parent_tool_use_id || 'main';
    if (msg.type === 'stream_event') {
      const ev = msg.event || {};
      if (ev.type === 'message_start' && ev.message) { currentMsg[agentKey] = ev.message.id; tracker.set(ev.message.id, claudeUsage(ev.message.usage)); }
      else if (ev.type === 'message_delta' && ev.usage && currentMsg[agentKey]) tracker.set(currentMsg[agentKey], claudeUsage(ev.usage));
      return;
    }
    if (msg.type === 'system' && msg.subtype === 'init') {
      const rawPlugins = msg.plugins || [];
      const externalPlugins = rawPlugins.filter((x) => !isBuiltinClaudePlugin(x)).map((x) => x?.name || x);
      const loaded = { mcp: (msg.mcp_servers || []).map((m) => m.name), skills: msg.skills || [], plugins: externalPlugins, tools: (msg.tools || []).length };
      const allowedSkills = new Set(inst.skills.map((s) => s.split('::')[1]));
      const leaks = computeClaudeLeaks(inst, loaded, rawPlugins);
      const missing = [...allowedSkills].filter((n) => !loaded.skills.includes(n));
      if (missing.length) writeLog(`aviso: skill pedida não carregou: ${missing.join(', ')}`);
      updateInst(run, inst, {
        loadedContext: loaded, leaks, isolation: inst.mode === 'full' ? 'none' : leaks.length ? 'partial' : 'strict', isolationVerified: true,
        billing: msg.apiKeySource === 'none' ? 'subscription' : 'api',
      });
      writeLog(`sessão: sessão iniciada · modelo ${msg.model || '?'} · ${loaded.mcp.length} MCP · ${loaded.skills.length} skills · ${loaded.plugins.length} plugins`);
      if (leaks.length) writeLog(`aviso: fora do modo "${inst.mode}": ${leaks.join(', ')}`);
      return;
    }
    if (msg.type === 'rate_limit_event' && msg.rate_limit_info) {
      const q = parseClaudeRateLimit(msg.rate_limit_info);
      recordQuota('claude', q, { runId: run.id, instanceId: inst.id });
      const patch = { quotaLatest: q };
      if (!inst.quotaStart) patch.quotaStart = q;
      updateInst(run, inst, patch);
      updateRun(run, { quota: { start: run.quota?.start || q, end: q, endSource: 'instância' } });
      return;
    }
    if (msg.type === 'assistant') {
      if (msg.message?.id && msg.message.usage) tracker.set(msg.message.id, claudeUsage(msg.message.usage));
      for (const c of msg.message?.content || []) {
        if (c.type === 'text' && c.text.trim()) { writeLog(`modelo: ${short(c.text, 300)}`); onText(c.text); }
        else if (c.type === 'tool_use') {
          if (c.name === 'AskUserQuestion') markAsked('AskUserQuestion');
          const inp = c.input || {};
          writeLog(`ferramenta: ${c.name} ${short(inp.file_path || inp.command || inp.skill || inp.pattern || inp.path || inp.description || JSON.stringify(inp))}`);
        }
      }
      return;
    }
    if (msg.type === 'user') {
      for (const c of msg.message?.content || []) if (c.type === 'tool_result' && c.is_error) writeLog(`aviso: ${short(typeof c.content === 'string' ? c.content : JSON.stringify(c.content))}`);
      return;
    }
    if (msg.type === 'result') {
      tracker.totals(claudeUsage(msg.usage));
      updateInst(run, inst, {
        costUsd: msg.total_cost_usd, turns: msg.num_turns, apiDurationMs: msg.duration_api_ms,
        permissionDenials: (msg.permission_denials || []).length,
        modelUsage: msg.modelUsage ? Object.fromEntries(Object.entries(msg.modelUsage).map(([k, v]) => [k, { in: (v.inputTokens || 0) + (v.cacheReadInputTokens || 0) + (v.cacheCreationInputTokens || 0), out: v.outputTokens, cost: v.costUSD }])) : undefined,
      });
      for (const d of msg.permission_denials || []) writeLog(`bloqueado: ${d.tool_name} ${short(d.tool_input?.command || d.tool_input?.file_path || '')}`);
      writeLog(`fim: ${msg.subtype || 'result'} · ${msg.num_turns ?? '?'} turnos · $${(msg.total_cost_usd ?? 0).toFixed(4)}`);
      if (msg.result) { writeLog(`resposta: ${short(msg.result, 600)}`); onText(msg.result); }
    }
  };
}

function agyUsage(u = {}) {
  const cacheRead = u.cache_read_tokens || 0;
  // Convenção Gemini: input_tokens já inclui os tokens lidos do cache.
  return { input: Math.max(0, (u.input_tokens || 0) - cacheRead), cacheRead, cacheWrite5m: 0, cacheWrite1h: 0, output: u.output_tokens || 0, thinking: u.thinking_tokens || 0 };
}
function agyStreamParser({ run, inst, writeLog, tracker, onText, markAsked }) {
  const stepText = {};
  return (line) => {
    let msg; try { msg = JSON.parse(line); } catch { return writeLog(line); }
    if (/"ask_(question|custom_permission)"/.test(line) && msg.event !== 'init') markAsked('ask_question');
    if (msg.event === 'init') {
      updateInst(run, inst, { loadedContext: { tools: (msg.init?.tools || []).length }, isolationVerified: false });
      return writeLog(`sessão: sessão iniciada · modelo ${msg.init?.model || '?'} · ${(msg.init?.tools || []).length} ferramentas`);
    }
    if (msg.event === 'step_update') {
      const s = msg.step_update || {};
      const k = s.step_index;
      if (s.text_delta) stepText[k] = (stepText[k] || '') + s.text_delta;
      if (s.usage) tracker.set(`step-${k}`, agyUsage(s.usage));
      if (s.state === 'DONE') {
        if (s.step_type === 'agent_response') { if (stepText[k]?.trim()) { writeLog(`modelo: ${short(stepText[k], 300)}`); onText(stepText[k]); } }
        else if (s.step_type !== 'user_input') {
          const name = s.tool_name || s.tool?.name || s.name || '';
          const detail = s.file_path || s.command || s.tool?.args?.file_path || s.tool?.args?.command || '';
          writeLog(`ferramenta: ${s.step_type}${name ? ' ' + name : ''}${detail ? ' ' + short(detail) : ''}`);
        }
      }
      return;
    }
    if (msg.event === 'result') {
      const r = msg.result || {};
      if (r.usage) tracker.totals(agyUsage(r.usage));
      updateInst(run, inst, { turns: r.num_turns });
      writeLog(`fim: ${r.status || 'result'} · ${r.num_turns ?? '?'} turnos`);
      if (r.response) { writeLog(`resposta: ${short(r.response, 600)}`); onText(r.response); }
      return;
    }
    writeLog(short(line, 400));
  };
}

function codexJsonParser({ run, inst, writeLog, tracker, onText }) {
  let turn = 0;
  return (line) => {
    let msg; try { msg = JSON.parse(line); } catch { return writeLog(line); }
    if (msg.type === 'item.completed' && msg.item) {
      const it = msg.item;
      if (it.type === 'agent_message' && it.text) { writeLog(`modelo: ${short(it.text, 300)}`); onText(it.text); }
      else if (it.type === 'command_execution') writeLog(`ferramenta: shell ${short(it.command)}`);
      else if (it.type === 'file_change') writeLog(`ferramenta: edit ${short((it.changes || []).map((c) => c.path).join(', '))}`);
      else if (it.type !== 'reasoning') writeLog(`ferramenta: ${it.type}`);
      return;
    }
    if (msg.type === 'turn.completed' && msg.usage) {
      const u = msg.usage, cached = u.cached_input_tokens || 0;
      tracker.set(`turn-${turn++}`, { input: Math.max(0, (u.input_tokens || 0) - cached), cacheRead: cached, output: u.output_tokens || 0, thinking: u.reasoning_output_tokens || 0 });
      updateInst(run, inst, { turns: turn });
      return;
    }
    if (msg.type === 'turn.failed' || msg.type === 'error') return writeLog(`aviso: ${short(msg.error?.message || msg.message || line, 400)}`);
    if (!/^(thread|turn)\.started$|^item\.(started|updated)$/.test(msg.type)) writeLog(short(line, 300));
  };
}

function opencodeJsonParser({ run, inst, writeLog, tracker, onText }) {
  let turns = 0, costSum = 0, hasCost = false;
  return (line) => {
    let msg; try { msg = JSON.parse(line); } catch { return writeLog(line); }
    const part = msg.part || {};
    if (msg.type === 'text' || part.type === 'text') {
      const txt = part.text || msg.text || '';
      if (txt.trim()) { writeLog(`modelo: ${short(txt, 300)}`); onText(txt); }
      return;
    }
    if (msg.type === 'tool_use' || part.type === 'tool') {
      const name = part.tool || msg.tool || msg.name || 'tool';
      const inp = part.state?.input || part.input || msg.input || {};
      writeLog(`ferramenta: ${name} ${short(inp.filePath || inp.path || inp.command || inp.pattern || JSON.stringify(inp))}`);
      return;
    }
    if (msg.type === 'step_finish' || part.tokens || msg.tokens || msg.usage) {
      const tok = part.tokens || msg.tokens || msg.usage || {};
      const c = tok.cache || {};
      turns++;
      tracker.set(`step-${turns}`, {
        input: tok.input || 0,
        cacheRead: c.read || tok.cacheRead || 0,
        cacheWrite5m: c.write || tok.cacheWrite || 0,
        cacheWrite1h: 0,
        output: tok.output || 0,
        thinking: tok.reasoning || 0,
      });
      const patch = { turns };
      const stepCost = part.cost ?? msg.cost;
      if (typeof stepCost === 'number' && stepCost > 0) { costSum += stepCost; hasCost = true; patch.costUsd = costSum; }
      updateInst(run, inst, patch);
      return;
    }
    if (msg.type === 'error') return writeLog(`aviso: ${short(msg.error?.message || msg.message || line, 400)}`);
    if (msg.type && !/^(step_start|session)/.test(msg.type)) writeLog(short(line, 300));
  };
}

function localProviderSummary() {
  const out = {};
  for (const r of allRuns()) {
    for (const i of r.instances) {
      const s = (out[i.provider] ||= { runs: 0, instances: 0, tokensIn: 0, tokensOut: 0, cost: 0 });
      s.instances++;
      s.tokensIn += i.tokensIn || 0;
      s.tokensOut += i.tokensOut || 0;
      s.cost += i.costUsd ?? i.costEstimate ?? 0;
    }
    for (const p of new Set(r.instances.map((i) => i.provider))) out[p].runs++;
  }
  return out;
}

// ---------- fim do benchmark: leitura final de cota ----------
const QUOTA_PROBE_ARGS = ['-p', '--model', 'claude-haiku-5-5', '--effort', 'low', '--setting-sources', 'project', '--strict-mcp-config', '--disable-slash-commands', '--output-format', 'stream-json', '--verbose'];
function onRunFinished(run) {
  if (run.finishedAt) return;
  updateRun(run, { finishedAt: new Date().toISOString() });
  if (run.instances.some((i) => i.provider === 'antigravity')) {
    refreshAgyQuota({ runId: run.id, phase: 'end' }, (q) => updateRun(run, { agyQuota: { start: run.agyQuota?.start || null, end: q } }));
  }
  if (run.instances.some((i) => i.provider === 'opencode')) refreshOpenCodeCache();
  if (!run.settings.measureQuota || !run.instances.some((i) => i.provider === 'claude')) return;
  // Uma chamada mínima ao Haiku só para ler a cota DEPOIS do benchmark (a leitura das instâncias acontece no início de cada uma).
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'crucible-probe-'));
  const child = spawn('claude', QUOTA_PROBE_ARGS, { cwd, shell: true, windowsHide: true, detached: !IS_WIN });
  probes.add(child);
  const probeTimer = setTimeout(() => killTree(child), 120000); // a sonda não pode ficar presa para sempre
  let buf = '', probe = { at: new Date().toISOString() };
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (c) => {
    buf += c; let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const l = buf.slice(0, i); buf = buf.slice(i + 1);
      let m; try { m = JSON.parse(l); } catch { continue; }
      if (m.type === 'rate_limit_event' && m.rate_limit_info) {
        const q = parseClaudeRateLimit(m.rate_limit_info);
        recordQuota('claude', q, { runId: run.id, probe: true });
        updateRun(run, { quota: { start: run.quota?.start || null, end: q, endSource: 'leitura final' } });
      }
      if (m.type === 'result') probe.costUsd = m.total_cost_usd;
    }
  });
  child.stdin.end('Reply with OK.');
  child.on('close', () => { clearTimeout(probeTimer); probes.delete(child); updateRun(run, { probe }); fs.rm(cwd, { recursive: true, force: true }, () => {}); });
}

function killInstance(run, inst, status) {
  const child = procs.get(`${run.id}/${inst.id}`);
  if (!child) {
    if (inst.status === 'queued') { updateInst(run, inst, { status }); return true; }
    return false;
  }
  updateInst(run, inst, { status });
  killTree(child, false, true);
  return true;
}

// ---------- histórico ----------
function historyRows() {
  const rows = [];
  for (const r of allRuns()) {
    for (const i of r.instances) {
      rows.push({
        runId: r.id, createdAt: r.createdAt, prompt: r.prompt.slice(0, 160), schedule: r.settings?.schedule, permissions: r.settings?.permissions,
        id: i.id, provider: i.provider, providerLabel: i.providerLabel, model: i.model, modelLabel: i.modelLabel, effort: i.effort, mode: i.mode,
        skills: i.skills, status: i.status, durationMs: i.durationMs, turns: i.turns, usage: i.usage, tokensIn: i.tokensIn, tokensOut: i.tokensOut,
        costUsd: i.costUsd, costEstimate: i.costEstimate, billing: i.billing, quotaStart: i.quotaStart, score: i.score, askedQuestion: i.askedQuestion, group: i.group, rep: i.rep, category: r.promptRef?.category,
        promptTitle: r.promptRef?.title, runName: r.name, checkScore: i.checkScore, checkTotal: r.promptRef?.checklist?.length,
        type: r.promptRef?.type || null, verifyPassed: i.verify?.status === 'done' ? i.verify.passed : null, verifyTotal: i.verify?.status === 'done' ? i.verify.total : null,
        leaks: i.leaks?.length || 0, isolation: i.isolation, cliVersion: i.cliVersion,
      });
    }
  }
  return {
    rows,
    runs: allRuns().map((r) => ({ id: r.id, name: r.name, title: r.promptRef?.title, createdAt: r.createdAt, prompt: r.prompt.slice(0, 160), quota: r.quota, probe: r.probe, schedule: r.settings?.schedule, count: r.instances.length })),
  };
}

// ---------- compartilhamento ----------
// Gera um pacote estático (pasta + .zip) que abre em qualquer navegador, sem servidor.
// Cego: letras em ordem aleatória, sem nomes, métricas nem logs; o mapeamento letra -> instância fica só no run.json.
const SHARES_DIR = path.join(ROOT, 'shares');
const VIEWER_DIR = path.join(ROOT, 'share-viewer');
fs.mkdirSync(SHARES_DIR, { recursive: true });
const MODE_PT = { pure: 'Só o modelo', skills: 'Com skills', full: 'Livre' };
function runDisplayName(run) {
  if (run.name) return run.name;
  if (run.promptRef?.title) return run.promptRef.title.replace(/^[^·]+·\s*/, '');
  const w = run.prompt.trim().split(/\s+/);
  return w.slice(0, 6).join(' ') + (w.length > 6 ? '…' : '');
}
function copyResult(src, dst) {
  const skipTop = new Set([...RULE_FILES, ...HIDDEN_ROOT_DIRS]);
  fs.cpSync(src, dst, {
    recursive: true,
    filter: (s) => {
      const rel = path.relative(src, s);
      if (!rel) return true;
      const parts = rel.split(path.sep);
      return !skipTop.has(parts[0]) && !parts.includes('node_modules') && !parts.includes('.git');
    },
  });
}
// Textos (CSV, JSON, MD, SQL...) embutidos no data.js: no pacote aberto via file:// a página não consegue ler arquivos com fetch.
// Tabela: só as linhas que o preview mostra, com o total real. Demais: até TEXT_FILE_MAX por arquivo. Orçamento por instância
// para o data.js não crescer sem limite; o que não couber é marcado e o preview oferece abrir o arquivo em outra aba.
const TABLE_ROWS = 1000, TEXT_FILE_MAX = 400 * 1024, TEXT_INST_MAX = 3 * 1024 * 1024;
function embedTexts(dir, outputs) {
  const texts = {}, textMeta = {};
  let budget = TEXT_INST_MAX;
  for (const o of outputs.filter((x) => ['table', 'data', 'text'].includes(x.kind))) {
    let t; try { t = fs.readFileSync(path.join(dir, o.path), 'utf8'); } catch { continue; }
    const meta = {};
    if (o.kind === 'table') {
      const lines = t.split(/\r?\n/);
      let seen = 0, cut = -1;
      for (let k = 0; k < lines.length; k++) if (lines[k].trim() && ++seen === TABLE_ROWS + 1) cut = k;
      meta.rows = Math.max(0, seen - 1);
      if (cut >= 0) { t = lines.slice(0, cut + 1).join('\n'); meta.partial = true; }
    }
    if (t.length > TEXT_FILE_MAX) { const nl = t.lastIndexOf('\n', TEXT_FILE_MAX); t = t.slice(0, nl > 0 ? nl : TEXT_FILE_MAX); meta.partial = true; }
    const bytes = Buffer.byteLength(t);
    if (bytes > budget) { textMeta[o.path] = { skipped: true }; continue; }
    budget -= bytes;
    texts[o.path] = t;
    if (meta.partial || o.kind === 'table') textMeta[o.path] = meta;
  }
  return { texts, textMeta };
}
function zipDir(dir, zipPath) {
  return new Promise((resolve, reject) => {
    // tar do Windows 10+ (bsdtar) cria .zip com -a; em outros sistemas usa zip. Caminho absoluto no Windows: iniciado pelo Git Bash,
    // o PATH acha antes o GNU tar do Git, que não cria zip e lê "C:" como host remoto.
    const winTar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
    const [cmd, args] = IS_WIN ? [winTar, ['-a', '-c', '-f', zipPath, '-C', dir, '.']] : ['zip', ['-qr', zipPath, '.']];
    execFile(cmd, args, { cwd: dir, windowsHide: true }, (err, _out, stderr) => {
      if (!err && fs.existsSync(zipPath)) return resolve();
      reject(new Error(`não foi possível criar o zip (${String(stderr || err?.message || '').trim().split('\n')[0] || 'arquivo não gerado'})`));
    });
  });
}
const cloud = require('./cloudflare-publish');
const shareInactive = (s) => !!s.revoked || (!!s.expiresAt && Date.now() > Date.parse(s.expiresAt));
// Remove do site os arquivos de links vencidos ou revogados (o bloqueio em si é feito pela Cloudflare).
function pruneSite(extraRun) {
  const dead = new Set();
  for (const r of [...allRuns(), extraRun]) for (const s of r?.shares || []) if (s.url && shareInactive(s)) dead.add(s.id);
  for (const id of dead) fs.rmSync(path.join(cloud.SITE_DIR, 's', id), { recursive: true, force: true });
}
async function revokeShare(run, shareId) {
  const s = (run.shares || []).find((x) => x.id === shareId && x.url);
  if (!s) throw Object.assign(new Error('Link não encontrado.'), { status: 404 });
  await cloud.setMeta(shareId, { revoked: true }, new URL(s.url).origin);   // bloqueio imediato, na instância onde o link foi criado
  s.revoked = true; s.revokedAt = new Date().toISOString();
  saveRun(run);
  try { pruneSite(run); await cloud.deploy(); } catch {}  // apaga os arquivos do site; o bloqueio já vale mesmo se isto falhar
  return s;
}
async function createShare(run, { blind, includeLogs, publish, days }) {
  const shareId = crypto.randomBytes(4).toString('hex');
  const folder = `${run.id}--${blind ? 'cego' : 'identificado'}--${shareId}`;
  const dir = path.join(SHARES_DIR, folder);
  fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });
  const order = blind ? shuffle(run.instances) : run.instances;
  const mapping = {};
  const items = order.map((inst, k) => {
    const key = blind ? `modelo-${String.fromCharCode(97 + k)}` : inst.id;
    mapping[key] = inst.id;
    const src = path.join(RUNS_DIR, run.id, inst.id);
    const dst = path.join(dir, 'resultados', key);
    if (fs.existsSync(src)) copyResult(src, dst); else fs.mkdirSync(dst, { recursive: true });
    // Saídas visualizáveis + textos embutidos (no pacote zip, aberto via file://, a página não consegue ler CSV/JSON com fetch).
    const outputs = (inst.outputs || []).filter((o) => fs.existsSync(path.join(dst, o.path)));
    const { texts, textMeta } = embedTexts(dst, outputs);
    const v = inst.verify?.status === 'done' ? { passed: inst.verify.passed, total: inst.verify.total, checks: inst.verify.checks } : null;
    const item = {
      key, label: blind ? `Modelo ${String.fromCharCode(65 + k)}` : `${inst.modelLabel}${inst.effort ? ' · ' + inst.effort : ''}`, entry: inst.entry || null, ok: inst.status === 'done',
      preview: inst.preview || (inst.entry ? { kind: 'html', path: inst.entry } : null), outputs, texts, textMeta, verify: v,
    };
    if (blind) return item;
    let hasLog = false;
    if (includeLogs) {
      const lf = path.join(RUNS_DIR, run.id, 'logs', `${inst.id}.log`);
      if (fs.existsSync(lf)) { fs.mkdirSync(path.join(dir, 'logs'), { recursive: true }); fs.copyFileSync(lf, path.join(dir, 'logs', `${key}.txt`)); hasLog = true; }
    }
    return {
      ...item, hasLog, sub: `${inst.providerLabel} · ${MODE_PT[inst.mode] || inst.mode}`, status: inst.status,
      metrics: { durationMs: inst.durationMs, tokensIn: inst.tokensIn, tokensOut: inst.tokensOut, costUsd: inst.costUsd, costEstimate: inst.costEstimate, billing: inst.billing, turns: inst.turns, fileCount: inst.fileCount },
    };
  });
  const data = {
    format: 'modelmark-share', version: 1, shareId, runId: run.id, blind, name: runDisplayName(run),
    createdAt: run.createdAt, sharedAt: new Date().toISOString(), prompt: run.prompt, items,
    type: run.promptRef?.type || null, typeLabel: TYPES[run.promptRef?.type]?.label || null,
  };
  fs.writeFileSync(path.join(dir, 'data.js'), `window.MM_SHARE = ${JSON.stringify(data, null, 2)};\n`);
  fs.copyFileSync(path.join(VIEWER_DIR, 'index.html'), path.join(dir, 'index.html'));
  fs.copyFileSync(path.join(VIEWER_DIR, 'viewer.js'), path.join(dir, 'assets', 'viewer.js'));
  fs.copyFileSync(path.join(VIEWER_DIR, 'viewer.css'), path.join(dir, 'assets', 'viewer.css'));
  fs.copyFileSync(path.join(PUBLIC_DIR, 'styles.css'), path.join(dir, 'assets', 'styles.css'));
  fs.copyFileSync(path.join(PUBLIC_DIR, 'favicon.svg'), path.join(dir, 'assets', 'favicon.svg'));
  fs.copyFileSync(path.join(PUBLIC_DIR, 'ui.js'), path.join(dir, 'assets', 'ui.js'));
  fs.copyFileSync(path.join(PUBLIC_DIR, 'outputs.js'), path.join(dir, 'assets', 'outputs.js'));
  fs.writeFileSync(path.join(dir, 'LEIA-ME.txt'), [
    `Crucible · ${data.name}`, '',
    '1. Descompacte esta pasta.',
    '2. Abra o arquivo index.html no Chrome, Edge ou Firefox.',
    blind ? '\nOs resultados estão identificados só por letra, em ordem aleatória.' : '',
  ].join('\r\n'));
  let url = null, file = null, expiresAt = null;
  if (publish) {
    // Cada pacote vira /s/<id>/ no site; a pasta site acumula todos e é publicada inteira.
    const siteDir = path.join(cloud.SITE_DIR, 's', shareId);
    fs.mkdirSync(siteDir, { recursive: true });
    fs.cpSync(dir, siteDir, { recursive: true, filter: (s) => !s.endsWith('LEIA-ME.txt') });
    pruneSite(run);
    const { url: base } = await cloud.deploy();
    expiresAt = days > 0 ? new Date(Date.now() + days * 86400000).toISOString() : null;
    await cloud.setMeta(shareId, { expiresAt, revoked: false });
    url = `${base}/s/${shareId}/`;
  } else {
    const zipName = `${folder}.zip`;
    try { await zipDir(dir, path.join(SHARES_DIR, zipName)); }
    catch (e) { fs.rmSync(dir, { recursive: true, force: true }); throw e; }
    file = zipName;
  }
  const share = { id: shareId, blind, includeLogs: !blind && !!includeLogs, createdAt: data.sharedAt, folder, file, url, expiresAt, mapping };
  run.shares = [...(run.shares || []), share];
  saveRun(run);
  return share;
}
// ---------- http ----------
function send(res, code, body, type = 'application/json; charset=utf-8') {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => { try { resolve(b ? JSON.parse(b) : {}); } catch (e) { reject(e); } });
  });
}
function serveStatic(res, baseDir, rel, extraHeaders = {}) {
  const file = path.normalize(path.join(baseDir, rel));
  if (file !== baseDir && !file.startsWith(baseDir + path.sep)) return send(res, 403, 'forbidden', 'text/plain');
  // realpath segue junctions/symlinks (um agente com shell cria uma no workspace): o destino real também precisa estar dentro de baseDir (CR-03).
  fs.realpath(file, (rerr, real) => {
    if (rerr) return send(res, 404, 'not found', 'text/plain');
    let root; try { root = fs.realpathSync(baseDir); } catch { return send(res, 404, 'not found', 'text/plain'); }
    if (real !== root && !real.startsWith(root + path.sep)) return send(res, 403, 'forbidden', 'text/plain');
    fs.stat(real, (err, st) => {
    if (err) return send(res, 404, 'not found', 'text/plain');
    if (st.isDirectory()) return serveStatic(res, baseDir, path.join(rel, 'index.html'), extraHeaders);
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store', ...extraHeaders });
    fs.createReadStream(real).pipe(res);
    });
  });
}

// O HTML/JS gerado pelo modelo é código não confiável (CR-01). Em /runs/* da origem principal ele sai com CSP sandbox sem allow-same-origin:
// origem opaca, sem acesso à API nem ao window.parent. Os previews da interface devem usar a origem separada (previewOrigin, abaixo).
const RUNS_HEADERS = { 'Content-Security-Policy': 'sandbox allow-scripts allow-forms allow-popups allow-modals allow-pointer-lock allow-downloads', 'X-Content-Type-Options': 'nosniff' };
// Proteção contra CSRF e DNS rebinding (CR-02): o servidor só atende o próprio endereço local.
const LOCAL_HOSTS = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`]);
const LOCAL_ORIGINS = new Set([`http://localhost:${PORT}`, `http://127.0.0.1:${PORT}`]);
function guardRequest(req, res) {
  if (!LOCAL_HOSTS.has(String(req.headers.host || '').toLowerCase())) { send(res, 403, { error: 'Host não permitido' }); return false; }
  // Na API só aceita requisições da própria página (same-origin) ou digitadas na barra (none). Um <img>/<form> de qualquer site manda cross-site;
  // a origem de preview (outra porta) manda same-site. Os arquivos de /runs/ ficam de fora: páginas sandboxadas carregam seus próprios assets como cross-site.
  const sfs = req.headers['sec-fetch-site'];
  if (String(req.url).startsWith('/api/') && sfs !== undefined && sfs !== 'same-origin' && sfs !== 'none') { send(res, 403, { error: 'Requisição de outra origem não permitida' }); return false; }
  const origin = req.headers.origin;
  if (origin !== undefined && !LOCAL_ORIGINS.has(origin)) { send(res, 403, { error: 'Origem não permitida' }); return false; }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    if (origin === undefined) { send(res, 403, { error: 'Origem ausente' }); return false; }
    if (!/^application\/json\s*(;|$)/i.test(String(req.headers['content-type'] || ''))) { send(res, 415, { error: 'Use Content-Type: application/json' }); return false; }
  }
  return true;
}

const server = http.createServer(async (req, res) => {
  if (!guardRequest(req, res)) return;
  let url, p;
  try { url = new URL(req.url, 'http://x'); p = decodeURIComponent(url.pathname); } catch { return send(res, 400, { error: 'URL inválida' }); }
  try {
    if (p === '/api/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
      res.write(': ok\n\n');
      clients.add(res);
      req.on('close', () => clients.delete(res));
      return;
    }
    if (p === '/api/config' && req.method === 'GET') {
      if (availability.antigravity && Date.now() - agyModelsAt > 60000) refreshAgyModels();
      refreshRemotePricing().catch(() => {});
      return send(res, 200, {
        providers: loadProviders(), availability, diagnostics: diagnostics(), skills: listSkills(), plugins: listClaudePlugins(),
        pricing: loadPricing(), types: TYPES, tools: toolAvailability,
        quota: latestQuota, providerStats, providerSummary: localProviderSummary(),
        rules: fs.readFileSync(path.join(ROOT, 'rules.default.md'), 'utf8'), previewOrigin,
      });
    }
    if (p === '/api/pricing/sync' && req.method === 'POST') {
      try {
        const synced = await refreshRemotePricing({ force: true });
        return send(res, 200, { pricing: loadPricing(), synced });
      } catch (e) { return send(res, 502, { error: `Falha ao atualizar preços: ${e.message}` }); }
    }
    if (p === '/api/quota') return send(res, 200, latestQuota);
    if (p === '/api/prompts') return send(res, 200, loadPrompts());
    if (p === '/api/cloud/status') return send(res, 200, cloud.status());
    if (p === '/api/cloud/config' && req.method === 'POST') {
      // Salva token, conta e projeto do usuário e cria a instância na conta dele.
      const body = await readBody(req);
      try { await cloud.configure(body); } catch (e) { return send(res, e.status === 409 ? 409 : 400, { error: e.message, accounts: e.accounts }); }
      try { await cloud.setup(); return send(res, 200, cloud.status()); } catch (e) { return send(res, 500, { error: e.message }); }
    }
    if (p === '/api/cloud/reset' && req.method === 'POST') return send(res, 200, cloud.reset());
    const rn = p.match(/^\/api\/runs\/([^/]+)\/rename$/);
    if (rn && req.method === 'POST') {
      const run = getRun(rn[1]);
      if (!run) return send(res, 404, { error: 'Benchmark não encontrado' });
      const name = String((await readBody(req)).name ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
      if (name) run.name = name; else delete run.name; // vazio volta ao nome padrão
      saveRun(run);
      return send(res, 200, { name: run.name || null });
    }
    const rv = p.match(/^\/api\/runs\/([^/]+)\/shares\/([a-f0-9]{8})\/revoke$/);
    if (rv && req.method === 'POST') {
      const run = getRun(rv[1]);
      if (!run) return send(res, 404, { error: 'Benchmark não encontrado' });
      try { return send(res, 200, await revokeShare(run, rv[2])); } catch (e) { return send(res, e.status || 500, { error: e.message }); }
    }
    const sm = p.match(/^\/api\/runs\/([^/]+)\/share$/);
    if (sm && req.method === 'POST') {
      const run = getRun(sm[1]);
      if (!run) return send(res, 404, { error: 'Benchmark não encontrado' });
      const body = await readBody(req);
      if (run.instances.some((i) => ACTIVE.has(i.status))) return send(res, 409, { error: 'Espere o benchmark terminar para compartilhar.' });
      try {
        const share = await createShare(run, { blind: body.blind !== false, includeLogs: !!body.includeLogs, publish: body.publish === true, days: Math.max(0, Math.min(365, Number(body.days ?? 7) || 0)) });
        return send(res, 200, share);
      } catch (e) { return send(res, 500, { error: `${body.publish === true ? 'Falha ao publicar' : 'Falha ao gerar o pacote'}: ${e.message}` }); }
    }
    if (p === '/api/shares/open' && req.method === 'POST') {
      const body = await readBody(req);
      const target = path.normalize(path.join(SHARES_DIR, String(body.name || '')));
      if (!target.startsWith(SHARES_DIR + path.sep) || !fs.existsSync(target)) return send(res, 404, { error: 'Pacote não encontrado' });
      if (IS_WIN) execFile('explorer.exe', [`/select,${target}`], () => {}); else execFile('xdg-open', [SHARES_DIR], () => {});
      return send(res, 200, { ok: true });
    }
    if (p === '/api/history') return send(res, 200, historyRows());
    if (p === '/api/runs' && req.method === 'GET') {
      return send(res, 200, allRuns().map((r) => ({ id: r.id, name: r.name, title: r.promptRef?.title, prompt: r.prompt.slice(0, 200), createdAt: r.createdAt, instances: r.instances.map((i) => ({ id: i.id, status: i.status })) })));
    }
    if (p === '/api/runs' && req.method === 'POST') {
      const body = await readBody(req);
      if (!body.prompt?.trim()) return send(res, 400, { error: 'Prompt vazio' });
      if (!Array.isArray(body.instances) || !body.instances.length) return send(res, 400, { error: 'Adicione ao menos uma instância' });
      const run = await createRun({
        prompt: body.prompt, settings: body.settings, instances: body.instances, promptId: body.promptId,
        rules: body.rules || fs.readFileSync(path.join(ROOT, 'rules.default.md'), 'utf8'),
      });
      return send(res, 200, run);
    }
    let m;
    if ((m = p.match(/^\/api\/runs\/([^/]+)$/))) {
      const run = getRun(m[1]);
      if (!run) return send(res, 404, { error: 'not found' });
      if (req.method === 'DELETE') {
        run.instances.forEach((i) => killInstance(run, i, 'cancelled'));
        for (const i of run.instances) { const v = verifying.get(`${run.id}/${i.id}`); if (v) killTree(v); }
        runCache.delete(run.id);
        setTimeout(() => {
          fs.rm(path.join(RUNS_DIR, m[1]), { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }, () => {});
          fs.rm(path.join(VERIFY_DIR, m[1]), { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }, () => {});
        }, 800);
        return send(res, 200, { ok: true });
      }
      // Benchmarks de antes dos tipos: calcula as saídas uma vez, na primeira abertura.
      const stale = run.instances.filter((i) => !ACTIVE.has(i.status) && !verifying.has(`${run.id}/${i.id}`) && i.outputs === undefined);
      if (stale.length) { for (const i of stale) Object.assign(i, outputsPatch(run, i)); saveRun(run); }
      return send(res, 200, run);
    }
    if ((m = p.match(/^\/api\/runs\/([^/]+)\/([^/]+)\/(log|files|cancel|open|rerun|rate|verify)$/))) {
      const [, runId, instId, action] = m;
      const run = validId(instId) ? getRun(runId) : null;
      const inst = run?.instances.find((i) => i.id === instId);
      if (!inst) return send(res, 404, { error: 'not found' });
      // Ações que alteram estado ou abrem programas: só POST (um GET simples, sem Origin, viria de <img> de qualquer site).
      if (['cancel', 'open', 'rate', 'rerun', 'verify'].includes(action) && req.method !== 'POST') return send(res, 405, { error: 'Use POST' });
      const dir = path.join(RUNS_DIR, runId, instId);
      if (action === 'log') {
        const f = path.join(RUNS_DIR, runId, 'logs', `${instId}.log`);
        return send(res, 200, fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '', 'text/plain; charset=utf-8');
      }
      if (action === 'files') return send(res, 200, listFiles(dir));
      if (action === 'cancel') return send(res, 200, { ok: killInstance(run, inst, 'cancelled') });
      if (action === 'open') { execFile(IS_WIN ? 'explorer.exe' : 'xdg-open', [dir], () => {}); return send(res, 200, { ok: true }); }
      if (action === 'rate') {
        const body = await readBody(req);
        const patch = {};
        if ('score' in body) patch.score = body.score == null ? null : Math.max(0, Math.min(10, Number(body.score)));
        if ('notes' in body) patch.notes = String(body.notes ?? '').slice(0, 4000);
        if (Array.isArray(body.checks) && run.promptRef?.checklist) {
          patch.checks = run.promptRef.checklist.map((_, k) => body.checks[k] === true);
          patch.checkScore = patch.checks.filter(Boolean).length;
        }
        updateInst(run, inst, patch);
        return send(res, 200, { ok: true });
      }
      if (action === 'verify') {
        if (req.method !== 'POST') return send(res, 405, { error: 'Use POST' });
        if (procs.has(`${runId}/${instId}`)) return send(res, 409, { error: 'Espere a instância terminar para verificar.' });
        if (!run.promptRef?.verify) return send(res, 400, { error: 'Este benchmark não tem verificação automática.' });
        if (verifying.has(`${runId}/${instId}`)) return send(res, 409, { error: 'A verificação já está rodando.' });
        runVerify(run, inst);
        return send(res, 200, { ok: true });
      }
      if (action === 'rerun') {
        if (procs.has(`${runId}/${instId}`)) return send(res, 409, { error: 'Ainda está rodando' });
        if (verifying.has(`${runId}/${instId}`)) return send(res, 409, { error: 'Espere a verificação terminar.' });
        fs.rmSync(dir, { recursive: true, force: true });
        fs.mkdirSync(dir, { recursive: true });
        const providers = loadProviders();
        installFixtures(run, dir);
        for (const f of RULE_FILES) fs.writeFileSync(path.join(dir, f), run.rules);
        installSkills(inst, providers[inst.provider], dir);
        for (const f of ['log', 'raw.log']) fs.rmSync(path.join(RUNS_DIR, runId, 'logs', `${instId}.${f}`), { force: true });
        for (const k of ['costUsd', 'costEstimate', 'usage', 'turns', 'apiDurationMs', 'tokensIn', 'tokensOut', 'entry', 'exitCode', 'endedAt', 'durationMs', 'fileCount',
          'loadedContext', 'leaks', 'isolationVerified', 'askedQuestion', 'permissionDenials', 'quotaStart', 'quotaLatest', 'modelUsage', 'outputs', 'preview', 'verify']) delete inst[k];
        inst.isolation = inst.mode === 'full' ? 'none' : (providers[inst.provider].isolation?.[inst.mode] || 'partial');
        inst.cliVersion = await cliVersion(providers[inst.provider]);
        delete run.finishedAt;
        startInstance(run, inst, providers[inst.provider]);
        return send(res, 200, { ok: true });
      }
    }
    if (p.startsWith('/runs/')) return serveStatic(res, RUNS_DIR, p.slice('/runs/'.length), RUNS_HEADERS);
    return serveStatic(res, PUBLIC_DIR, p === '/' ? 'index.html' : p.slice(1));
  } catch (e) {
    console.error(e);
    return send(res, 500, { error: e.message });
  }
});

// Ao encerrar o servidor (Ctrl+C, fechar o terminal, queda), nenhum CLI filho nem processo que ele deixou rodando pode ficar órfão (CR-06).
function killAllChildren() {
  const all = [...procs.values(), ...verifying.values(), ...probes];
  procs.clear(); verifying.clear(); probes.clear(); // o handler de exit roda de novo depois do shutdown: não repetir o taskkill em pids já encerrados
  for (const c of all) killTree(c, true);
}
let shuttingDown = false;
function shutdown(sig) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`${sig}: encerrando os processos filhos`);
  killAllChildren();
  process.exit(0);
}
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) { try { process.on(sig, () => shutdown(sig)); } catch {} }
process.on('exit', killAllChildren);

// Erro inesperado nunca derruba o servidor (os CLIs em andamento seriam interrompidos): só registra.
process.on('unhandledRejection', (e) => console.error('unhandledRejection:', e));
process.on('uncaughtException', (e) => console.error('uncaughtException:', e));

// Origem separada só para os previews (outra porta = outra origem): serve apenas /runs/*, sem API nem interface.
// Assim o JS gerado roda com localStorage etc. sem alcançar a API da origem principal (a API ainda exige Origin local, CR-02).
const PREVIEW_PORT = Number(process.env.PREVIEW_PORT) || PORT + 1;
let previewOrigin = null;
const previewServer = http.createServer((req, res) => {
  if (!new Set([`localhost:${PREVIEW_PORT}`, `127.0.0.1:${PREVIEW_PORT}`]).has(String(req.headers.host || '').toLowerCase())) return send(res, 403, 'forbidden', 'text/plain');
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'method not allowed', 'text/plain');
  let p;
  try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { return send(res, 400, 'bad request', 'text/plain'); }
  if (!p.startsWith('/runs/')) return send(res, 404, 'not found', 'text/plain');
  // Só /runs/<run>/<inst>/<arquivo> de uma instância que existe, confinado à pasta dessa instância: nada de run.json, logs nem outros benchmarks (CR-01).
  const [runId, instId, ...restParts] = p.slice('/runs/'.length).split('/');
  const run = validId(runId) && validId(instId) ? getRun(runId) : null;
  if (!run || !run.instances.some((i) => i.id === instId)) return send(res, 404, 'not found', 'text/plain');
  return serveStatic(res, path.join(RUNS_DIR, runId, instId), restParts.join('/'), { 'Content-Security-Policy': 'sandbox allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-pointer-lock allow-downloads', 'X-Content-Type-Options': 'nosniff' });
});
previewServer.on('error', (e) => { previewOrigin = null; console.error(`Origem de preview indisponível na porta ${PREVIEW_PORT}: ${e.message}. Os previews continuam em /runs/ com sandbox.`); });
previewServer.listen(PREVIEW_PORT, '127.0.0.1', () => { previewOrigin = `http://127.0.0.1:${PREVIEW_PORT}`; });

// Porta ocupada (ex.: segundo clique em start.cmd) ou qualquer falha ao abrir a porta: sai com erro, sem tocar nos dados do outro servidor.
server.on('error', (e) => {
  console.error(e.code === 'EADDRINUSE' ? `A porta ${PORT} já está ocupada (EADDRINUSE). Provavelmente o Crucible já está rodando; este processo vai encerrar sem alterar nada.` : `Não foi possível iniciar o servidor: ${e.message}`);
  process.exit(1);
});
server.listen(PORT, '127.0.0.1', () => { recoverAfterRestart(); refreshRemotePricing().catch(() => {}); console.log(`Crucible rodando em http://localhost:${PORT}`); });
