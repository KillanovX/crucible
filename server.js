// Crucible — benchmark de modelos/CLIs lado a lado. Sem dependências: `node server.js`
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync, execFile, exec } = require('child_process');
const crypto = require('crypto');
const { expandHome, short, readJson, slug, shuffle } = require('./lib/util');
const { loadPricing, estimateCost, refreshRemotePricing } = require('./lib/pricing');
const { PARSERS, parseClaudeRateLimit, computeClaudeLeaks: computeClaudeLeaksBase } = require('./lib/parsers');
const computeClaudeLeaks = (inst, loaded, rawPlugins = null, userSkillNames = new Set(listSkills().map((x) => x.name))) => computeClaudeLeaksBase(inst, loaded, rawPlugins, userSkillNames);
const { makeTimeline: makeTimelineFile, readTimeline: readTimelineFile, summarizeTimeline } = require('./lib/timeline');
const { estimateRun } = require('./lib/estimate');

const ROOT = __dirname;
const RUNS_DIR = path.join(ROOT, 'runs');
const DATA_DIR = path.join(ROOT, 'data');
const PUBLIC_DIR = path.join(ROOT, 'public');
const SKILLS_DIR = path.join(ROOT, 'skills');
const QUOTA_LOG = path.join(DATA_DIR, 'quota-log.jsonl');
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
    if (!err && key === 'antigravity') { if (startupQuotaEnabled()) refreshAgyQuota({ startup: true }); refreshAgyModels(); }
    if (!err && key === 'codex' && startupQuotaEnabled()) refreshCodexQuota({ startup: true });
    if (!err && key === 'claude') startupClaudeQuota();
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
    // Os waiters sempre recebem uma resposta: a leitura ou null (falhou / sem dados). Assim quem espera não fica preso.
    const fail = () => { for (const cb of waiters) { try { cb(null); } catch {} } };
    if (err || !stdout) return fail();
    let data;
    try { data = JSON.parse(stdout)?.command?.data; } catch { return fail(); }
    if (!data?.groups) return fail();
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
    } else fail();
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

// Monta os argumentos do CLI. Turnos seguintes (conversa em vários turnos) usam `continue`: `extra` entra no lugar de {continueArgs};
// `args` substitui a lista inteira (ex.: `codex exec resume`). {sessionId} é a sessão capturada pelo parser no turno anterior.
// {extraArgs}: flags por instância (plugins, fast, sandbox, agent...) e o anexo do prompt no OpenCode.
function buildArgs(p, inst, prompt, permissions, { turn = 0, sessionId = '', promptFile = '', runDir = '' } = {}) {
  const cont = turn > 0 ? p.continue || {} : null;
  const fill = (s) => s.replaceAll('{model}', inst.model || '').replaceAll('{effort}', inst.effort || '').replaceAll('{sessionId}', sessionId || '')
    .replaceAll('{promptFile}', promptFile).replaceAll('{prompt}', prompt);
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
    // Primeiro turno: o prompt vai anexado (prompt.md do benchmark). Turnos seguintes: o pedido curto vai como argumento.
    if (p.promptVia === 'file-or-arg' && runDir && turn === 0) {
      extra.push('-f', path.join(runDir, 'prompt.md'), 'Execute todas as instrucoes descritas no arquivo prompt.md anexado.');
    } else if (p.promptVia === 'file-or-arg' && turn > 0) {
      extra.push(prompt);
    }
  }

  const basePerms = (cont?.permissionArgs || p.permissionArgs)?.[permissions] || [];
  const permArgs = opts.plan
    ? (inst.provider === 'claude' ? ['--permission-mode', 'plan'] : inst.provider === 'antigravity' ? ['--mode', 'plan'] : basePerms)
    : basePerms;
  const template = cont?.args || p.args;

  const out = [];
  let placedExtra = false;
  const hasExplicitPlugins = inst.provider === 'claude' && Array.isArray(inst.plugins) && inst.plugins.length > 0;
  for (const a of template) {
    if (a === '{modelArgs}') { if (inst.model) out.push(...(p.modelArgs || []).map(fill)); }
    else if (a === '{effortArgs}') { if (inst.effort) out.push(...(p.effortArgs || []).map(fill)); }
    else if (a === '{permissionArgs}') out.push(...permArgs.map(fill));
    else if (a === '{modeArgs}') {
      const mArgs = (p.modeArgs?.[inst.mode] || []).filter((x) => !(hasExplicitPlugins && inst.mode === 'pure' && x === '--disable-slash-commands'));
      out.push(...mArgs.map(fill));
    }
    else if (a === '{continueArgs}') { if (cont) out.push(...(cont.extra || []).map(fill)); }
    else if (a === '{extraArgs}') { out.push(...extra); placedExtra = true; }
    else out.push(fill(a));
  }
  if (!placedExtra && extra.length) out.push(...extra);
  return out;
}
// O provider consegue continuar a conversa? (sem `continue` no providers.json, só turno único)
const canContinue = (p) => !!(p.continue && (p.continue.args || p.continue.extra));

function diagnostics() {
  const out = {};
  for (const [key, p] of Object.entries(loadProviders())) {
    out[key] = (p.globalContext || []).map((g) => ({ ...g, exists: fs.existsSync(expandHome(g.path)) }));
  }
  return out;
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

// Rótulo cego: A..Z, depois AA, AB... (com 10 repetições passa fácil de 26 instâncias).
const blindName = (idx) => { let s = ''; for (let n = idx + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return `Modelo ${s}`; };
// Turnos seguintes da conversa: até 5, cada um com até 20 mil caracteres. Vazios são ignorados.
const cleanFollowUps = (list) => (Array.isArray(list) ? list : []).map((t) => String(t ?? '').trim()).filter(Boolean).slice(0, 5).map((t) => t.slice(0, 20000));

async function createRun({ prompt, rules, instances, settings, promptId, followUps, held = false, suiteId = null }) {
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
    // 0 = sem limite. Só vale na execução paralela (a sequencial é sempre uma por vez).
    maxParallel: Math.max(0, Math.min(20, Math.round(Number(settings?.maxParallel)) || 0)),
  };
  const turns = cleanFollowUps(followUps);

  const reject = (msg) => { fs.rmSync(runDir, { recursive: true, force: true }); throw Object.assign(new Error(msg), { status: 400 }); };
  for (const key of new Set(instances.map((i) => i.provider))) {
    if (!providers[key]) reject(`Ferramenta desconhecida: ${key}. Confira providers.json.`);
    if (turns.length && !canContinue(providers[key])) reject(`${providers[key].label} não sabe continuar uma conversa. Tire os turnos seguintes ou essa ferramenta.`);
  }
  const versions = {};
  for (const key of new Set(instances.map((i) => i.provider))) versions[key] = await cliVersion(providers[key]);
  turns.forEach((t, k) => fs.writeFileSync(path.join(runDir, `turno-${k + 2}.md`), t));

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
      id: iid, group, slot: i.gi, rep: i.rep, repTotal: s.repeats, provider: i.provider, providerLabel: p.label, model: i.model || '', modelLabel, effort: i.effort || '',
      mode, skills, options, ...(plugins !== null ? { plugins } : {}),
      isolation: mode === 'full' ? 'none' : (p.isolation?.[mode] || 'partial'), isolationVerified: false, leaks: [],
      cliVersion: versions[i.provider], status: 'queued',
      ...(p.billing ? { billing: p.billing } : {}), // agy: cota de assinatura, não cobrança por token
    };
  });
  shuffle(built).forEach((inst, idx) => { inst.blindLabel = blindName(idx); inst.blindOrder = idx; });

  const run = { id, prompt, rules, settings: s, createdAt: now.toISOString(), instances: built, quota: {}, promptRef,
    ...(turns.length ? { followUps: turns } : {}), ...(suiteId ? { suiteId } : {}), ...(held ? { held: true } : {}) };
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
      if (q && !run.agyQuota?.start && !run.finishedAt) updateRun(run, { agyQuota: { start: q, end: run.agyQuota?.end || null } });
    });
  }
  saveRun(run);
  pump(run);
  return run;
}

// Prepara a pasta de uma instância (fixtures, regras e skills), como no início do benchmark.
function prepareInstanceDir(run, inst, p) {
  const dir = path.join(RUNS_DIR, run.id, inst.id);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  installFixtures(run, dir);
  for (const f of RULE_FILES) fs.writeFileSync(path.join(dir, f), run.rules);
  if (p) installSkills(inst, p, dir);
}
// Campos de resultado de uma execução; apagados quando a instância é retomada do zero.
const RESULT_FIELDS = ['costUsd', 'costEstimate', 'usage', 'turns', 'apiDurationMs', 'tokensIn', 'tokensOut', 'entry', 'exitCode', 'endedAt', 'durationMs', 'fileCount',
  'loadedContext', 'leaks', 'isolationVerified', 'askedQuestion', 'permissionDenials', 'quotaStart', 'quotaLatest', 'modelUsage', 'outputs', 'preview', 'verify',
  'sessionId', 'turn', 'turnTotal', 'toolStats', 'startedAt', 'pid', 'command', 'score', 'notes', 'checks', 'checkScore'];

// Retomar: roda de novo a mesma instância do zero, na mesma pasta (para instâncias interrompidas por queda do servidor).
async function resetInstance(run, inst) {
  const providers = loadProviders();
  const p = providers[inst.provider];
  prepareInstanceDir(run, inst, p);
  for (const f of ['log', 'raw.log', 'timeline.jsonl']) fs.rmSync(path.join(RUNS_DIR, run.id, 'logs', `${inst.id}.${f}`), { force: true });
  for (const k of RESULT_FIELDS) delete inst[k];
  inst.leaks = [];
  inst.isolationVerified = false;
  inst.isolation = inst.mode === 'full' ? 'none' : (p?.isolation?.[inst.mode] || 'partial');
  if (p) inst.cliVersion = await cliVersion(p);
  inst.status = 'queued';
  delete run.finishedAt;
}

// Nova repetição: mesma configuração, pasta nova; a execução anterior fica guardada e entra na média e no desvio.
async function addRepetition(run, src) {
  const providers = loadProviders();
  const p = providers[src.provider];
  if (!p) throw Object.assign(new Error(`Ferramenta desconhecida: ${src.provider}. Confira providers.json.`), { status: 400 });
  const group = src.group || src.id;
  const same = run.instances.filter((i) => (i.group || i.id) === group);
  const rep = Math.max(...same.map((i) => i.rep || 1)) + 1;
  let id = `${group}-r${rep}`;
  for (let n = 2; run.instances.some((i) => i.id === id); n++) id = `${group}-r${rep}-${n}`;
  const blindOrder = Math.max(...run.instances.map((i) => i.blindOrder ?? 0)) + 1;
  const inst = {
    id, group, slot: src.slot, rep, repTotal: same.length + 1, provider: src.provider, providerLabel: p.label, model: src.model, modelLabel: src.modelLabel,
    effort: src.effort, mode: src.mode, skills: [...(src.skills || [])], isolation: src.mode === 'full' ? 'none' : (p.isolation?.[src.mode] || 'partial'),
    isolationVerified: false, leaks: [], cliVersion: await cliVersion(p), status: 'queued', blindLabel: blindName(blindOrder), blindOrder,
    ...(p.billing ? { billing: p.billing } : {}),
  };
  for (const i of same) { i.repTotal = same.length + 1; if (i.rep == null) i.rep = 1; }
  // Logo depois da última execução do mesmo grupo: a ordem do array é a ordem dos cards.
  const last = run.instances.lastIndexOf(same[same.length - 1]);
  run.instances.splice(last + 1, 0, inst);
  prepareInstanceDir(run, inst, p);
  delete run.finishedAt;
  return inst;
}

function installSkills(inst, p, dir) {
  if (inst.mode !== 'skills' || !inst.skills.length) return;
  const target = path.join(dir, p.skillDir || '.agents/skills');
  for (const sid of inst.skills) {
    const sk = resolveSkill(sid);
    if (sk) fs.cpSync(sk.dir, path.join(target, sk.name), { recursive: true });
  }
}

// ---------- fila ----------
// Uma fila por benchmark: inicia as instâncias "queued" na ordem cega (aleatória, para ninguém ter vantagem sistemática de ir
// primeiro) até o limite de simultâneas. Sequencial = limite 1. Repetições novas e retomadas entram na mesma fila.
// Benchmark em espera (próximo da suíte) não inicia nada até ser liberado.
function limitOf(run) {
  if (run.settings?.schedule === 'sequential') return 1;
  const n = Number(run.settings?.maxParallel);
  return n > 0 ? n : Infinity;
}
function pump(run) {
  if (run.held || shuttingDown) return;
  const providers = loadProviders();
  const limit = limitOf(run);
  const queue = run.instances.filter((i) => i.status === 'queued').sort((a, b) => a.blindOrder - b.blindOrder);
  for (const inst of queue) {
    if (inst.status !== 'queued') continue; // uma falha imediata pode ter chamado pump de novo no meio do laço
    if (run.instances.filter((i) => i.status === 'running').length >= limit) break;
    startInstance(run, inst, providers[inst.provider], () => pump(run));
  }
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
// Cada turno da conversa tem as próprias chamadas; o total final que o CLI informa no fim do turno substitui as parciais daquele turno.
function makeTracker(run, inst) {
  const calls = new Map();  // `${turno}:${id}` -> parcial
  const totals = new Map(); // turno -> { part, n }
  let timer = null;
  const ZERO = { input: 0, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0, output: 0, thinking: 0 };
  const publish = () => {
    timer = null;
    const u = { ...ZERO, calls: 0 };
    const add = (c) => { for (const k of Object.keys(ZERO)) u[k] += c[k] || 0; };
    for (const [key, c] of calls) { if (totals.has(key.slice(0, key.indexOf(':')))) continue; add(c); u.calls++; }
    for (const { part, n } of totals.values()) { add(part); u.calls += n; }
    updateInst(run, inst, {
      usage: u,
      tokensIn: u.input + u.cacheRead + u.cacheWrite5m + u.cacheWrite1h,
      tokensOut: u.output + u.thinking,
      costEstimate: estimateCost(inst.model, u, inst.startedAt),
    });
  };
  const tracker = {
    set(turn, id, part) {
      const key = `${turn}:${id}`;
      const prev = calls.get(key) || {};
      const merged = { ...prev };
      for (const [k, v] of Object.entries(part)) merged[k] = Math.max(prev[k] || 0, v || 0);
      calls.set(key, merged);
      if (!timer) timer = setTimeout(publish, 1000);
    },
    totals(turn, part) {
      const t = String(turn);
      let n = 0; for (const k of calls.keys()) if (k.startsWith(t + ':')) n++;
      totals.set(t, { part: { ...ZERO, ...part }, n });
      clearTimeout(timer); publish();
    },
    flush() { if (timer) { clearTimeout(timer); publish(); } },
    forTurn(turn) { return { set: (id, part) => tracker.set(turn, id, part), totals: (part) => tracker.totals(turn, part) }; },
  };
  return tracker;
}

// ---------- linha do tempo ----------
// Detalhes em lib/timeline.js; aqui só o caminho do arquivo de cada instância.
const timelineFile = (runId, instId) => path.join(RUNS_DIR, runId, 'logs', `${instId}.timeline.jsonl`);
const makeTimeline = (run, inst) => makeTimelineFile(timelineFile(run.id, inst.id));
const readTimeline = (runId, instId) => readTimelineFile(timelineFile(runId, instId));

function startInstance(run, inst, p, onDone = () => {}) {
  const key = `${run.id}/${inst.id}`;
  const dir = path.join(RUNS_DIR, run.id, inst.id);
  const logPath = path.join(RUNS_DIR, run.id, 'logs', `${inst.id}.log`);
  const rawPath = path.join(RUNS_DIR, run.id, 'logs', `${inst.id}.raw.log`);
  const log = fs.createWriteStream(logPath, { flags: 'a' });
  const raw = fs.createWriteStream(rawPath, { flags: 'a' });
  const runDir = path.join(RUNS_DIR, run.id);
  const writeLog = (line) => {
    line = String(line).replace(/\s+$/, '');
    if (!line) return;
    log.write(line + '\n');
    broadcast({ type: 'log', runId: run.id, instanceId: inst.id, line });
  };
  // Conversa em vários turnos: o prompt principal e depois cada turno seguinte, na mesma sessão do CLI.
  const prompts = [run.prompt, ...(run.followUps || [])];
  updateInst(run, inst, { status: 'running', startedAt: new Date().toISOString(), turn: 1, turnTotal: prompts.length });
  const tracker = makeTracker(run, inst);
  const tl = makeTimeline(run, inst);
  const parts = []; // métricas que o CLI informa por turno da conversa (custo, turnos do agente...), somadas na instância
  let lastText = '';
  let asked = false;
  if (!p) {
    writeLog(`Falha ao iniciar: a ferramenta "${inst.provider}" não está mais em providers.json.`);
    return finalize('error', null);
  }
  const activeOpts = Object.entries(inst.options || {}).filter(([, v]) => v).map(([k, v]) => (v === true ? k : `${k}=${v}`));
  writeLog(`· modo: ${inst.mode}${inst.skills.length ? ` (${inst.skills.join(', ')})` : ''}${activeOpts.length ? ` · flags: ${activeOpts.join(', ')}` : ''} · isolamento: ${inst.isolation} · permissões: ${run.settings.permissions} · CLI ${inst.cliVersion}`);
  runTurn(0);

  function report(k, patch) {
    const SUM = ['costUsd', 'turns', 'apiDurationMs', 'permissionDenials'];
    parts[k] = { ...parts[k] };
    const out = {};
    for (const [f, v] of Object.entries(patch)) { if (SUM.includes(f) || f === 'modelUsage') parts[k][f] = v; else out[f] = v; }
    for (const f of SUM) if (parts.some((x) => x?.[f] != null)) out[f] = parts.reduce((a, x) => a + (x?.[f] || 0), 0);
    const mu = {};
    for (const x of parts) for (const [m, v] of Object.entries(x?.modelUsage || {})) {
      const o = (mu[m] ||= { in: 0, out: 0, cost: 0 }); o.in += v.in || 0; o.out += v.out || 0; o.cost += v.cost || 0;
    }
    if (Object.keys(mu).length) out.modelUsage = mu;
    updateInst(run, inst, out);
  }

  function runTurn(k) {
    const prompt = prompts[k];
    if (k > 0) {
      if (!canContinue(p)) { writeLog(`aviso: ${p.label} não sabe continuar uma conversa; os turnos seguintes não rodaram.`); return finalize('error', null); }
      if (p.continue.needsSession && !inst.sessionId) { writeLog('aviso: o CLI não informou o id da sessão no turno anterior; não dá para continuar a conversa.'); return finalize('error', null); }
      updateInst(run, inst, { turn: k + 1 });
      writeLog(`— turno ${k + 1} de ${prompts.length}`);
    }
    // promptVia "file": o prompt vai num arquivo temporário fora do workspace (não vira saída da instância).
    const promptFile = p.promptVia === 'file' ? path.join(os.tmpdir(), `modelmark-prompt-${process.pid}-${Date.now()}-${k}.md`) : '';
    if (promptFile) fs.writeFileSync(promptFile, prompt);
    const args = buildArgs(p, inst, prompt, run.settings.permissions, { turn: k, sessionId: inst.sessionId, promptFile, runDir });
    const shownCmd = `${p.command} ${args.map((a) => (prompt && a.includes(prompt) ? a.replace(prompt, '<prompt>') : a)).join(' ')}`;
    writeLog(`$ ${shownCmd}${p.promptVia === 'stdin' ? '  < prompt via stdin' : ''}`);
    let child;
    try {
      // shell:true é necessário para .cmd/.ps1 no Windows; nesses casos o prompt vai por stdin, nunca pela linha de comando.
      const spawnArgs = p.shell ? args.map((a) => (/[\s"&|<>^]/.test(a) ? `"${a.replace(/"/g, '""')}"` : a)) : args;
      const childEnv = inst.provider === 'antigravity' ? cleanChildEnv() : { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1' };
      child = spawn(p.command, spawnArgs, { cwd: dir, shell: !!p.shell, windowsHide: true, detached: !IS_WIN, env: childEnv });
    } catch (e) {
      writeLog(`Falha ao iniciar: ${e.message}`);
      if (promptFile) fs.rmSync(promptFile, { force: true });
      return finalize('error', null);
    }
    procs.set(key, child);
    updateInst(run, inst, k === 0 ? { pid: child.pid, command: shownCmd } : { pid: child.pid });
    tl.turn = k;
    tl.mark('turn-start');
    const turnStart = Date.now();

    const timer = setTimeout(() => {
      writeLog(`tempo limite de ${run.settings.timeoutMin} min atingido`);
      killInstance(run, inst, 'timeout');
    }, run.settings.timeoutMin * 60000);

    if (p.promptVia === 'stdin') child.stdin.end(prompt);
    else child.stdin.end();

    // Contexto compartilhado pelos parsers
    const ctx = {
      run, inst, writeLog, tracker: tracker.forTurn(k), tl,
      report: (patch) => report(k, patch),
      onQuota: (q) => {
        recordQuota('claude', q, { runId: run.id, instanceId: inst.id });
        report(k, { quotaLatest: q, ...(inst.quotaStart ? {} : { quotaStart: q }) });
        updateRun(run, { quota: { start: run.quota?.start || q, end: q, endSource: 'instância' } });
      },
      computeLeaks: (inst, loaded, rawPlugins) => computeClaudeLeaks(inst, loaded, rawPlugins, new Set(listSkills().map((x) => x.name))),
      setSession: (id) => { if (id && String(id) !== inst.sessionId) updateInst(run, inst, { sessionId: String(id) }); },
      onText: (t) => { if (t && t.trim()) lastText = t.slice(-800); },
      markAsked: (why) => { if (!asked) { asked = true; writeLog(`pergunta: tentou perguntar ao usuário (${why})`); } },
    };
    const parser = PARSERS[p.parser];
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
      if (parse.end) parse.end();
      tracker.flush();
      procs.delete(key);
      if (promptFile) fs.rmSync(promptFile, { force: true });
      tl.closeAll();
      tl.mark('turn-end', { code });
      writeLog(`— processo terminou (código ${code}) em ${((Date.now() - turnStart) / 1000).toFixed(1)}s`);
      if (['cancelled', 'timeout'].includes(inst.status)) return finalize(inst.status, code);
      if (code !== 0) return finalize('error', code);
      if (k + 1 < prompts.length) return runTurn(k + 1);
      finalize('done', code);
    });
  }

  function finalize(status, code) {
    procs.delete(key);
    const endedAt = new Date().toISOString();
    const durationMs = new Date(endedAt) - new Date(inst.startedAt);
    const endsWithQuestion = /\?["'”)\]*_\s]*$/.test(lastText.trim());
    if (endsWithQuestion) writeLog('pergunta: a instância terminou com uma pergunta em vez de concluir');
    if (prompts.length > 1) writeLog(`— conversa terminou em ${(durationMs / 1000).toFixed(1)}s`);
    log.end(); raw.end();
    const toolStats = tl.summary();
    updateInst(run, inst, { status, exitCode: code, endedAt, durationMs, ...outputsPatch(run, inst), askedQuestion: asked || endsWithQuestion, toolStats });
    if (status !== 'cancelled') runVerify(run, inst);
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

// ---------- leituras de cota fora das instâncias ----------
// Sonda do Claude: uma chamada mínima ao Haiku ("Reply with OK.") só para receber o `rate_limit_event`, que é a única
// forma de ler a cota do Claude Code. ATENÇÃO: a sonda GASTA um pouco da cota de 5 horas do usuário (o custo equivalente
// em API fica em probe.costUsd). Por isso roda só no fim de benchmarks com Claude, no início do servidor quando a leitura
// anterior está velha (desligável, ver quotaSettings) e quando o usuário pede (POST /api/quota/refresh).
const QUOTA_PROBE_ARGS = ['-p', '--model', 'claude-haiku-5-5', '--effort', 'low', '--setting-sources', 'project', '--strict-mcp-config', '--disable-slash-commands', '--output-format', 'stream-json', '--verbose'];
let claudeProbeInFlight = false;
const claudeProbeWaiters = [];
// onDone({ quota, probe }): quota = leitura (ou null se o CLI não informou), probe = { at, costUsd }. Pedidos feitos com uma
// sonda em andamento esperam por ela em vez de abrir outra (mesma proteção do refreshAgyQuota). Devolve false se só entrou na espera.
function probeClaudeQuota(ctx = {}, onDone) {
  if (typeof onDone === 'function') claudeProbeWaiters.push(onDone);
  if (claudeProbeInFlight) return false;
  claudeProbeInFlight = true;
  const probe = { at: new Date().toISOString() };
  let quota = null, settled = false, cwd = null, child = null, probeTimer = null;
  const settle = () => {
    if (settled) return;
    settled = true; claudeProbeInFlight = false;
    clearTimeout(probeTimer);
    if (child) probes.delete(child);
    if (cwd) fs.rm(cwd, { recursive: true, force: true }, () => {});
    for (const cb of claudeProbeWaiters.splice(0)) { try { cb({ quota, probe }); } catch {} }
  };
  try {
    cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'crucible-probe-'));
    child = spawn('claude', QUOTA_PROBE_ARGS, { cwd, shell: true, windowsHide: true, detached: !IS_WIN });
  } catch { settle(); return true; }
  probes.add(child);
  probeTimer = setTimeout(() => killTree(child), 120000); // a sonda não pode ficar presa para sempre
  let buf = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (c) => {
    buf += c; let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const l = buf.slice(0, i); buf = buf.slice(i + 1);
      let m; try { m = JSON.parse(l); } catch { continue; }
      if (m.type === 'rate_limit_event' && m.rate_limit_info) {
        quota = parseClaudeRateLimit(m.rate_limit_info);
        recordQuota('claude', quota, { ...ctx, probe: true });
      }
      if (m.type === 'result') probe.costUsd = m.total_cost_usd;
    }
  });
  child.on('error', settle);
  child.on('close', settle);
  child.stdin.on('error', () => {});
  child.stdin.end('Reply with OK.');
  return true;
}

// Configuração das leituras de cota: data/quota.json (local, não versionado), ex.: { "claudeStartupProbe": false, "staleMin": 15 }.
// A env var CRUCIBLE_STARTUP_QUOTA=0 desliga TODAS as leituras no início (Claude, agy e Codex). Os testes usam isso para
// nunca chamar um CLI real (scripts/tests/_helper.js).
const QUOTA_SETTINGS_FILE = path.join(DATA_DIR, 'quota.json');
function quotaSettings() {
  let s = {};
  try { s = readJson(QUOTA_SETTINGS_FILE) || {}; } catch {}
  const staleMin = Number(s.staleMin);
  const pollMin = Number(s.pollMin);
  return { claudeStartupProbe: s.claudeStartupProbe !== false, staleMin: Number.isFinite(staleMin) && staleMin > 0 ? staleMin : 15, pollMin: Number.isFinite(pollMin) && pollMin > 0 ? pollMin : 5 };
}
const startupQuotaEnabled = () => !/^(0|false|off|no|nao|não)$/i.test(String(process.env.CRUCIBLE_STARTUP_QUOTA ?? '').trim());
// A leitura do Claude está velha? Sem leitura, mais antiga que staleMin, ou alguma janela já passou do horário de reset.
function claudeQuotaStale(q, now = Date.now(), staleMin = 15) {
  const at = q?.at ? Date.parse(q.at) : NaN;
  if (!Number.isFinite(at) || now - at > staleMin * 60000) return true;
  return claudeWindowExpired(q, now);
}
const claudeWindowExpired = (q, now = Date.now()) =>
  !!q && Object.values(q.windows || {}).some((w) => Number.isFinite(w?.resetsAt) && w.resetsAt * 1000 <= now);
// Polling contínuo de cota (sem rodar benchmark): agy e codex não gastam cota e atualizam periodicamente (padrão 5 min).
// Claude só re-lê automaticamente quando uma janela já lida passa do horário de reset (resetsAt), além do startup e do botão Atualizar.
function startQuotaPolling() {
  if (!startupQuotaEnabled()) return;
  const envMs = Number(process.env.CRUCIBLE_QUOTA_POLL_MS);
  const ms = Number.isFinite(envMs) && envMs >= 1000 ? envMs : quotaSettings().pollMin * 60000;
  const timer = setInterval(() => {
    if (availability.antigravity) refreshAgyQuota({ poll: true });
    if (availability.codex) refreshCodexQuota({ poll: true });
    if (availability.claude && quotaSettings().claudeStartupProbe && claudeWindowExpired(latestQuota.claude)) {
      probeClaudeQuota({ poll: true });
    }
  }, ms);
  if (timer.unref) timer.unref();
}
function startupClaudeQuota() {
  if (!startupQuotaEnabled()) return;
  const cfg = quotaSettings();
  if (!cfg.claudeStartupProbe || !claudeQuotaStale(latestQuota.claude, Date.now(), cfg.staleMin)) return;
  probeClaudeQuota({ startup: true }); // gasta um pouco da cota de 5 h (ver comentário da sonda)
}

// Codex: o `codex app-server` (JSON-RPC por stdio) tem o método account/rateLimits/read, que consulta os limites de uso da
// conta ChatGPT sem chamar modelo nenhum (não gasta tokens nem cota). Com login por API key não há limites: nada é gravado.
let codexQuotaInFlight = false;
const codexQuotaWaiters = [];
const codexWindowsFrom = (byId) => {
  const windows = {};
  for (const [limitId, snap] of Object.entries(byId || {})) {
    for (const slot of ['primary', 'secondary']) {
      const w = snap?.[slot];
      if (!w || !Number.isFinite(w.usedPercent)) continue;
      windows[`${limitId}.${slot}`] = { limitId, limitName: snap.limitName || null, slot, utilization: w.usedPercent / 100, windowMins: w.windowDurationMins ?? null, resetsAt: w.resetsAt ?? null };
    }
  }
  return windows;
};
function refreshCodexQuota(ctx = {}, onDone) {
  if (typeof onDone === 'function') codexQuotaWaiters.push(onDone);
  if (codexQuotaInFlight) return;
  codexQuotaInFlight = true;
  let child, timer, buf = '', entry = null, settled = false;
  const settle = () => {
    if (settled) return;
    settled = true; codexQuotaInFlight = false;
    clearTimeout(timer);
    // Fecha o stdin (o app-server encerra sozinho) e só força o fim da árvore se ele ainda estiver vivo 3 s depois.
    if (child && child.exitCode === null && child.signalCode === null) {
      try { child.stdin.end(); } catch {}
      setTimeout(() => { if (child.exitCode === null && child.signalCode === null) killTree(child); }, 3000).unref();
    }
    for (const cb of codexQuotaWaiters.splice(0)) { try { cb(entry); } catch {} }
  };
  try { child = spawn(loadProviders().codex?.command || 'codex', ['app-server'], { shell: true, windowsHide: true, detached: !IS_WIN, env: cleanChildEnv() }); }
  catch { settle(); return; }
  probes.add(child);
  timer = setTimeout(settle, 20000);
  const send = (o) => { try { child.stdin.write(JSON.stringify(o) + '\n'); } catch {} };
  child.stdin.on('error', () => {});
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (c) => {
    buf += c; let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const l = buf.slice(0, i); buf = buf.slice(i + 1);
      let m; try { m = JSON.parse(l); } catch { continue; }
      if (m.id === 1) {
        if (m.error) return settle();
        send({ method: 'initialized' });
        send({ id: 2, method: 'account/rateLimits/read', params: { excludeResetCreditDetails: true } });
      } else if (m.id === 2) {
        const r = m.result;
        const byId = r?.rateLimitsByLimitId || (r?.rateLimits ? { [r.rateLimits.limitId || 'codex']: r.rateLimits } : {});
        const windows = codexWindowsFrom(byId);
        if (Object.keys(windows).length) {
          const planType = Object.values(byId).find((x) => x?.planType)?.planType || null;
          entry = { at: new Date().toISOString(), planType, ordinaryUsageAllowed: r.ordinaryUsageAllowed ?? null, windows };
          recordQuota('codex', entry, ctx);
        }
        return settle();
      }
    }
  });
  child.on('error', settle);
  child.on('close', () => { probes.delete(child); settle(); });
  send({ id: 1, method: 'initialize', params: { clientInfo: { name: 'crucible', version: '1.0' } } });
}

// ---------- fim do benchmark: leitura final de cota ----------
function onRunFinished(run) {
  if (run.finishedAt) return;
  updateRun(run, { finishedAt: new Date().toISOString() });
  if (run.suiteId) setImmediate(() => advanceSuite(run.suiteId)); // depois do laço que cancelou/terminou as instâncias
  if (run.instances.some((i) => i.provider === 'antigravity')) {
    refreshAgyQuota({ runId: run.id, phase: 'end' }, (q) => q && updateRun(run, { agyQuota: { start: run.agyQuota?.start || null, end: q } }));
  }
  if (run.instances.some((i) => i.provider === 'codex')) refreshCodexQuota({ runId: run.id, phase: 'end' });
  if (run.instances.some((i) => i.provider === 'opencode')) refreshOpenCodeCache();
  if (!run.settings.measureQuota || !run.instances.some((i) => i.provider === 'claude' && i.startedAt)) return;
  // Uma chamada mínima ao Haiku só para ler a cota DEPOIS do benchmark (a leitura das instâncias acontece no início de cada uma).
  probeClaudeQuota({ runId: run.id }, ({ quota, probe }) => {
    if (quota) updateRun(run, { quota: { start: run.quota?.start || null, end: quota, endSource: 'leitura final' } });
    updateRun(run, { probe });
  });
}

function killInstance(run, inst, status) {
  const child = procs.get(`${run.id}/${inst.id}`);
  if (!child) {
    if (inst.status === 'queued') {
      updateInst(run, inst, { status });
      // Cancelar a última da fila também encerra o benchmark (e libera o próximo da suíte).
      if (!run.held && !run.instances.some((i) => ACTIVE.has(i.status))) onRunFinished(run);
      return true;
    }
    return false;
  }
  updateInst(run, inst, { status });
  killTree(child, false, true);
  return true;
}

// ---------- suítes ----------
// Uma suíte roda vários prompts da biblioteca com as mesmas instâncias e regras: um benchmark por prompt, um depois do outro
// (o próximo fica em espera, `held`, até o anterior terminar). O placar junta os benchmarks pela posição da configuração (`slot`).
const SUITES_DIR = path.join(ROOT, 'suites');
fs.mkdirSync(SUITES_DIR, { recursive: true });
const suiteFile = (id) => path.join(SUITES_DIR, `${id}.json`);
function readSuite(id) {
  if (!validId(id)) return null;
  try { const s = readJson(suiteFile(id)); return s && s.id === id ? s : null; } catch { return null; }
}
const saveSuite = (s) => writeFileAtomic(suiteFile(s.id), JSON.stringify(s, null, 2));
const allSuites = () => fs.readdirSync(SUITES_DIR).filter((f) => f.endsWith('.json')).map((f) => readSuite(f.slice(0, -5))).filter(Boolean)
  .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

async function createSuite({ promptIds, instances, settings, rules, followUps, name }) {
  const lib = loadPrompts();
  const prompts = [...new Set(Array.isArray(promptIds) ? promptIds : [])].map((id) => lib.find((p) => p.id === id)).filter(Boolean);
  if (!prompts.length) throw Object.assign(new Error('Escolha ao menos um prompt da biblioteca.'), { status: 400 });
  if (prompts.length > 30) throw Object.assign(new Error('Uma suíte aceita até 30 prompts.'), { status: 400 });
  const now = new Date();
  const stamp = now.toISOString().slice(0, 16).replace('T', '_').replace(':', '');
  const title = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 80) || `Suíte de ${prompts.length} prompts`;
  let id = `${stamp}-suite-${slug(title, 24)}`;
  for (let n = 2; fs.existsSync(suiteFile(id)); n++) id = `${stamp}-suite-${slug(title, 24)}-${n}`;
  const runIds = [];
  for (const p of prompts) {
    const run = await createRun({ prompt: p.prompt, rules, instances, settings, promptId: p.id, followUps, held: true, suiteId: id });
    runIds.push(run.id);
  }
  const suite = { id, name: title, createdAt: now.toISOString(), promptIds: prompts.map((p) => p.id), runIds, instances, settings: getRun(runIds[0]).settings };
  saveSuite(suite);
  advanceSuite(id);
  return suite;
}
// Libera o próximo benchmark da suíte quando nenhum está rodando.
function advanceSuite(id) {
  const suite = readSuite(id);
  if (!suite || suite.cancelledAt) return;
  for (const rid of suite.runIds) {
    const run = getRun(rid);
    if (!run) continue;
    const hasQueued = run.instances.some((i) => i.status === 'queued');
    if (run.held) {
      run.held = false;
      saveRun(run);
      broadcast({ type: 'runs' });
      if (hasQueued) { pump(run); return; }
      continue;
    }
    if (run.instances.some((i) => ACTIVE.has(i.status))) return; // ainda rodando
  }
}
function cancelSuite(suite) {
  suite.cancelledAt = new Date().toISOString();
  saveSuite(suite);
  for (const rid of suite.runIds) {
    const run = getRun(rid);
    if (!run) continue;
    run.instances.forEach((i) => killInstance(run, i, 'cancelled'));
  }
}
// Retomar: instâncias interrompidas pela queda do servidor e as canceladas antes de começar voltam para a fila, na ordem da suíte.
async function resumeSuite(suite) {
  delete suite.cancelledAt;
  saveSuite(suite);
  for (const rid of suite.runIds) {
    const run = getRun(rid);
    if (!run) continue;
    const todo = run.instances.filter((i) => i.status === 'interrupted' || (i.status === 'cancelled' && !i.startedAt));
    if (!todo.length) continue;
    for (const inst of todo) await resetInstance(run, inst);
    if (!run.instances.some((i) => i.status === 'running')) run.held = true;
    saveRun(run);
  }
  advanceSuite(suite.id);
}
function suiteDetail(suite) {
  const runs = suite.runIds.map(getRun).filter(Boolean).map((r) => ({
    id: r.id, name: r.name, title: r.promptRef?.title, promptId: r.promptRef?.id, type: r.promptRef?.type || null, hasVerify: !!r.promptRef?.verify,
    checkTotal: r.promptRef?.checklist?.length || 0, createdAt: r.createdAt, finishedAt: r.finishedAt || null, held: !!r.held,
    instances: r.instances.map((i) => ({
      id: i.id, slot: i.slot, group: i.group, rep: i.rep, status: i.status, startedAt: i.startedAt, provider: i.provider, providerLabel: i.providerLabel, model: i.model, modelLabel: i.modelLabel,
      effort: i.effort, mode: i.mode, skills: i.skills, costUsd: i.costUsd, costEstimate: i.costEstimate, billing: i.billing, durationMs: i.durationMs, tokensIn: i.tokensIn, tokensOut: i.tokensOut,
      verify: i.verify ? { status: i.verify.status, passed: i.verify.passed, total: i.verify.total } : null, checkScore: i.checkScore, score: i.score,
    })),
  }));
  return { ...suite, runs };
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
        toolCalls: i.toolStats?.calls ?? null, turnTotal: i.turnTotal || 1, suiteId: r.suiteId || null,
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
async function createShare(run, { blind, includeLogs, publish, days, voting }) {
  voting = !!(publish && voting); // votar só faz sentido no link (o zip abre offline, sem servidor)
  const shareId = crypto.randomBytes(4).toString('hex');
  const folder = `${run.id}--${blind ? 'cego' : 'identificado'}--${shareId}`;
  const dir = path.join(SHARES_DIR, folder);
  fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });
  const order = blind ? shuffle(run.instances) : run.instances;
  const mapping = {};
  const items = order.map((inst, k) => {
    const key = blind ? `modelo-${blindName(k).slice(7).toLowerCase()}` : inst.id;
    mapping[key] = inst.id;
    const src = path.join(RUNS_DIR, run.id, inst.id);
    const dst = path.join(dir, 'resultados', key);
    if (fs.existsSync(src)) copyResult(src, dst); else fs.mkdirSync(dst, { recursive: true });
    // Saídas visualizáveis + textos embutidos (no pacote zip, aberto via file://, a página não consegue ler CSV/JSON com fetch).
    const outputs = (inst.outputs || []).filter((o) => fs.existsSync(path.join(dst, o.path)));
    const { texts, textMeta } = embedTexts(dst, outputs);
    const v = inst.verify?.status === 'done' ? { passed: inst.verify.passed, total: inst.verify.total, checks: inst.verify.checks } : null;
    const item = {
      key, label: blind ? blindName(k) : `${inst.modelLabel}${inst.effort ? ' · ' + inst.effort : ''}`, entry: inst.entry || null, ok: inst.status === 'done',
      preview: inst.preview || (inst.entry ? { kind: 'html', path: inst.entry } : null), outputs, texts, textMeta, verify: v,
    };
    if (blind) return item;
    let hasLog = false;
    if (includeLogs) {
      const lf = path.join(RUNS_DIR, run.id, 'logs', `${inst.id}.log`);
      if (fs.existsSync(lf)) { fs.mkdirSync(path.join(dir, 'logs'), { recursive: true }); fs.copyFileSync(lf, path.join(dir, 'logs', `${key}.txt`)); hasLog = true; }
    }
    // provider (só no identificado: o pacote cego volta antes, sem nada que revele o harness) dá o ícone ao lado do nome.
    return {
      ...item, hasLog, provider: inst.provider, sub: `${inst.providerLabel} · ${MODE_PT[inst.mode] || inst.mode}`, status: inst.status,
      metrics: { durationMs: inst.durationMs, tokensIn: inst.tokensIn, tokensOut: inst.tokensOut, costUsd: inst.costUsd, costEstimate: inst.costEstimate, billing: inst.billing, turns: inst.turns, fileCount: inst.fileCount },
    };
  });
  const data = {
    format: 'modelmark-share', version: 1, shareId, runId: run.id, blind, voting, name: runDisplayName(run),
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
    await cloud.setMeta(shareId, { expiresAt, revoked: false, voting, keys: voting ? items.map((it) => it.key) : [] });
    url = `${base}/s/${shareId}/`;
  } else {
    const zipName = `${folder}.zip`;
    try { await zipDir(dir, path.join(SHARES_DIR, zipName)); }
    catch (e) { fs.rmSync(dir, { recursive: true, force: true }); throw e; }
    file = zipName;
  }
  const share = { id: shareId, blind, voting, includeLogs: !blind && !!includeLogs, createdAt: data.sharedAt, folder, file, url, expiresAt, mapping };
  run.shares = [...(run.shares || []), share];
  saveRun(run);
  return share;
}
// ---------- pastas da lista lateral ----------
// Só organizam a lista: data/folders.json guarda { folders: [{ id, name, order, createdAt, items: [{ type: 'run'|'suite', id }] }] }.
// Fica fora do run.json (que o servidor grava sozinho, de forma atômica). Apagar uma pasta nunca apaga benchmarks: os itens voltam para a raiz.
const FOLDERS_FILE = path.join(DATA_DIR, 'folders.json');
const FOLDER_ID = /^[a-f0-9]{8}$/;
const FOLDER_NAME_MAX = 60;
const FOLDERS_MAX = 200;
const ITEM_TYPES = new Set(['run', 'suite']);
const itemIdOk = (s) => validId(s) && s.length <= 128; // o id do item vira nome de pasta em outras rotas (CR-03)
const itemExists = (type, id) => itemIdOk(id) && (type === 'run' ? !!getRun(id) : type === 'suite' ? !!readSuite(id) : false);
function cleanFolders(raw) {
  const seen = new Set(), ids = new Set();
  const list = Array.isArray(raw?.folders) ? raw.folders : [];
  return list.filter((f) => f && FOLDER_ID.test(f.id) && typeof f.name === 'string' && !ids.has(f.id) && ids.add(f.id)).map((f, k) => ({
    id: f.id, name: f.name.slice(0, FOLDER_NAME_MAX), order: Number.isFinite(f.order) ? f.order : k, createdAt: typeof f.createdAt === 'string' ? f.createdAt : null,
    items: (Array.isArray(f.items) ? f.items : []).filter((it) => it && ITEM_TYPES.has(it.type) && itemIdOk(it.id))
      .filter((it) => { const key = `${it.type}:${it.id}`; if (seen.has(key)) return false; seen.add(key); return true; }) // um item fica em uma pasta só
      .map((it) => ({ type: it.type, id: it.id })),
  })).sort((a, b) => a.order - b.order);
}
let foldersCache = null;
function loadFolders() {
  if (foldersCache) return foldersCache;
  try { for (const f of fs.readdirSync(DATA_DIR)) if (/^folders\.json\..+\.tmp$/.test(f)) fs.rmSync(path.join(DATA_DIR, f), { force: true }); } catch {}
  let raw = null;
  if (fs.existsSync(FOLDERS_FILE)) {
    try { raw = JSON.parse(fs.readFileSync(FOLDERS_FILE, 'utf8')); }
    catch (e) {
      // Arquivo corrompido: guarda uma cópia para inspeção em vez de sobrescrever em silêncio.
      try { fs.renameSync(FOLDERS_FILE, `${FOLDERS_FILE}.corrompido-${Date.now()}`); } catch {}
      console.error(`data/folders.json ilegível (${e.message}); as pastas recomeçam vazias.`);
    }
  }
  foldersCache = cleanFolders(raw);
  return foldersCache;
}
function saveFolders(folders) {
  const next = cleanFolders({ folders });
  writeFileAtomic(FOLDERS_FILE, JSON.stringify({ version: 1, folders: next }, null, 2)); // se falhar, a memória fica igual ao disco
  foldersCache = next;
  broadcast({ type: 'folders' });
  return foldersCache;
}
// Ao listar, ignora itens que não existem mais (benchmark ou suíte excluídos por fora).
const listFolders = () => loadFolders().map((f) => ({ ...f, items: f.items.filter((it) => itemExists(it.type, it.id)) }));
function removeFromFolders(type, id) {
  const folders = loadFolders();
  if (!folders.some((f) => f.items.some((it) => it.type === type && it.id === id))) return;
  saveFolders(folders.map((f) => ({ ...f, items: f.items.filter((it) => !(it.type === type && it.id === id)) })));
}
const folderError = (status, error) => Object.assign(new Error(error), { status });
function folderName(v, exceptId = null) {
  if (typeof v !== 'string') throw folderError(400, 'Informe o nome da pasta.');
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f‪-‮⁦-⁩]/.test(v)) throw folderError(400, 'O nome da pasta tem caracteres de controle. Use só texto.');
  const name = v.replace(/\s+/g, ' ').trim();
  if (!name) throw folderError(400, 'Informe o nome da pasta.');
  if (name.length > FOLDER_NAME_MAX) throw folderError(400, `O nome da pasta pode ter até ${FOLDER_NAME_MAX} caracteres.`);
  if (loadFolders().some((f) => f.id !== exceptId && f.name.toLowerCase() === name.toLowerCase())) throw folderError(409, `Já existe uma pasta chamada ${name}.`);
  return name;
}
async function folderBody(req) {
  const body = await readBody(req).catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw folderError(400, 'Corpo da requisição inválido: envie um objeto JSON.');
  return body;
}
async function handleFolders(req, res, p) {
  if (p === '/api/folders') {
    if (req.method === 'GET') return send(res, 200, { folders: listFolders() });
    if (req.method !== 'POST') return send(res, 405, { error: 'Use GET ou POST' });
    const body = await folderBody(req);
    const folders = loadFolders();
    if (folders.length >= FOLDERS_MAX) throw folderError(409, `Limite de ${FOLDERS_MAX} pastas atingido. Exclua uma antes de criar outra.`);
    const name = folderName(body.name);
    let id; do id = crypto.randomBytes(4).toString('hex'); while (folders.some((f) => f.id === id));
    const folder = { id, name, order: folders.reduce((m, f) => Math.max(m, f.order + 1), 0), createdAt: new Date().toISOString(), items: [] };
    saveFolders([...folders, folder]);
    return send(res, 200, folder);
  }
  if (p === '/api/folders/move') {
    if (req.method !== 'POST') return send(res, 405, { error: 'Use POST' });
    const body = await folderBody(req);
    if (!ITEM_TYPES.has(body.type)) throw folderError(400, 'Tipo de item inválido: use run ou suite.');
    if (!itemIdOk(body.id)) throw folderError(400, 'Id de item inválido.');
    if (!itemExists(body.type, body.id)) throw folderError(404, body.type === 'run' ? 'Benchmark não encontrado' : 'Suíte não encontrada');
    const target = body.folderId == null || body.folderId === '' ? null : body.folderId;
    if (target !== null && (typeof target !== 'string' || !FOLDER_ID.test(target))) throw folderError(400, 'Id de pasta inválido.');
    const folders = loadFolders();
    if (target && !folders.some((f) => f.id === target)) throw folderError(404, 'Pasta não encontrada');
    const item = { type: body.type, id: body.id };
    saveFolders(folders.map((f) => {
      const items = f.items.filter((it) => !(it.type === item.type && it.id === item.id));
      return { ...f, items: f.id === target ? [...items, item] : items };
    }));
    return send(res, 200, { ok: true, folderId: target });
  }
  const m = p.match(/^\/api\/folders\/([^/]+)(?:\/(rename))?$/);
  if (!m) return send(res, 404, { error: 'not found' });
  if (!FOLDER_ID.test(m[1])) return send(res, 400, { error: 'Id de pasta inválido.' });
  const folders = loadFolders();
  const folder = folders.find((f) => f.id === m[1]);
  if (!folder) return send(res, 404, { error: 'Pasta não encontrada' });
  if (m[2] === 'rename') {
    if (req.method !== 'POST') return send(res, 405, { error: 'Use POST' });
    const name = folderName((await folderBody(req)).name, folder.id);
    saveFolders(folders.map((f) => (f.id === folder.id ? { ...f, name } : f)));
    return send(res, 200, { id: folder.id, name });
  }
  if (req.method === 'DELETE') {
    // Só a pasta: os benchmarks e suítes dela continuam e voltam para a raiz da lista.
    saveFolders(folders.filter((f) => f.id !== folder.id));
    return send(res, 200, { ok: true, released: folder.items.length });
  }
  if (req.method === 'GET') return send(res, 200, listFolders().find((f) => f.id === folder.id));
  return send(res, 405, { error: 'Use GET ou DELETE' });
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
        const share = await createShare(run, { blind: body.blind !== false, includeLogs: !!body.includeLogs, publish: body.publish === true, voting: body.voting === true, days: Math.max(0, Math.min(365, Number(body.days ?? 7) || 0)) });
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
    if (p === '/api/folders' || p.startsWith('/api/folders/')) {
      try { return await handleFolders(req, res, p); } catch (e) { return send(res, e.status || 500, { error: e.message }); }
    }
    if (p === '/api/history') return send(res, 200, historyRows());
    if (p === '/api/estimate' && req.method === 'POST') return send(res, 200, estimateRun(allRuns(), latestQuota.claude, await readBody(req)));
    if (p === '/api/runs' && req.method === 'GET') {
      return send(res, 200, allRuns().map((r) => ({
        id: r.id, name: r.name, title: r.promptRef?.title, prompt: r.prompt.slice(0, 200), createdAt: r.createdAt, suiteId: r.suiteId || null, held: !!r.held,
        instances: r.instances.map((i) => ({ id: i.id, status: i.status })),
      })));
    }
    if (p === '/api/runs' && req.method === 'POST') {
      const body = await readBody(req);
      if (!body.prompt?.trim()) return send(res, 400, { error: 'Prompt vazio' });
      if (!Array.isArray(body.instances) || !body.instances.length) return send(res, 400, { error: 'Adicione ao menos uma instância' });
      try {
        const run = await createRun({
          prompt: body.prompt, settings: body.settings, instances: body.instances, promptId: body.promptId, followUps: body.followUps,
          rules: body.rules || fs.readFileSync(path.join(ROOT, 'rules.default.md'), 'utf8'),
        });
        return send(res, 200, run);
      } catch (e) { return send(res, e.status || 500, { error: e.message }); }
    }
    // ----- suítes -----
    if (p === '/api/suites' && req.method === 'GET') {
      return send(res, 200, allSuites().map((s) => {
        const runs = s.runIds.map(getRun).filter(Boolean);
        return { id: s.id, name: s.name, createdAt: s.createdAt, count: runs.length, finished: runs.filter((r) => r.finishedAt && !r.instances.some((i) => ACTIVE.has(i.status))).length,
          running: runs.some((r) => r.instances.some((i) => i.status === 'running')), cancelled: !!s.cancelledAt, runIds: s.runIds };
      }));
    }
    if (p === '/api/suites' && req.method === 'POST') {
      const body = await readBody(req);
      if (!Array.isArray(body.instances) || !body.instances.length) return send(res, 400, { error: 'Adicione ao menos uma instância' });
      try {
        const suite = await createSuite({ promptIds: body.promptIds, instances: body.instances, settings: body.settings, followUps: body.followUps, name: body.name,
          rules: body.rules || fs.readFileSync(path.join(ROOT, 'rules.default.md'), 'utf8') });
        return send(res, 200, suite);
      } catch (e) { return send(res, e.status || 500, { error: e.message }); }
    }
    let m;
    if ((m = p.match(/^\/api\/suites\/([^/]+)(?:\/(cancel|resume|rename))?$/))) {
      const suite = readSuite(m[1]);
      if (!suite) return send(res, 404, { error: 'Suíte não encontrada' });
      const action = m[2];
      if (!action && req.method === 'GET') return send(res, 200, suiteDetail(suite));
      if (!action && req.method === 'DELETE') {
        if (suite.runIds.some((rid) => getRun(rid)?.instances.some((i) => ACTIVE.has(i.status)))) return send(res, 409, { error: 'A suíte ainda está rodando. Cancele antes de excluir.' });
        // Só o registro da suíte: os benchmarks continuam no histórico.
        for (const rid of suite.runIds) { const r = getRun(rid); if (r) { delete r.suiteId; delete r.held; saveRun(r); } }
        fs.rmSync(suiteFile(suite.id), { force: true });
        removeFromFolders('suite', suite.id);
        broadcast({ type: 'runs' });
        return send(res, 200, { ok: true });
      }
      if (req.method !== 'POST') return send(res, 405, { error: 'Use POST' });
      if (action === 'cancel') { cancelSuite(suite); return send(res, 200, { ok: true }); }
      if (action === 'resume') { await resumeSuite(suite); return send(res, 200, { ok: true }); }
      if (action === 'rename') {
        const name = String((await readBody(req)).name ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
        if (name) { suite.name = name; saveSuite(suite); }
        return send(res, 200, { name: suite.name });
      }
    }
    if ((m = p.match(/^\/api\/runs\/([^/]+)\/shares\/([a-f0-9]{8})\/votes$/))) {
      const run = getRun(m[1]);
      const share = run?.shares?.find((s) => s.id === m[2] && s.url);
      if (!share) return send(res, 404, { error: 'Link não encontrado.' });
      try { return send(res, 200, await cloud.getVotes(share.id, new URL(share.url).origin)); } catch (e) { return send(res, 502, { error: e.message }); }
    }
    if ((m = p.match(/^\/api\/runs\/([^/]+)\/resume$/)) && req.method === 'POST') {
      // Retoma as instâncias interrompidas (queda do servidor) do benchmark, do zero, na mesma pasta.
      const run = getRun(m[1]);
      if (!run) return send(res, 404, { error: 'Benchmark não encontrado' });
      const todo = run.instances.filter((i) => i.status === 'interrupted');
      if (!todo.length) return send(res, 400, { error: 'Nenhuma instância interrompida neste benchmark.' });
      for (const inst of todo) await resetInstance(run, inst);
      saveRun(run);
      broadcast({ type: 'runs', runId: run.id });
      pump(run);
      return send(res, 200, { ok: true, count: todo.length });
    }
    if ((m = p.match(/^\/api\/runs\/([^/]+)$/))) {
      const run = getRun(m[1]);
      if (!run) return send(res, 404, { error: 'not found' });
      if (req.method === 'DELETE') {
        run.held = true; // não deixa a fila iniciar nada enquanto cancela
        run.instances.forEach((i) => killInstance(run, i, 'cancelled'));
        for (const i of run.instances) { const v = verifying.get(`${run.id}/${i.id}`); if (v) killTree(v); }
        runCache.delete(run.id);
        removeFromFolders('run', run.id);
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
    if ((m = p.match(/^\/api\/runs\/([^/]+)\/([^/]+)\/(log|files|timeline|cancel|open|rerun|retry|rate|verify)$/))) {
      const [, runId, instId, action] = m;
      const run = validId(instId) ? getRun(runId) : null;
      const inst = run?.instances.find((i) => i.id === instId);
      if (!inst) return send(res, 404, { error: 'not found' });
      // Ações que alteram estado ou abrem programas: só POST (um GET simples, sem Origin, viria de <img> de qualquer site).
      if (['cancel', 'open', 'rate', 'rerun', 'retry', 'verify'].includes(action) && req.method !== 'POST') return send(res, 405, { error: 'Use POST' });
      const dir = path.join(RUNS_DIR, runId, instId);
      if (action === 'log') {
        const f = path.join(RUNS_DIR, runId, 'logs', `${instId}.log`);
        return send(res, 200, fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '', 'text/plain; charset=utf-8');
      }
      if (action === 'timeline') {
        const events = readTimeline(runId, instId);
        return send(res, 200, { events, summary: events ? summarizeTimeline(events) : null });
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
        if (procs.has(`${runId}/${instId}`)) return send(res, 409, { error: 'Espere a instância terminar para verificar.' });
        if (!run.promptRef?.verify) return send(res, 400, { error: 'Este benchmark não tem verificação automática.' });
        if (verifying.has(`${runId}/${instId}`)) return send(res, 409, { error: 'A verificação já está rodando.' });
        runVerify(run, inst);
        return send(res, 200, { ok: true });
      }
      if (ACTIVE.has(inst.status) || procs.has(`${runId}/${instId}`)) return send(res, 409, { error: 'Ainda está rodando' });
      if (verifying.has(`${runId}/${instId}`)) return send(res, 409, { error: 'Espere a verificação terminar.' });
      if (action === 'retry') {
        // Rodar de novo: nova repetição da mesma configuração; a execução anterior fica guardada.
        try {
          const added = await addRepetition(run, inst);
          saveRun(run);
          broadcast({ type: 'runs', runId: run.id });
          pump(run);
          return send(res, 200, { ok: true, id: added.id });
        } catch (e) { return send(res, e.status || 500, { error: e.message }); }
      }
      if (action === 'rerun') {
        // Retomar: a mesma instância do zero, na mesma pasta (instância interrompida pela queda do servidor).
        await resetInstance(run, inst);
        saveRun(run);
        broadcast({ type: 'instance', runId: run.id, instance: inst });
        pump(run);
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
server.listen(PORT, '127.0.0.1', () => { recoverAfterRestart(); refreshRemotePricing().catch(() => {}); startQuotaPolling(); console.log(`Crucible rodando em http://localhost:${PORT}`); });
