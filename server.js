// Crucible — benchmark de modelos/CLIs lado a lado.
// Exporta createServer(options) para uso no modo Web (`node server.js`) e no modo Desktop (Electron).
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync, execFile, exec } = require('child_process');
const crypto = require('crypto');
const { expandHome, short, readJson, slug, shuffle } = require('./lib/util');
const { untestedVersionNote } = require('./lib/versions');
const { loadPricing, estimateCost, refreshRemotePricing, configurePricing, setProviderPricing } = require('./lib/pricing');
const { PARSERS, parseClaudeRateLimit, computeClaudeLeaks: computeClaudeLeaksBase, parseOpenCodeExportUsage } = require('./lib/parsers');
const { makeTimeline: makeTimelineFile, readTimeline: readTimelineFile, summarizeTimeline } = require('./lib/timeline');
const { estimateRun } = require('./lib/estimate');
const {
  collapseSuffixedModels,
  formatOpenCodeModelLabel,
  parseOpenCodeModelsOutput,
  normalizeOpenCodeModels,
  normalizeModelEffort,
  resolveModelForCli,
  resolveModelLabel,
} = require('./lib/models');
const { openDb, integrityCheck } = require('./lib/db');
const { createStore, FOLDER_ID, FOLDER_NAME_MAX, FOLDERS_MAX, validId, itemIdOk } = require('./lib/store');
const { migrateLegacyDir } = require('./lib/migrate-legacy');
const cloud = require('./cloudflare-publish');
const relayCloud = require('./cloudflare-relay');
const { createRemoteManager, normalizeRelayHttpUrl } = require('./lib/remote');
const customPromptsLib = require('./lib/custom-prompts');
const reportLib = require('./lib/report');
const reportCardLib = require('./lib/report-card');
const diffLib = require('./lib/diff');
const guardrailsLib = require('./lib/guardrails');
const statsLib = require('./lib/stats');
const arenaLib = require('./lib/arena');
const gitWorktreeLib = require('./lib/git-worktree');
const schedulerLib = require('./lib/scheduler');
const whisperLib = require('./lib/whisper');

const RULE_FILES = ['CLAUDE.md', 'AGENTS.md', 'GEMINI.md'];
const HIDDEN_ROOT_DIRS = ['.claude', '.agents', '.codex', '.gemini'];
const INTERNAL_ROOT_FILES = ['.crucible-mcp.json'];
const IS_WIN = process.platform === 'win32';
const MODES = ['pure', 'skills', 'full'];
const ACTIVE = new Set(['queued', 'running']);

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

// O HTML/JS gerado pelo modelo é código não confiável (CR-01). Em /runs/* da origem principal ele sai com CSP sandbox sem allow-same-origin:
// origem opaca, sem acesso à API nem ao window.parent. Os previews da interface devem usar a origem separada (previewOrigin).
const RUNS_HEADERS = { 'Content-Security-Policy': 'sandbox allow-scripts allow-forms allow-popups allow-modals allow-pointer-lock allow-downloads', 'X-Content-Type-Options': 'nosniff' };
const PREVIEW_HEADERS = { 'Content-Security-Policy': 'sandbox allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-pointer-lock allow-downloads', 'X-Content-Type-Options': 'nosniff' };

const MODE_PT = { pure: 'Só o modelo', skills: 'Com skills', full: 'Livre' };
const RESULT_FIELDS = ['costUsd', 'costEstimate', 'usage', 'turns', 'apiDurationMs', 'tokensIn', 'tokensOut', 'entry', 'exitCode', 'endedAt', 'durationMs', 'fileCount',
  'loadedContext', 'leaks', 'isolationVerified', 'askedQuestion', 'permissionDenials', 'quotaStart', 'quotaLatest', 'modelUsage', 'outputs', 'preview', 'verify',
  'gitResult', 'rateLimited', 'gitAppliedBranch',
  'sessionId', 'turn', 'turnTotal', 'toolStats', 'startedAt', 'pid', 'command', 'score', 'notes', 'checks', 'checkScore'];
const VERIFY_TIMEOUT_MS = 4 * 60000;
const VERIFY_ENV_ALLOW = new Set(['PATH', 'PATHEXT', 'SYSTEMROOT', 'WINDIR', 'COMSPEC', 'SYSTEMDRIVE', 'TEMP', 'TMP', 'TMPDIR', 'HOME', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH',
  'LOCALAPPDATA', 'APPDATA', 'PROGRAMFILES', 'PROGRAMFILES(X86)', 'PROGRAMW6432', 'PROGRAMDATA', 'COMMONPROGRAMFILES', 'COMMONPROGRAMFILES(X86)', 'COMMONPROGRAMW6432',
  'OS', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'USERNAME', 'USERDOMAIN', 'COMPUTERNAME', 'LANG', 'LC_ALL', 'TERM', 'MM_BROWSER', 'CHROME_PATH']);
const QUOTA_PROBE_ARGS = ['-p', '--model', 'claude-haiku-5-5', '--effort', 'low', '--setting-sources', 'project', '--strict-mcp-config', '--disable-slash-commands', '--output-format', 'stream-json', '--verbose'];

function createServer(options = {}) {
  const rootDir = path.resolve(options.rootDir || __dirname);
  const resourcesDir = path.resolve(options.resourcesDir || rootDir);
  const isDesktop = !!options.isDesktop;
  const customDataDir = options.dataDir || process.env.CRUCIBLE_DATA_DIR || null;
  const dataDir = path.resolve(customDataDir || path.join(rootDir, 'data'));
  const legacyMode = !isDesktop && !customDataDir;

  const workspacesDir = path.resolve(options.workspacesDir || (legacyMode ? path.join(rootDir, 'runs') : path.join(dataDir, 'workspaces')));
  const logsRoot = options.logsDir ? path.resolve(options.logsDir) : (legacyMode ? null : path.join(dataDir, 'logs'));
  const verifyDir = path.join(dataDir, 'verify');
  const customPromptsDir = path.join(dataDir, 'custom-prompts');
  const customPromptFixturesDir = (pid) => path.join(customPromptsDir, pid, 'fixtures');
  const sharesDir = path.resolve(options.sharesDir || (legacyMode ? path.join(rootDir, 'shares') : path.join(dataDir, 'shares')));
  const backupsDir = path.join(dataDir, 'backups');
  const publicDir = path.join(rootDir, 'public');
  const promptsDir = path.join(resourcesDir, 'prompts');
  const skillsDir = isDesktop ? path.join(dataDir, 'skills') : path.join(rootDir, 'skills');
  const viewDir = path.join(resourcesDir, 'share-viewer');
  const dbPath = path.join(dataDir, 'crucible.db');

  const requestedPort = options.port !== undefined ? Number(options.port) : (Number(process.env.PORT) || 4317);
  const requestedPreviewPort = options.previewPort !== undefined
    ? Number(options.previewPort)
    : (process.env.PREVIEW_PORT ? Number(process.env.PREVIEW_PORT) : (requestedPort ? requestedPort + 1 : 0));

  const secretStore = options.secretStore || null;
  const onEvent = typeof options.onEvent === 'function' ? options.onEvent : null;
  const buildInfo = options.buildInfo || null;
  const handleSignals = !!options.handleSignals;
  const nowFn = typeof options.nowFn === 'function' ? options.nowFn : () => Date.now();
  const schedulerIntervalMs = Number.isFinite(Number(options.schedulerIntervalMs)) && Number(options.schedulerIntervalMs) >= 100
    ? Number(options.schedulerIntervalMs)
    : 30000;

  const runBaseDir = (runId) => path.join(workspacesDir, runId);
  const instDir = (runId, instId) => path.join(workspacesDir, runId, instId);
  const runLogsDir = (runId) => (logsRoot ? path.join(logsRoot, runId) : path.join(workspacesDir, runId, 'logs'));
  const instLogFile = (runId, instId, ext = 'log') => path.join(runLogsDir(runId), `${instId}.${ext}`);

  let db = null;
  let store = null;
  let whisper = null;
  let actualPort = requestedPort;
  let actualPreviewPort = requestedPreviewPort;
  let previewOrigin = null;
  let LOCAL_HOSTS = new Set();
  let LOCAL_ORIGINS = new Set();
  let shuttingDown = false;
  let quotaPollTimer = null;
  let remote = null;
  let scheduler = null;
  const remoteInternalToken = crypto.randomBytes(16).toString('hex');
  const isRemoteReq = (req) => !!(remoteInternalToken && req?.headers?.['x-crucible-remote-secret'] === remoteInternalToken);

  const emitEvent = (evt) => {
    if (onEvent) {
      try { onEvent(evt); } catch {}
    }
    if (remote && evt && typeof evt === 'object') {
      if (evt.type === 'run_finished' && evt.run) {
        const insts = evt.run.instances || [];
        const done = insts.filter((i) => i.status === 'done').length;
        const failed = insts.filter((i) => i.status === 'error' || i.status === 'timeout').length;
        remote.pushEvent({
          type: 'run_finished',
          runId: evt.run.id,
          name: evt.run.name || evt.run.promptRef?.title || String(evt.run.prompt || '').slice(0, 80),
          done,
          failed,
          total: insts.length,
        });
      } else if (evt.type === 'suite_finished' && evt.suite) {
        remote.pushEvent({
          type: 'suite_finished',
          suiteId: evt.suite.id,
          name: evt.suite.name || 'Suíte',
        });
      } else if (evt.type === 'guardrail_alert' && evt.alert) {
        remote.pushEvent({
          type: 'guardrail_alert',
          alert: evt.alert,
        });
      } else if (['schedule_started', 'schedule_waiting', 'schedule_paused', 'schedule_done', 'schedule_failed', 'schedule_resumed'].includes(evt.type)) {
        remote.pushEvent({
          type: evt.type,
          job: evt.job ? {
            id: evt.job.id,
            title: evt.job.title,
            status: evt.job.status,
            nextCheckAt: evt.job.nextCheckAt,
            resultRunId: evt.job.resultRunId,
            resultSuiteId: evt.job.resultSuiteId,
          } : null,
          message: String(evt.message || ''),
        });
      } else if (evt.type === 'active_changed') {
        remote.pushEvent({ type: 'active_changed', count: Number(evt.count) || 0 });
      }
    }
  };

  // ---------- providers ----------
  const dynamicModels = {};
  const dynamicEfforts = {};
  const providerStats = {};
  function cleanChildEnv(provider = '') {
    const env = { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1' };
    for (const k of Object.keys(env)) {
      if (k.startsWith('ANTIGRAVITY_')) delete env[k];
      if (provider === 'opencode' && (k === 'OPENCODE_SERVER_PASSWORD' || k === 'OPENCODE_SERVER_USERNAME')) delete env[k];
    }
    return env;
  }
  const loadProviders = () => {
    const ps = readJson(path.join(resourcesDir, 'providers.json'));
    if (ps.antigravity) {
      if (dynamicModels.antigravity?.length) {
        ps.antigravity = {
          ...ps.antigravity,
          models: dynamicModels.antigravity,
          ...(dynamicEfforts.antigravity?.length ? { efforts: dynamicEfforts.antigravity } : {}),
        };
      } else if (ps.antigravity.effortInModel && Array.isArray(ps.antigravity.models)) {
        const collapsed = collapseSuffixedModels(ps.antigravity.models);
        ps.antigravity = {
          ...ps.antigravity,
          models: collapsed.models,
          ...(collapsed.efforts.length ? { efforts: collapsed.efforts } : {}),
        };
      }
    }
    if (ps.codex && dynamicModels.codex?.length) {
      ps.codex = {
        ...ps.codex,
        models: dynamicModels.codex,
        ...(dynamicEfforts.codex?.length ? { efforts: dynamicEfforts.codex } : {}),
      };
    }
    if (ps.opencode) {
      if (!ps.opencode.models?.length && dynamicModels.opencode?.length) {
        ps.opencode = {
          ...ps.opencode,
          models: dynamicModels.opencode,
          ...(dynamicEfforts.opencode?.length ? { efforts: dynamicEfforts.opencode } : {}),
        };
      } else if (ps.opencode.models?.length) {
        const norm = normalizeOpenCodeModels(ps.opencode.models);
        ps.opencode = {
          ...ps.opencode,
          models: norm.models,
          ...(norm.efforts.length ? { efforts: norm.efforts } : {}),
        };
      }
    }
    return ps;
  };
  const availability = {};
  const installedVersions = {}; // saída de `<cli> --version`, lida junto com a disponibilidade
  const cliVersionInfo = () => Object.fromEntries(Object.entries(loadProviders()).filter(([k]) => installedVersions[k]).map(([k, p]) =>
    [k, { installed: installedVersions[k], tested: p.testedVersion || null, note: untestedVersionNote(p, installedVersions[k]) }]));

  let agyModelsInFlight = false;
  let agyModelsAt = 0;
  function refreshAgyModels() {
    if (agyModelsInFlight) return;
    agyModelsInFlight = true;
    exec('agy models', { timeout: 15000, windowsHide: true, env: cleanChildEnv() }, (err, stdout) => {
      agyModelsInFlight = false;
      if (err || !stdout) return;
      const rawList = [];
      const seen = new Set();
      for (const raw of stdout.split(/\r?\n/)) {
        const m = raw.trim().match(/^([a-z0-9._-]+)\t+(.+)$/i);
        if (!m || seen.has(m[1])) continue;
        seen.add(m[1]);
        rawList.push({ id: m[1], label: m[2].trim() });
      }
      const { models: list, efforts } = collapseSuffixedModels(rawList);
      if (list.length) {
        dynamicModels.antigravity = list;
        if (efforts.length) dynamicEfforts.antigravity = efforts;
        agyModelsAt = Date.now();
        broadcast({ type: 'models', provider: 'antigravity', models: list, ...(efforts.length ? { efforts } : {}) });
      }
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
    const oc = loadProviders().opencode;
    const ocCmd = oc?.command || 'opencode';
    const ocShell = !!oc?.shell;
    const ocEnv = cleanChildEnv('opencode');
    execFile(ocCmd, ['stats', '--days', '7', '--json'], { timeout: 5000, windowsHide: true, env: ocEnv, shell: ocShell }, (err, stdout) => {
      if (err || !stdout) return;
      try { providerStats.opencode = JSON.parse(stdout); } catch {}
    });
    const applyModels = (stdout) => {
      const allParsed = parseOpenCodeModelsOutput(stdout);
      if (!allParsed.length) return false;
      setProviderPricing('opencode', allParsed);
      const parsed = allParsed.slice(0, 250);
      const { models: list, efforts } = normalizeOpenCodeModels(parsed);
      if (!list.length) return false;
      dynamicModels.opencode = list;
      if (efforts.length) dynamicEfforts.opencode = efforts;
      broadcast({ type: 'models', provider: 'opencode', models: list, ...(efforts.length ? { efforts } : {}) });
      return true;
    };
    execFile(ocCmd, ['models', '--verbose'], { timeout: 10000, maxBuffer: 8 * 1024 * 1024, windowsHide: true, env: ocEnv, shell: ocShell }, (err, stdout) => {
      if (!err && stdout && applyModels(stdout)) return;
      execFile(ocCmd, ['models'], { timeout: 8000, maxBuffer: 4 * 1024 * 1024, windowsHide: true, env: ocEnv, shell: ocShell }, (err2, stdout2) => {
        if (err2 || !stdout2) return;
        applyModels(stdout2);
      });
    });
  }

  function readOpenCodeExportUsage(p, sessionId, cwd) {
    return new Promise((resolve) => {
      if (!p?.command || !sessionId) return resolve(null);
      const ocEnv = cleanChildEnv('opencode');
      execFile(p.command, ['export', String(sessionId)], {
        cwd: cwd && fs.existsSync(cwd) ? cwd : undefined,
        timeout: 6000,
        maxBuffer: 16 * 1024 * 1024,
        windowsHide: true,
        env: ocEnv,
        shell: !!p.shell,
      }, (err, stdout) => {
        if (err || !stdout) return resolve(null);
        resolve(parseOpenCodeExportUsage(stdout));
      });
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

  function buildArgs(p, inst, prompt, permissions, { turn = 0, sessionId = '', promptFile = '', runDir = '', instDir: wsDir = '' } = {}) {
    const cont = turn > 0 ? p.continue || {} : null;
    const modelEntry = (p.models || []).find((m) => m.id === (inst.model || ''));
    const useEffortInModel = modelEntry ? modelEntry.effortInModel === true : !!p.effortInModel;
    const cliModel = resolveModelForCli(p, inst.model || '', inst.effort || '');
    const cliEffort = useEffortInModel ? '' : (inst.effort || '');
    let cliPrompt = prompt;
    const opts = inst.options || {};
    const extra = [];
    if (inst.provider === 'claude') {
      const settingsObj = {};
      if (opts.fast) settingsObj.fastMode = true;
      const allPlugins = listClaudePlugins();
      const selectedPlugins = Array.isArray(inst.plugins) ? inst.plugins : [];
      if (allPlugins.length) {
        settingsObj.enabledPlugins = Object.fromEntries(allPlugins.map((pl) => [pl.id, selectedPlugins.includes(pl.id)]));
      }
      if (Object.keys(settingsObj).length) extra.push('--settings', JSON.stringify(settingsObj));
      if (inst.mode !== 'full' && selectedPlugins.length) {
        const byId = new Map(allPlugins.map((pl) => [pl.id, pl]));
        for (const pid of selectedPlugins) { const pl = byId.get(pid); if (pl) extra.push('--plugin-dir', pl.installPath); }
      }
      if (inst.mcpConfig?.mode === 'custom' && wsDir) {
        const mcpFile = path.join(wsDir, '.crucible-mcp.json');
        if (fs.existsSync(mcpFile)) {
          if (inst.mode === 'full') extra.push('--strict-mcp-config');
          extra.push('--mcp-config', mcpFile);
        }
      } else if (inst.mcpConfig?.mode === 'none' && inst.mode === 'full') {
        extra.push('--strict-mcp-config');
      }
    } else if (inst.provider === 'antigravity') {
      if (opts.sandbox) extra.push('--sandbox');
    } else if (inst.provider === 'opencode') {
      if (opts.thinking) extra.push('--thinking');
      if (opts.agent && /^[a-zA-Z0-9._-]{1,40}$/.test(opts.agent)) extra.push('--agent', opts.agent);
      if (p.promptVia === 'file-or-arg' && runDir) {
        if (turn === 0) {
          const promptPath = inst.promptOverride ? path.join(runDir, 'prompts', `${inst.id}.md`) : path.join(runDir, 'prompt.md');
          extra.push('-f', promptPath);
          cliPrompt = 'Execute todas as instrucoes descritas no arquivo prompt.md anexado.';
        } else {
          const turnPath = path.join(runDir, `turno-${turn + 1}.md`);
          if (fs.existsSync(turnPath)) {
            extra.push('-f', turnPath);
            cliPrompt = `Execute todas as instrucoes descritas no arquivo turno-${turn + 1}.md anexado.`;
          }
        }
      }
    }
    const fill = (s) => s.replaceAll('{model}', cliModel).replaceAll('{effort}', cliEffort).replaceAll('{sessionId}', sessionId || '')
      .replaceAll('{promptFile}', promptFile).replaceAll('{prompt}', cliPrompt);

    const basePerms = (cont?.permissionArgs || p.permissionArgs)?.[permissions] || [];
    const permArgs = opts.plan
      ? (inst.provider === 'claude' ? ['--permission-mode', 'plan'] : inst.provider === 'antigravity' ? ['--mode', 'plan'] : basePerms)
      : basePerms;
    const template = cont?.args || p.args;

    const out = [];
    let placedExtra = false;
    const hasExplicitPlugins = inst.provider === 'claude' && Array.isArray(inst.plugins) && inst.plugins.length > 0;
    const ocVerMatch = inst.provider === 'opencode'
      ? String(inst.cliVersion || installedVersions.opencode || '').match(/(?:^|\s|v)(\d+)\.\d+/i)
      : null;
    const isOpenCodeV2 = !!(ocVerMatch && Number(ocVerMatch[1]) >= 2);
    for (const a of template) {
      if (a === '{modelArgs}') { if (cliModel) out.push(...(p.modelArgs || []).map(fill)); }
      else if (a === '{effortArgs}') { if (cliEffort) out.push(...(p.effortArgs || []).map(fill)); }
      else if (a === '{permissionArgs}') out.push(...permArgs.map(fill));
      else if (a === '{modeArgs}') {
        const mArgs = (p.modeArgs?.[inst.mode] || []).filter((x) =>
          !(hasExplicitPlugins && inst.mode === 'pure' && x === '--disable-slash-commands')
          && !(isOpenCodeV2 && x === '--pure'));
        out.push(...mArgs.map(fill));
      }
      else if (a === '{continueArgs}') { if (cont) out.push(...(cont.extra || []).map(fill)); }
      else if (a === '{extraArgs}') { out.push(...extra); placedExtra = true; }
      else out.push(fill(a));
    }
    if (!placedExtra && extra.length) out.push(...extra);
    return out;
  }
  const canContinue = (p) => !!(p.continue && (p.continue.args || p.continue.extra));

  function diagnostics() {
    const out = {};
    for (const [key, p] of Object.entries(loadProviders())) {
      out[key] = (p.globalContext || []).map((g) => ({ ...g, exists: fs.existsSync(expandHome(g.path)) }));
    }
    return out;
  }

  // ---------- cota ----------
  const latestQuota = {};
  function recordQuota(provider, quota, ctx) {
    const entry = { provider, ...quota, ...ctx };
    latestQuota[provider] = entry;
    if (store) store.appendQuota(provider, entry);
    broadcast({ type: 'quota', provider, quota: entry });
    if (provider === 'claude' && typeof enforceGuardrails === 'function' && store) {
      for (const r of allRuns()) {
        if (!r.finishedAt && !r.held && r.instances.some((i) => ACTIVE.has(i.status))) enforceGuardrails(r);
      }
    }
    if (scheduler) setImmediate(() => { scheduler.tick().catch(() => {}); });
  }
  function refreshProviderQuota(provider) {
    return new Promise((resolve) => {
      if (provider === 'antigravity') return refreshAgyQuota({ scheduler: true }, resolve);
      if (provider === 'codex') return refreshCodexQuota({ scheduler: true }, resolve);
      if (provider === 'claude') return probeClaudeQuota({ scheduler: true }, resolve);
      resolve(null);
    });
  }

  // ---------- ferramentas e biblioteca de prompts ----------
  const toolAvailability = {};
  function checkTool(cmd) {
    if (cmd in toolAvailability) return;
    if (cmd === 'browser') { try { toolAvailability[cmd] = !!require(path.join(promptsDir, '_lib', 'kit')).findBrowser(); } catch { toolAvailability[cmd] = false; } return; }
    toolAvailability[cmd] = null;
    execFile(IS_WIN ? 'where' : 'which', [cmd], { shell: IS_WIN, windowsHide: true }, (err) => { toolAvailability[cmd] = !err; });
  }

  function walkRel(dir) {
    const out = [];
    const walk = (d, rel) => { let es; try { es = fs.readdirSync(d, { withFileTypes: true }); } catch { return; } for (const e of es) e.isDirectory() ? walk(path.join(d, e.name), rel + e.name + '/') : out.push(rel + e.name); };
    walk(dir, '');
    return out;
  }
  function formatCustomPromptItem(cp) {
    const fixtures = customPromptsLib.listPromptFixtures(customPromptFixturesDir(cp.id));
    const requires = Array.isArray(cp.requires) ? cp.requires : [];
    requires.forEach(checkTool);
    return {
      ...cp,
      fixtures: fixtures.map((f) => f.path),
      fixtureFiles: fixtures,
      verify: cp.verifierKind !== 'none',
      source: 'custom',
      editable: true,
    };
  }

  function loadPrompts() {
    const out = [];
    if (fs.existsSync(promptsDir)) {
      for (const f of fs.readdirSync(promptsDir).filter((x) => x.endsWith('.md')).sort()) {
        const txt = fs.readFileSync(path.join(promptsDir, f), 'utf8').replace(/\r\n/g, '\n');
        const meta = {};
        let body = txt;
        const fm = txt.match(/^---\n([\s\S]*?)\n---\n/);
        if (fm) {
          for (const line of fm[1].split('\n')) { const m = line.match(/^(\w+):\s*(.*)$/); if (m) meta[m[1]] = m[2].trim(); }
          body = txt.slice(fm[0].length);
        }
        const [promptPart, checkPart = ''] = body.split(/^=== CHECKLIST ===$/m);
        const id = f.replace(/\.md$/, '');
        const extra = path.join(promptsDir, id);
        const requires = (meta.requires || '').split(/[,\s]+/).filter(Boolean);
        requires.forEach(checkTool);
        out.push({
          id, title: meta.title || f, category: meta.category || '', difficulty: meta.difficulty || '',
          type: TYPES[meta.type] ? meta.type : 'web', requires,
          fixtures: walkRel(path.join(extra, 'fixtures')), verify: fs.existsSync(path.join(extra, 'verify.js')),
          prompt: promptPart.trim(), checklist: checkPart.split('\n').filter((l) => /^\s*-\s+/.test(l)).map((l) => l.replace(/^\s*-\s+/, '').trim()),
          source: 'builtin', editable: false,
        });
      }
    }
    if (store) {
      for (const cp of store.listCustomPrompts()) out.push(formatCustomPromptItem(cp));
    }
    return out;
  }

  function snapshotPrompt(runId, promptId) {
    const dst = path.join(verifyDir, runId);
    const lib = path.join(promptsDir, '_lib');
    const custom = store?.getCustomPrompt(promptId);
    if (custom) {
      const target = path.join(dst, promptId);
      fs.mkdirSync(target, { recursive: true });
      if (fs.existsSync(lib)) fs.cpSync(lib, path.join(dst, '_lib'), { recursive: true });
      const fxDir = customPromptFixturesDir(promptId);
      if (fs.existsSync(fxDir)) fs.cpSync(fxDir, path.join(target, 'fixtures'), { recursive: true });
      if (custom.verifierKind === 'command') {
        const srcCode = customPromptsLib.compileDeclarativeVerifier(custom.verifierConfig, '../_lib/kit');
        fs.writeFileSync(path.join(target, 'verify.js'), srcCode, 'utf8');
      } else if (custom.verifierKind === 'script' && String(custom.verifierScript || '').trim()) {
        fs.writeFileSync(path.join(target, 'verify.js'), custom.verifierScript, 'utf8');
      }
      return;
    }
    const src = path.join(promptsDir, promptId);
    if (!fs.existsSync(src)) return;
    fs.cpSync(src, path.join(dst, promptId), { recursive: true });
    if (fs.existsSync(lib)) fs.cpSync(lib, path.join(dst, '_lib'), { recursive: true });
  }
  const promptSnapshot = (run) => (run.promptRef ? path.join(verifyDir, run.id, run.promptRef.id) : null);
  function installFixtures(run, dir) {
    const src = promptSnapshot(run) && path.join(promptSnapshot(run), 'fixtures');
    if (src && fs.existsSync(src)) fs.cpSync(src, dir, { recursive: true });
  }

  // ---------- skills ----------
  function skillSources() {
    return [
      { source: 'crucible', dir: skillsDir },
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
    if (source === 'modelmark') source = 'crucible';
    const src = skillSources().find((s) => s.source === source);
    if (!src || !name || name.includes('..') || /[\\/]/.test(name)) return null;
    const dir = path.join(src.dir, name);
    return fs.existsSync(path.join(dir, 'SKILL.md')) ? { name, dir } : null;
  }

  const computeClaudeLeaks = (inst, loaded, rawPlugins = null, userSkillNames = new Set(listSkills().map((x) => x.name))) =>
    computeClaudeLeaksBase(inst, loaded, rawPlugins, userSkillNames);

  // ---------- estado dos benchmarks ----------
  const procs = new Map();
  const verifying = new Map();
  const probes = new Set();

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
    for (const res of clients) { try { res.write(data); } catch {} }
    if (remote) { try { remote.pushEvent(evt); } catch {} }
  }

  const runCache = new Map();
  function hydrateRun(r) {
    if (!r) return null;
    for (const inst of r.instances || []) {
      if (inst.provider === 'claude' && inst.loadedContext && inst.isolationVerified) {
        inst.leaks = computeClaudeLeaks(inst, inst.loadedContext);
        inst.isolation = inst.mode === 'full' ? 'none' : inst.leaks.length ? 'partial' : 'strict';
      }
      if (inst.provider === 'opencode' && inst.model && (!inst.modelLabel || inst.modelLabel === inst.model || /^[a-z0-9._-]+\/[a-z0-9._:@#/-]+$/i.test(inst.modelLabel))) {
        const known = dynamicModels.opencode?.find((m) => m.id === inst.model)?.label;
        inst.modelLabel = known || formatOpenCodeModelLabel(inst.model) || inst.model;
      }
    }
    return r;
  }

  function getRun(runId) {
    if (!validId(runId)) return null;
    if (!runCache.has(runId)) {
      const r = store?.getRun(runId);
      if (!r) return null;
      runCache.set(runId, hydrateRun(r));
    }
    return runCache.get(runId);
  }

  function saveRun(run) {
    if (!validId(run.id)) throw new Error('id de benchmark inválido');
    runCache.set(run.id, run);
    store.saveRun(run);
  }

  function allRuns() {
    const list = store.listRuns().map((r) => {
      const cached = runCache.get(r.id);
      if (cached) return cached;
      hydrateRun(r);
      runCache.set(r.id, r);
      return r;
    });
    return list;
  }

  function hasActiveRuns() {
    if (shuttingDown) return false;
    if (procs.size > 0 || verifying.size > 0) return true;
    try {
      return allRuns().some((r) => !r.held && r.instances.some((i) => ACTIVE.has(i.status)));
    } catch {
      return false;
    }
  }
  function hasScheduledPending() {
    if (shuttingDown || !store) return false;
    try {
      return store.listScheduledJobs().some((j) => ['pending', 'waiting_quota', 'waiting_window', 'running'].includes(j.status));
    } catch {
      return false;
    }
  }

  // Seed automático idempotente apenas no modo Web/Testes (nunca no Desktop).
  function seedLegacyIntoStore() {
    if (isDesktop) return;
    // 1. Runs legados
    if (fs.existsSync(workspacesDir)) {
      for (const id of fs.readdirSync(workspacesDir)) {
        if (!validId(id)) continue;
        const rf = path.join(workspacesDir, id, 'run.json');
        try { for (const f of fs.readdirSync(path.join(workspacesDir, id))) if (f.endsWith('.tmp')) fs.rmSync(path.join(workspacesDir, id, f), { force: true }); } catch {}
        if (!fs.existsSync(rf) || store.hasRun(id)) continue;
        try {
          const r = readJson(rf);
          if (r && r.id === id) store.saveRun(r);
        } catch {}
      }
    }
    // 2. Suítes legadas
    const legacySuitesDir = path.join(rootDir, 'suites');
    if (fs.existsSync(legacySuitesDir)) {
      for (const f of fs.readdirSync(legacySuitesDir).filter((x) => x.endsWith('.json'))) {
        const id = f.slice(0, -5);
        if (!validId(id) || store.hasSuite(id)) continue;
        try {
          const s = readJson(path.join(legacySuitesDir, f));
          if (s && s.id === id) store.saveSuite(s);
        } catch {}
      }
    }
    // 3. Pastas legadas (incluindo tratamento de folders.json corrompido)
    const foldersFile = path.join(dataDir, 'folders.json');
    if (fs.existsSync(foldersFile) && store.listFolders().length === 0) {
      try {
        const raw = JSON.parse(fs.readFileSync(foldersFile, 'utf8'));
        const list = Array.isArray(raw?.folders) ? raw.folders : [];
        for (const f of list.sort((a, b) => (a.order ?? 0) - (b.order ?? 0))) {
          if (!f || !FOLDER_ID.test(f.id) || typeof f.name !== 'string') continue;
          try {
            const created = store.createFolder(f.name.slice(0, FOLDER_NAME_MAX), f.id, f.createdAt || null);
            for (const it of Array.isArray(f.items) ? f.items : []) {
              if (it && (it.type === 'run' || it.type === 'suite') && itemIdOk(it.id)) {
                try { store.moveFolderItem(it.type, it.id, created.id); } catch {}
              }
            }
          } catch {}
        }
      } catch (e) {
        try { fs.renameSync(foldersFile, `${foldersFile}.corrompido-${Date.now()}`); } catch {}
        console.error(`data/folders.json ilegível (${e.message}); as pastas recomeçam vazias.`);
      }
    }
    // 4. Quota log legado
    const quotaLogFile = path.join(dataDir, 'quota-log.jsonl');
    if (fs.existsSync(quotaLogFile) && store.listQuotaLog(1).length === 0) {
      try {
        for (const line of fs.readFileSync(quotaLogFile, 'utf8').split('\n').filter(Boolean)) {
          const q = JSON.parse(line);
          if (q?.provider) store.appendQuota(q.provider, q);
        }
      } catch {}
    }
    // 5. Pricing cache legado
    const pricingFile = path.join(dataDir, 'pricing-sync.json');
    if (fs.existsSync(pricingFile) && !store.getPricingCache()) {
      try {
        const pc = readJson(pricingFile);
        if (pc?.models) store.setPricingCache(pc);
      } catch {}
    }
  }

  function recoverAfterRestart() {
    runCache.clear();
    store.recoverInterruptedRuns();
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
  function findOutputs(dir, exclude = []) {
    const skip = new Set(exclude);
    const out = [];
    const walk = (d, rel, depth) => {
      if (depth > 4 || out.length > 400) return;
      let entries; try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
      for (const e of entries) {
        if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) walk(path.join(d, e.name), rel + e.name + '/', depth + 1); continue; }
        const p = rel + e.name;
        if (skip.has(p) || (rel === '' && (RULE_FILES.includes(e.name) || INTERNAL_ROOT_FILES.includes(e.name)))) continue;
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
  function outputsPatch(run, inst) {
    const dir = instDir(run.id, inst.id);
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
        if (rel === '' && (RULE_FILES.includes(e.name) || INTERNAL_ROOT_FILES.includes(e.name) || HIDDEN_ROOT_DIRS.includes(e.name))) continue;
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p, rel + e.name + '/');
        else out.push({ path: rel + e.name, size: fs.statSync(p).size });
      }
    };
    walk(dir, '');
    return out;
  }

  const blindName = (idx) => { let s = ''; for (let n = idx + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return `Modelo ${s}`; };
  const cleanFollowUps = (list) => (Array.isArray(list) ? list : []).map((t) => String(t ?? '').trim()).filter(Boolean).slice(0, 5).map((t) => t.slice(0, 20000));

  function sanitizeMcpConfig(raw) {
    if (!raw || typeof raw !== 'object') return null;
    if (raw.mode === 'none') return { mode: 'none', servers: {} };
    if (raw.mode !== 'custom' || !raw.servers || typeof raw.servers !== 'object' || Array.isArray(raw.servers)) return null;
    const servers = {};
    for (const [k, cfg] of Object.entries(raw.servers)) {
      const name = String(k || '').trim().slice(0, 60);
      if (!/^[A-Za-z0-9._-]+$/.test(name) || !cfg || typeof cfg !== 'object') continue;
      if (cfg.url && typeof cfg.url === 'string') {
        servers[name] = { type: cfg.type === 'sse' ? 'sse' : 'http', url: String(cfg.url).slice(0, 1000) };
        continue;
      }
      const command = String(cfg.command || '').trim().slice(0, 500);
      if (!command || /[\r\n\0]/.test(command)) continue;
      const args = Array.isArray(cfg.args) ? cfg.args.map((a) => String(a ?? '').slice(0, 500)).slice(0, 40) : [];
      const env = {};
      if (cfg.env && typeof cfg.env === 'object' && !Array.isArray(cfg.env)) {
        for (const [ek, ev] of Object.entries(cfg.env)) {
          if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(ek)) env[ek] = String(ev ?? '').slice(0, 2000);
        }
      }
      servers[name] = { command, ...(args.length ? { args } : {}), ...(Object.keys(env).length ? { env } : {}) };
    }
    return { mode: 'custom', servers };
  }

  function prepareInstanceFiles(run, inst, p, dir) {
    const ruleText = inst.rulesOverride != null ? inst.rulesOverride : run.rules;
    const strat = inst.git?.isWorktree ? (inst.git.rulesStrategy || run.settings?.gitRepo?.rulesStrategy || 'preserve_repo') : 'replace';
    const ignoredRuleFiles = [];
    for (const f of RULE_FILES) {
      const target = path.join(dir, f);
      if (strat === 'preserve_repo') {
        if (!fs.existsSync(target)) {
          fs.writeFileSync(target, ruleText);
          ignoredRuleFiles.push(f);
        }
      } else if (strat === 'append') {
        if (fs.existsSync(target)) {
          const prev = fs.readFileSync(target, 'utf8');
          fs.writeFileSync(target, `${prev.replace(/\s*$/, '')}\n\n<!-- Crucible -->\n${ruleText}`);
        } else {
          fs.writeFileSync(target, ruleText);
          ignoredRuleFiles.push(f);
        }
      } else {
        fs.writeFileSync(target, ruleText);
      }
    }
    if (inst.git) inst.git.ignoredRuleFiles = ignoredRuleFiles;
    if (inst.promptOverride) {
      const pDir = path.join(runBaseDir(run.id), 'prompts');
      fs.mkdirSync(pDir, { recursive: true });
      fs.writeFileSync(path.join(pDir, `${inst.id}.md`), inst.promptOverride);
    }
    if (inst.mcpConfig?.mode === 'custom' && inst.provider === 'claude') {
      fs.writeFileSync(path.join(dir, '.crucible-mcp.json'), JSON.stringify({ mcpServers: inst.mcpConfig.servers || {} }, null, 2));
    }
    if (p) installSkills(inst, p, dir);
  }

  async function createRun({ prompt, rules, instances, settings, promptId, followUps, held = false, suiteId = null, tags = null, isRemote = false }) {
    const lib = promptId ? loadPrompts().find((x) => x.id === promptId) : null;
    const promptRef = lib ? {
      id: lib.id, title: lib.title, category: lib.category, checklist: lib.checklist, modified: lib.prompt.trim() !== prompt.trim(),
      type: lib.type, verify: lib.verify, fixtures: lib.fixtures, requires: lib.requires,
    } : null;

    const rawGit = settings?.gitRepo && typeof settings.gitRepo === 'object' ? settings.gitRepo : null;
    let gitRepoMeta = null;
    if (rawGit) {
      if (isRemote && rawGit.repoPath && !rawGit.repoId) {
        throw Object.assign(new Error('Por segurança, o controle remoto só pode usar repositórios Git autorizados no PC host.'), { status: 403 });
      }
      let targetPath = '';
      let repoEntry = null;
      if (rawGit.repoId) {
        repoEntry = store.getAuthorizedGitRepo(String(rawGit.repoId));
        if (!repoEntry) throw Object.assign(new Error('Repositório Git autorizado não encontrado.'), { status: 404 });
        targetPath = repoEntry.path;
      } else if (rawGit.repoPath && !isRemote) {
        targetPath = String(rawGit.repoPath);
      } else {
        throw Object.assign(new Error('Selecione um repositório Git válido.'), { status: 400 });
      }
      const info = await gitWorktreeLib.inspectRepo(targetPath);
      const ref = String(rawGit.ref || 'HEAD').trim() || 'HEAD';
      const includeDirty = !!rawGit.includeDirty;
      const resolved = await gitWorktreeLib.resolveBaseCommit(info.root, { ref, includeDirty });
      const rulesStrategy = ['preserve_repo', 'append', 'replace'].includes(rawGit.rulesStrategy) ? rawGit.rulesStrategy : 'preserve_repo';
      const verifyCmd = typeof rawGit.verifyCmd === 'string' ? rawGit.verifyCmd.trim().slice(0, 1000) : '';
      gitRepoMeta = {
        ...(repoEntry ? { repoId: repoEntry.id } : {}),
        repoName: repoEntry?.name || path.basename(info.root),
        repoRoot: info.root,
        branch: info.branch,
        ref,
        baseSha: resolved.sha,
        shortSha: resolved.sha.slice(0, 7),
        dirty: info.dirty,
        usedDirtySnapshot: !!resolved.usedDirtySnapshot,
        ...(resolved.warning ? { warning: resolved.warning } : {}),
        rulesStrategy,
        ...(verifyCmd ? { verifyCmd } : {}),
      };
    }

    const providers = loadProviders();
    const now = new Date();
    const stamp = now.toISOString().slice(0, 16).replace('T', '_').replace(':', '');
    let id = `${stamp}-${slug(prompt, 30)}`;
    for (let n = 2; fs.existsSync(runBaseDir(id)) || store.hasRun(id); n++) id = `${stamp}-${slug(prompt, 30)}-${n}`;
    const runDir = runBaseDir(id);
    fs.mkdirSync(runDir, { recursive: true });
    fs.mkdirSync(runLogsDir(id), { recursive: true });
    fs.writeFileSync(path.join(runDir, 'prompt.md'), prompt);
    fs.writeFileSync(path.join(runDir, 'rules.md'), rules);

    const expRaw = settings?.experiment;
    const experiment = expRaw && expRaw.type === 'ab' ? {
      type: 'ab',
      axis: ['skills', 'rules', 'prompt', 'mcp', 'custom'].includes(expRaw.axis) ? expRaw.axis : 'custom',
      controlInstanceId: typeof expRaw.controlInstanceId === 'string' ? expRaw.controlInstanceId.slice(0, 120) : '',
    } : null;

    const gOverride = settings?.guardrails && typeof settings.guardrails === 'object'
      ? {
        ...(settings.guardrails.maxRunCostUsd !== undefined ? { maxRunCostUsd: settings.guardrails.maxRunCostUsd } : {}),
        ...(settings.guardrails.maxSuiteCostUsd !== undefined ? { maxSuiteCostUsd: settings.guardrails.maxSuiteCostUsd } : {}),
        ...(settings.guardrails.maxClaudeQuota5hPct !== undefined ? { maxClaudeQuota5hPct: settings.guardrails.maxClaudeQuota5hPct } : {}),
        ...(settings.guardrails.maxRunQuotaDeltaPp !== undefined ? { maxRunQuotaDeltaPp: settings.guardrails.maxRunQuotaDeltaPp } : {}),
      }
      : null;

    const s = {
      permissions: settings?.permissions === 'edits' ? 'edits' : 'full',
      timeoutMin: Math.max(1, Math.min(240, Number(settings?.timeoutMin) || 20)),
      schedule: settings?.schedule === 'sequential' ? 'sequential' : 'parallel',
      measureQuota: settings?.measureQuota !== false,
      repeats: Math.max(1, Math.min(20, Math.round(Number(settings?.repeats)) || 1)),
      maxParallel: Math.max(0, Math.min(20, Math.round(Number(settings?.maxParallel)) || 0)),
      ...(experiment ? { experiment } : {}),
      ...(gOverride && Object.keys(gOverride).length ? { guardrails: gOverride } : {}),
      ...(settings?.ignoreBudget ? { ignoreBudget: true } : {}),
      ...(gitRepoMeta ? { gitRepo: gitRepoMeta } : {}),
    };
    const turns = cleanFollowUps(followUps);

    const reject = (msg) => {
      fs.rmSync(runDir, { recursive: true, force: true });
      if (logsRoot) fs.rmSync(runLogsDir(id), { recursive: true, force: true });
      fs.rmSync(path.join(verifyDir, id), { recursive: true, force: true });
      throw Object.assign(new Error(msg), { status: 400 });
    };
    for (const key of new Set(instances.map((i) => i.provider))) {
      if (!providers[key]) reject(`Ferramenta desconhecida: ${key}. Confira providers.json.`);
      if (turns.length && !canContinue(providers[key])) reject(`${providers[key].label} não sabe continuar uma conversa. Tire os turnos seguintes ou essa ferramenta.`);
    }
    const versions = {};
    for (const key of new Set(instances.map((i) => i.provider))) versions[key] = await cliVersion(providers[key]);
    turns.forEach((t, k) => fs.writeFileSync(path.join(runDir, `turno-${k + 2}.md`), t));

    const installedPluginIds = new Set(listClaudePlugins().map((pl) => pl.id));
    const expanded = instances.flatMap((i, gi) => Array.from({ length: s.repeats }, (_, k) => ({ ...i, gi, rep: k + 1 })));
    const usedGroups = new Set(), groupById = new Map();
    const built = expanded.map((i) => {
      const p = providers[i.provider];
      const mode = MODES.includes(i.mode) ? i.mode : 'pure';
      const skills = mode === 'skills' ? (i.skills || []).filter((x) => resolveSkill(x)) : [];
      const rawOpts = i.options && typeof i.options === 'object' ? i.options : {};
      const optionsObj = {
        ...(rawOpts.fast ? { fast: true } : {}),
        ...(rawOpts.plan ? { plan: true } : {}),
        ...(rawOpts.sandbox ? { sandbox: true } : {}),
        ...(rawOpts.thinking ? { thinking: true } : {}),
        ...(typeof rawOpts.agent === 'string' && /^[a-zA-Z0-9._-]{1,40}$/.test(rawOpts.agent.trim()) ? { agent: rawOpts.agent.trim() } : {}),
      };
      const plugins = i.provider === 'claude'
        ? (Array.isArray(i.plugins) ? i.plugins.filter((pid) => installedPluginIds.has(pid)) : [])
        : null;
      const variantLabel = typeof i.variantLabel === 'string' ? i.variantLabel.replace(/\s+/g, ' ').trim().slice(0, 60) : '';
      const promptOverride = typeof i.promptOverride === 'string' && i.promptOverride.trim() ? i.promptOverride.slice(0, 100000) : null;
      const rulesOverride = typeof i.rulesOverride === 'string' ? i.rulesOverride.slice(0, 50000) : null;
      const mcpConfig = sanitizeMcpConfig(i.mcpConfig);
      const optTag = ['fast', 'plan', 'sandbox', 'thinking'].filter((k) => optionsObj[k]).join('-');
      const skTag = skills.map((x) => x.split('::')[1]).join('+');
      const plTag = (plugins || []).map((x) => x.split('@')[0]).join('+');
      const modeTag = mode === 'skills'
        ? `skills-${skTag || (plTag ? 'plugins-' + plTag : 'empty')}`
        : (plTag ? `${mode}-plugins-${plTag}` : mode);
      const varTag = variantLabel ? slug(variantLabel, 24) : '';
      const { model: instModel, effort: instEffort } = normalizeModelEffort(p, i.model, i.effort);
      let iid = slug(`${i.provider}--${instModel || 'default'}--${instEffort || 'default'}--${modeTag}${optTag ? '--' + optTag : ''}${varTag ? '--' + varTag : ''}`, 90);
      const base = iid;
      if (!groupById.has(i.gi)) { let g = base; for (let n = 2; usedGroups.has(g); n++) g = `${base}-${n}`; usedGroups.add(g); groupById.set(i.gi, g); }
      const group = groupById.get(i.gi);
      iid = s.repeats > 1 ? `${group}-r${i.rep}` : group;
      const modelLabel = resolveModelLabel(p, i.provider, instModel);
      const baseIso = mode === 'full' ? (mcpConfig ? (p.isolation?.pure || 'partial') : 'none') : (p.isolation?.[mode] || 'partial');
      const isolation = (mcpConfig?.mode === 'custom' && i.provider !== 'claude') ? 'partial' : baseIso;
      return {
        id: iid, group, slot: i.gi, rep: i.rep, repTotal: s.repeats, provider: i.provider, providerLabel: p.label, model: instModel, modelLabel, effort: instEffort,
        mode, skills, options: optionsObj, ...(plugins !== null ? { plugins } : {}),
        ...(variantLabel ? { variantLabel } : {}),
        ...(promptOverride != null ? { promptOverride } : {}),
        ...(rulesOverride != null ? { rulesOverride } : {}),
        ...(mcpConfig ? { mcpConfig } : {}),
        ...(gitRepoMeta ? {
          git: {
            isWorktree: true,
            repoRoot: gitRepoMeta.repoRoot,
            baseSha: gitRepoMeta.baseSha,
            rulesStrategy: gitRepoMeta.rulesStrategy,
            ignoredRuleFiles: [],
          },
        } : {}),
        isolation, isolationVerified: false, leaks: [],
        cliVersion: versions[i.provider], status: 'queued',
        ...(p.billing ? { billing: p.billing } : {}),
      };
    });
    if (s.experiment && !s.experiment.controlInstanceId && built[0]) {
      s.experiment.controlInstanceId = built[0].id;
    }
    shuffle(built).forEach((inst, idx) => { inst.blindLabel = blindName(idx); inst.blindOrder = idx; });

    const run = {
      id, prompt, rules, settings: s, createdAt: now.toISOString(), instances: built, quota: {}, promptRef,
      ...(turns.length ? { followUps: turns } : {}), ...(suiteId ? { suiteId } : {}), ...(held ? { held: true } : {}),
    };
    if (promptRef) snapshotPrompt(id, promptRef.id);
    if (gitRepoMeta?.verifyCmd) {
      const gDir = path.join(verifyDir, id, '_git');
      const libSrc = path.join(promptsDir, '_lib');
      fs.mkdirSync(gDir, { recursive: true });
      if (fs.existsSync(libSrc)) fs.cpSync(libSrc, path.join(verifyDir, id, '_lib'), { recursive: true });
      const srcCode = customPromptsLib.compileDeclarativeVerifier({
        steps: [{ name: 'Verificação do repositório', kind: 'command', command: gitRepoMeta.verifyCmd, expectedExitCode: 0, timeoutSec: 120 }],
      }, '../_lib/kit');
      fs.writeFileSync(path.join(gDir, 'verify.js'), srcCode, 'utf8');
    }
    const createdWorktrees = [];
    try {
      for (const inst of run.instances) {
        const dir = instDir(id, inst.id);
        if (inst.git?.isWorktree) {
          await gitWorktreeLib.createWorktree(inst.git.repoRoot, dir, inst.git.baseSha);
          createdWorktrees.push({ repoRoot: inst.git.repoRoot, dir });
        } else {
          fs.mkdirSync(dir, { recursive: true });
        }
        installFixtures(run, dir);
        prepareInstanceFiles(run, inst, providers[inst.provider], dir);
      }
    } catch (e) {
      for (const wt of createdWorktrees) {
        await gitWorktreeLib.removeWorktree(wt.repoRoot, wt.dir);
      }
      reject(`Falha ao criar worktree Git: ${e.message}`);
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
    if (Array.isArray(tags) && tags.length) {
      try { run.tags = store.setItemTags('run', run.id, tags); } catch {}
    }
    pump(run);
    return run;
  }

  async function prepareInstanceDir(run, inst, p) {
    const dir = instDir(run.id, inst.id);
    const gitMeta = inst.git?.isWorktree ? inst.git : (run.settings?.gitRepo?.repoRoot ? {
      isWorktree: true,
      repoRoot: run.settings.gitRepo.repoRoot,
      baseSha: run.settings.gitRepo.baseSha,
      rulesStrategy: run.settings.gitRepo.rulesStrategy || 'preserve_repo',
      ignoredRuleFiles: [],
    } : null);
    if (gitMeta?.isWorktree) {
      await gitWorktreeLib.removeWorktree(gitMeta.repoRoot, dir);
      await gitWorktreeLib.createWorktree(gitMeta.repoRoot, dir, gitMeta.baseSha);
      inst.git = { ...gitMeta, ignoredRuleFiles: [] };
    } else {
      fs.rmSync(dir, { recursive: true, force: true });
      fs.mkdirSync(dir, { recursive: true });
    }
    installFixtures(run, dir);
    prepareInstanceFiles(run, inst, p, dir);
  }

  async function resetInstance(run, inst) {
    const providers = loadProviders();
    const p = providers[inst.provider];
    await prepareInstanceDir(run, inst, p);
    for (const f of ['log', 'raw.log', 'timeline.jsonl', 'patch']) fs.rmSync(instLogFile(run.id, inst.id, f), { force: true });
    for (const k of RESULT_FIELDS) delete inst[k];
    inst.leaks = [];
    inst.isolationVerified = false;
    const baseIso = inst.mode === 'full' ? (inst.mcpConfig ? (p?.isolation?.pure || 'partial') : 'none') : (p?.isolation?.[inst.mode] || 'partial');
    inst.isolation = (inst.mcpConfig?.mode === 'custom' && inst.provider !== 'claude') ? 'partial' : baseIso;
    if (p) inst.cliVersion = await cliVersion(p);
    inst.status = 'queued';
    delete run.finishedAt;
  }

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
    const baseIso = src.mode === 'full' ? (src.mcpConfig ? (p.isolation?.pure || 'partial') : 'none') : (p.isolation?.[src.mode] || 'partial');
    const repLabel = src.provider === 'opencode'
      ? resolveModelLabel(p, src.provider, src.model)
      : (src.modelLabel || resolveModelLabel(p, src.provider, src.model));
    const inst = {
      id, group, slot: src.slot, rep, repTotal: same.length + 1, provider: src.provider, providerLabel: p.label, model: src.model, modelLabel: repLabel,
      effort: src.effort, mode: src.mode, skills: [...(src.skills || [])],
      ...(src.options ? { options: { ...src.options } } : {}),
      ...(Array.isArray(src.plugins) ? { plugins: [...src.plugins] } : {}),
      ...(src.variantLabel ? { variantLabel: src.variantLabel } : {}),
      ...(src.promptOverride != null ? { promptOverride: src.promptOverride } : {}),
      ...(src.rulesOverride != null ? { rulesOverride: src.rulesOverride } : {}),
      ...(src.mcpConfig ? { mcpConfig: JSON.parse(JSON.stringify(src.mcpConfig)) } : {}),
      ...(src.git?.isWorktree ? { git: { ...src.git, ignoredRuleFiles: [] } } : {}),
      isolation: (src.mcpConfig?.mode === 'custom' && src.provider !== 'claude') ? 'partial' : baseIso,
      isolationVerified: false, leaks: [], cliVersion: await cliVersion(p), status: 'queued', blindLabel: blindName(blindOrder), blindOrder,
      ...(p.billing ? { billing: p.billing } : {}),
    };
    for (const i of same) { i.repTotal = same.length + 1; if (i.rep == null) i.rep = 1; }
    const last = run.instances.lastIndexOf(same[same.length - 1]);
    run.instances.splice(last + 1, 0, inst);
    await prepareInstanceDir(run, inst, p);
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

  function limitOf(run) {
    if (run.settings?.schedule === 'sequential') return 1;
    const n = Number(run.settings?.maxParallel);
    return n > 0 ? n : Infinity;
  }
  function getSuiteRunsFor(run) {
    if (!run?.suiteId) return null;
    const suite = readSuite(run.suiteId);
    if (!suite) return [run];
    return suite.runIds.map(getRun).filter(Boolean);
  }

  function enforceGuardrails(run) {
    if (!run || run.settings?.ignoreBudget) return { blocked: false, status: 'ok', triggered: [] };
    const suiteRuns = getSuiteRunsFor(run);
    const config = store.getGuardrailsConfig();
    const resBudget = guardrailsLib.evaluateBudget({
      run,
      suiteRuns,
      latestQuota,
      config,
    });
    if (resBudget.status === 'ok') return { blocked: false, ...resBudget };

    for (const trig of resBudget.triggered) {
      const inserted = store.insertAlert({
        runId: run.id,
        suiteId: run.suiteId || null,
        kind: trig.kind,
        severity: trig.severity,
        metric: trig.metric,
        message: trig.message,
        payload: { limit: trig.limit, current: trig.current },
      });
      if (!inserted.duplicate && inserted.alert) {
        broadcast({ type: 'guardrail_alert', alert: inserted.alert });
        if (trig.severity === 'danger') emitEvent({ type: 'guardrail_alert', alert: inserted.alert });
      }
    }

    if (resBudget.status === 'exceeded' && (resBudget.action === 'pause_queue' || resBudget.action === 'cancel_active')) {
      const reasonMsg = resBudget.triggered.find((t) => t.severity === 'danger')?.message || 'Limite de custo ou cota atingido.';
      const targetRuns = resBudget.triggered.some((t) => t.metric === 'suite_cost') && suiteRuns ? suiteRuns : [run];
      for (const tr of targetRuns) {
        if (!tr || tr.settings?.ignoreBudget) continue;
        const hasPending = tr.instances.some((i) => ACTIVE.has(i.status));
        if (!hasPending && tr.id !== run.id) continue;
        let dirty = false;
        if (!tr.held || tr.settings?.holdReason !== 'budget_exceeded' || tr.settings?.holdMessage !== reasonMsg) {
          tr.held = true;
          tr.settings = { ...(tr.settings || {}), holdReason: 'budget_exceeded', holdMessage: reasonMsg };
          dirty = true;
        }
        if (dirty) {
          saveRun(tr);
          broadcast({ type: 'runs', runId: tr.id });
          broadcast({ type: 'run', runId: tr.id, held: tr.held, settings: tr.settings });
        }
        if (resBudget.action === 'cancel_active') {
          for (const inst of tr.instances) {
            if (ACTIVE.has(inst.status)) killInstance(tr, inst, 'budget');
          }
        }
      }
      if (run.suiteId) broadcast({ type: 'suite', suiteId: run.suiteId });
      return { blocked: true, ...resBudget };
    }
    return { blocked: false, ...resBudget };
  }

  function runRegressionsForRun(run) {
    if (!run) return [];
    const cfg = store.getGuardrailsConfig();
    if (!cfg.regression?.enabled) return [];
    const pKey = guardrailsLib.promptKeyOf(run);
    const baselines = store.listBaselines({ promptKey: pKey });
    const detected = guardrailsLib.detectRegressions({
      run,
      historyRuns: allRuns(),
      pinnedBaselines: baselines,
      config: cfg,
    });
    const insertedAlerts = [];
    for (const a of detected) {
      const resIns = store.insertAlert(a);
      if (resIns.alert) insertedAlerts.push(resIns.alert);
      if (!resIns.duplicate && resIns.alert) {
        broadcast({ type: 'guardrail_alert', alert: resIns.alert });
        if (resIns.alert.severity === 'danger') emitEvent({ type: 'guardrail_alert', alert: resIns.alert });
      }
    }
    return insertedAlerts;
  }

  function buildRunArenaState(run) {
    const insts = run?.instances || [];
    const competitors = insts.map((i) => ({
      id: i.id,
      blindOrder: i.blindOrder,
      blindLabel: i.blindLabel,
      provider: i.provider,
      providerLabel: i.providerLabel,
      model: i.model,
      modelLabel: i.modelLabel,
      effort: i.effort || '',
      mode: i.mode,
      variantLabel: i.variantLabel || null,
      status: i.status,
      group: i.group || i.id,
      rep: i.rep || 1,
    }));
    const votes = store.listRunPairwiseVotes(run.id);
    const matches = votes.map((v) => ({ a: v.instA, b: v.instB, outcome: v.winner }));
    const { leaderboard, headToHead } = arenaLib.fitBradleyTerry(competitors, matches);
    const eloMap = new Map(leaderboard.map((e) => [e.id, e.elo]));
    const doneInsts = insts.filter((i) => i.status === 'done');
    const settledInsts = insts.filter((i) => !ACTIVE.has(i.status));
    const eligibleIds = (doneInsts.length >= 2 ? doneInsts : settledInsts.length >= 2 ? settledInsts : insts).map((i) => i.id);
    const nextPair = eligibleIds.length >= 2 ? arenaLib.pickNextPair(eligibleIds, votes, { eloMap }) : null;
    const totalPairs = Math.floor((eligibleIds.length * (eligibleIds.length - 1)) / 2);
    const uniquePairsVoted = nextPair?.uniquePairsVoted || 0;
    return {
      votes,
      nextPair,
      leaderboard,
      headToHead,
      progress: { uniquePairsVoted, totalPairs, totalVotes: votes.length },
    };
  }

  function pump(run) {
    if (run.held || shuttingDown) return;
    if (enforceGuardrails(run).blocked) return;
    const providers = loadProviders();
    const limit = limitOf(run);
    const queue = run.instances.filter((i) => i.status === 'queued').sort((a, b) => a.blindOrder - b.blindOrder);
    for (const inst of queue) {
      if (inst.status !== 'queued') continue;
      if (run.instances.filter((i) => i.status === 'running').length >= limit) break;
      if (enforceGuardrails(run).blocked) break;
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
    broadcast({ type: 'run', runId: run.id, quota: run.quota, agyQuota: run.agyQuota, probe: run.probe, held: run.held, settings: run.settings });
  }

  function makeTracker(run, inst) {
    const calls = new Map();
    const totals = new Map();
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
      enforceGuardrails(run);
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

  const timelineFile = (runId, instId) => instLogFile(runId, instId, 'timeline.jsonl');
  const makeTimeline = (run, inst) => makeTimelineFile(timelineFile(run.id, inst.id));
  const readTimeline = (runId, instId) => readTimelineFile(timelineFile(runId, instId));

  function startInstance(run, inst, p, onDone = () => {}) {
    const key = `${run.id}/${inst.id}`;
    const dir = instDir(run.id, inst.id);
    fs.mkdirSync(dir, { recursive: true });
    fs.mkdirSync(runLogsDir(run.id), { recursive: true });
    const logPath = instLogFile(run.id, inst.id, 'log');
    const rawPath = instLogFile(run.id, inst.id, 'raw.log');
    const log = fs.createWriteStream(logPath, { flags: 'a' });
    const raw = fs.createWriteStream(rawPath, { flags: 'a' });
    const runDir = runBaseDir(run.id);
    const writeLog = (line) => {
      line = String(line).replace(/\s+$/, '');
      if (!line) return;
      log.write(line + '\n');
      broadcast({ type: 'log', runId: run.id, instanceId: inst.id, line });
    };
    const prompts = [inst.promptOverride || run.prompt, ...(run.followUps || [])];
    updateInst(run, inst, { status: 'running', startedAt: new Date().toISOString(), turn: 1, turnTotal: prompts.length });
    const tracker = makeTracker(run, inst);
    const tl = makeTimeline(run, inst);
    const parts = [];
    let lastText = '';
    let asked = false;
    let opencodeMissingStepFinish = false;
    if (!p) {
      writeLog(`Falha ao iniciar: a ferramenta "${inst.provider}" não está mais em providers.json.`);
      return finalize('error', null);
    }
    const activeOpts = Object.entries(inst.options || {}).filter(([, v]) => v).map(([k, v]) => (v === true ? k : `${k}=${v}`));
    writeLog(`· modo: ${inst.mode}${inst.skills.length ? ` (${inst.skills.join(', ')})` : ''}${activeOpts.length ? ` · flags: ${activeOpts.join(', ')}` : ''} · isolamento: ${inst.isolation} · permissões: ${run.settings.permissions} · CLI ${inst.cliVersion}`);
    const versionNote = untestedVersionNote(p, inst.cliVersion);
    if (versionNote) writeLog(`aviso: ${versionNote}`);
    emitEvent({ type: 'active_changed', count: procs.size + verifying.size + 1 });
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
      if (patch.costUsd != null) enforceGuardrails(run);
    }

    function runTurn(k) {
      const prompt = prompts[k];
      if (k > 0) {
        if (!canContinue(p)) { writeLog(`aviso: ${p.label} não sabe continuar uma conversa; os turnos seguintes não rodaram.`); return finalize('error', null); }
        if (p.continue.needsSession && !inst.sessionId) { writeLog('aviso: o CLI não informou o id da sessão no turno anterior; não dá para continuar a conversa.'); return finalize('error', null); }
        updateInst(run, inst, { turn: k + 1 });
        writeLog(`— turno ${k + 1} de ${prompts.length}`);
      }
      const promptFile = p.promptVia === 'file' ? path.join(os.tmpdir(), `modelmark-prompt-${process.pid}-${Date.now()}-${k}.md`) : '';
      if (promptFile) fs.writeFileSync(promptFile, prompt);
      const args = buildArgs(p, inst, prompt, run.settings.permissions, { turn: k, sessionId: inst.sessionId, promptFile, runDir, instDir: dir });
      const shownCmd = `${p.command} ${args.map((a) => (prompt && a.includes(prompt) ? a.replace(prompt, '<prompt>') : a)).join(' ')}`;
      writeLog(`$ ${shownCmd}${p.promptVia === 'stdin' ? '  < prompt via stdin' : ''}`);
      let child;
      try {
        const spawnArgs = p.shell ? args.map((a) => (/[\s"&|<>^]/.test(a) ? `"${a.replace(/"/g, '""')}"` : a)) : args;
        const childEnv = (inst.provider === 'antigravity' || inst.provider === 'opencode') ? cleanChildEnv(inst.provider) : { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1' };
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
        if (!l.startsWith('{"type":"stream_event"')) raw.write(l + '\n');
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
        if (typeof parse.hasMissingStepFinish === 'function' && parse.hasMissingStepFinish()) opencodeMissingStepFinish = true;
        tracker.flush();
        procs.delete(key);
        if (promptFile) fs.rmSync(promptFile, { force: true });
        tl.closeAll();
        tl.mark('turn-end', { code });
        writeLog(`— processo terminou (código ${code}) em ${((Date.now() - turnStart) / 1000).toFixed(1)}s`);
        if (['cancelled', 'timeout', 'budget'].includes(inst.status)) return finalize(inst.status, code);
        if (code !== 0) return finalize('error', code);
        if (k + 1 < prompts.length) return runTurn(k + 1);
        finalize('done', code);
      });
    }

    let finalized = false;
    async function finalize(status, code) {
      if (finalized) return;
      finalized = true;
      procs.delete(key);
      if (inst.provider === 'opencode' && inst.sessionId && p?.command && (opencodeMissingStepFinish || (inst.costUsd == null && !inst.tokensOut))) {
        try {
          const exported = await readOpenCodeExportUsage(p, inst.sessionId, dir);
          if (exported) {
            const u = exported.usage;
            const tokensIn = (u.input || 0) + (u.cacheRead || 0) + (u.cacheWrite5m || 0) + (u.cacheWrite1h || 0);
            const tokensOut = (u.output || 0) + (u.thinking || 0);
            const costEst = estimateCost(inst.model, u, inst.startedAt);
            const isFree = /(?:^|[-/:])free(?:$|:|#)/i.test(String(inst.model || ''));
            const reportExact = (exported.anyCost && exported.costUsd > 0) || isFree;
            const patch = {
              usage: { ...u, calls: exported.calls },
              tokensIn,
              tokensOut,
              ...(costEst != null ? { costEstimate: costEst } : {}),
              ...(exported.turns > (inst.turns || 0) ? { turns: exported.turns } : {}),
              ...(reportExact ? { costUsd: exported.costUsd || 0 } : {}),
            };
            updateInst(run, inst, patch);
            enforceGuardrails(run);
            const costShown = patch.costUsd != null ? `$${patch.costUsd.toFixed(4)}` : costEst != null ? `~$${costEst.toFixed(4)}` : '';
            writeLog(`uso recuperado via opencode export · ${exported.turns} passos${costShown ? ` · ${costShown}` : ''}`);
          }
        } catch {}
      }
      const endedAt = new Date().toISOString();
      const durationMs = new Date(endedAt) - new Date(inst.startedAt);
      const endsWithQuestion = /\?["'”)\]*_\s]*$/.test(lastText.trim());
      if (endsWithQuestion) writeLog('pergunta: a instância terminou com uma pergunta em vez de concluir');
      if (prompts.length > 1) writeLog(`— conversa terminou em ${(durationMs / 1000).toFixed(1)}s`);
      let gitResultPatch = {};
      if (inst.git?.isWorktree && !run.workspacePurged && fs.existsSync(dir)) {
        try {
          const patchPath = instLogFile(run.id, inst.id, 'patch');
          const gitResult = await gitWorktreeLib.captureWorktreeDiff(dir, inst.git.baseSha, patchPath, {
            ignoreFiles: inst.git.ignoredRuleFiles || [],
          });
          gitResultPatch = { gitResult };
        } catch (e) {
          writeLog(`aviso: falha ao capturar git diff: ${e.message}`);
        }
      }
      log.end(); raw.end();
      const toolStats = tl.summary();
      updateInst(run, inst, {
        status,
        exitCode: code,
        endedAt,
        durationMs,
        ...outputsPatch(run, inst),
        ...gitResultPatch,
        askedQuestion: asked || endsWithQuestion,
        toolStats,
      });
      if (status !== 'cancelled' && status !== 'budget') runVerify(run, inst);
      onDone();
      emitEvent({ type: 'active_changed', count: procs.size + verifying.size });
      if (!run.instances.some((i) => ACTIVE.has(i.status))) onRunFinished(run);
    }
  }

  function verifyEnv() {
    const env = {};
    for (const [k, v] of Object.entries(process.env)) if (VERIFY_ENV_ALLOW.has(k.toUpperCase())) env[k] = v;
    if (process.versions.electron) env.ELECTRON_RUN_AS_NODE = '1';
    return { ...env, FORCE_COLOR: '0', NO_COLOR: '1' };
  }
  function appendInstLog(run, inst, line) {
    try { fs.appendFileSync(instLogFile(run.id, inst.id, 'log'), line + '\n'); } catch {}
    broadcast({ type: 'log', runId: run.id, instanceId: inst.id, line });
  }
  function runVerify(run, inst) {
    const snap = promptSnapshot(run);
    const snapScript = snap && path.join(snap, 'verify.js');
    const gitScript = path.join(verifyDir, run.id, '_git', 'verify.js');
    const script = (run.settings?.gitRepo?.verifyCmd && fs.existsSync(gitScript))
      ? gitScript
      : (snapScript && fs.existsSync(snapScript) ? snapScript : (fs.existsSync(gitScript) ? gitScript : null));
    if (!script) return;
    const key = `${run.id}/${inst.id}`;
    if (verifying.has(key)) return;
    const dir = instDir(run.id, inst.id);
    const startedAt = new Date().toISOString();
    updateInst(run, inst, { verify: { status: 'running', startedAt } });
    appendInstLog(run, inst, 'verificação: rodando os testes automáticos');
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'crucible-verify-'));
    const child = spawn(process.execPath, [script, dir], { cwd, windowsHide: true, detached: !IS_WIN, env: verifyEnv() });
    verifying.set(key, child);
    emitEvent({ type: 'active_changed', count: procs.size + verifying.size });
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
      if (!run.instances.includes(inst) || !getRun(run.id)) {
        emitEvent({ type: 'active_changed', count: procs.size + verifying.size });
        return;
      }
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
      if (!run.instances.some((i) => ACTIVE.has(i.status))) runRegressionsForRun(run);
      emitEvent({ type: 'active_changed', count: procs.size + verifying.size });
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
  let claudeProbeInFlight = false;
  const claudeProbeWaiters = [];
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
    probeTimer = setTimeout(() => killTree(child), 120000);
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

  const quotaSettingsFile = path.join(dataDir, 'quota.json');
  function quotaSettings() {
    let s = store ? (store.getSetting('quota.config', {}) || {}) : {};
    if (!isDesktop && fs.existsSync(quotaSettingsFile)) {
      try { s = { ...s, ...(readJson(quotaSettingsFile) || {}) }; } catch {}
    }
    const staleMin = Number(s.staleMin);
    const pollMin = Number(s.pollMin);
    return {
      claudeStartupProbe: s.claudeStartupProbe !== false,
      staleMin: Number.isFinite(staleMin) && staleMin > 0 ? staleMin : 15,
      pollMin: Number.isFinite(pollMin) && pollMin > 0 ? pollMin : 5,
    };
  }
  const startupQuotaEnabled = () => !/^(0|false|off|no|nao|não)$/i.test(String(process.env.CRUCIBLE_STARTUP_QUOTA ?? '').trim());
  const claudeWindowExpired = (q, now = Date.now()) =>
    !!q && Object.values(q.windows || {}).some((w) => Number.isFinite(w?.resetsAt) && w.resetsAt * 1000 <= now);
  function claudeQuotaStale(q, now = Date.now(), staleMin = 15) {
    const at = q?.at ? Date.parse(q.at) : NaN;
    if (!Number.isFinite(at) || now - at > staleMin * 60000) return true;
    return claudeWindowExpired(q, now);
  }
  function startQuotaPolling() {
    if (!startupQuotaEnabled() || quotaPollTimer) return;
    const envMs = Number(process.env.CRUCIBLE_QUOTA_POLL_MS);
    const ms = Number.isFinite(envMs) && envMs >= 1000 ? envMs : quotaSettings().pollMin * 60000;
    quotaPollTimer = setInterval(() => {
      if (shuttingDown) return;
      if (availability.antigravity) refreshAgyQuota({ poll: true });
      if (availability.codex) refreshCodexQuota({ poll: true });
      if (availability.claude && quotaSettings().claudeStartupProbe && claudeWindowExpired(latestQuota.claude)) {
        probeClaudeQuota({ poll: true });
      }
    }, ms);
    if (quotaPollTimer.unref) quotaPollTimer.unref();
  }
  function startupClaudeQuota() {
    if (!startupQuotaEnabled()) return;
    const cfg = quotaSettings();
    if (!cfg.claudeStartupProbe || !claudeQuotaStale(latestQuota.claude, Date.now(), cfg.staleMin)) return;
    probeClaudeQuota({ startup: true });
  }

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

  let codexModelsInFlight = false;
  let codexModelsAt = 0;
  function refreshCodexModels() {
    if (codexModelsInFlight) return;
    codexModelsInFlight = true;
    let child, timer, buf = '', settled = false, reqId = 2, pages = 0;
    const list = [];
    const seen = new Set();
    const effortSet = new Set();
    const EFFORT_ORDER = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'];
    const settle = () => {
      if (settled) return;
      settled = true; codexModelsInFlight = false;
      clearTimeout(timer);
      if (child && child.exitCode === null && child.signalCode === null) {
        try { child.stdin.end(); } catch {}
        setTimeout(() => { if (child.exitCode === null && child.signalCode === null) killTree(child); }, 3000).unref();
      }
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
          send({ method: 'initialized', params: {} });
          send({ id: reqId, method: 'model/list', params: { limit: 100 } });
        } else if (m.id === reqId) {
          if (m.error) return settle();
          const items = Array.isArray(m.result?.data) ? m.result.data : [];
          for (const it of items) {
            if (!it || it.hidden === true) continue;
            const id = String(it.model || it.id || '').trim();
            if (!id || seen.has(id)) continue;
            seen.add(id);
            const label = String(it.displayName || id).trim();
            const efforts = Array.isArray(it.supportedReasoningEfforts)
              ? [...new Set(it.supportedReasoningEfforts.map((e) => (typeof e === 'string' ? e : e?.reasoningEffort)).filter(Boolean))]
              : [];
            for (const ef of efforts) effortSet.add(ef);
            list.push(efforts.length ? { id, label, efforts } : { id, label });
          }
          const cursor = m.result?.nextCursor;
          if (cursor && pages < 5) {
            pages++;
            reqId++;
            send({ id: reqId, method: 'model/list', params: { limit: 100, cursor } });
          } else {
            if (list.length) {
              dynamicModels.codex = list;
              const sortedEfforts = [...effortSet].sort((a, b) => {
                const ia = EFFORT_ORDER.indexOf(a), ib = EFFORT_ORDER.indexOf(b);
                if (ia >= 0 && ib >= 0) return ia - ib;
                if (ia >= 0) return -1;
                if (ib >= 0) return 1;
                return a.localeCompare(b);
              });
              if (sortedEfforts.length) dynamicEfforts.codex = sortedEfforts;
              codexModelsAt = Date.now();
              broadcast({ type: 'models', provider: 'codex', models: list, ...(sortedEfforts.length ? { efforts: sortedEfforts } : {}) });
            }
            return settle();
          }
        }
      }
    });
    child.on('error', settle);
    child.on('close', () => { probes.delete(child); settle(); });
    send({ id: 1, method: 'initialize', params: { clientInfo: { name: 'crucible', version: '1.0' } } });
  }

  function onRunFinished(run) {
    if (run.finishedAt) return;
    const wsBytes = run.workspacePurged ? 0 : dirSizeBytes(runBaseDir(run.id)) + (logsRoot ? dirSizeBytes(runLogsDir(run.id)) : 0);
    if (!run.workspacePurged) {
      run.workspaceBytes = wsBytes;
      store.updateWorkspaceBytes(run.id, wsBytes);
    }
    updateRun(run, { finishedAt: new Date().toISOString() });
    runRegressionsForRun(run);
    emitEvent({ type: 'run_finished', run });
    if (run.suiteId) setImmediate(() => advanceSuite(run.suiteId));
    if (scheduler) setImmediate(() => { scheduler.tick().catch(() => {}); });
    if (run.instances.some((i) => i.provider === 'antigravity')) {
      refreshAgyQuota({ runId: run.id, phase: 'end' }, (q) => q && updateRun(run, { agyQuota: { start: run.agyQuota?.start || null, end: q } }));
    }
    if (run.instances.some((i) => i.provider === 'codex')) refreshCodexQuota({ runId: run.id, phase: 'end' });
    if (run.instances.some((i) => i.provider === 'opencode')) refreshOpenCodeCache();
    if (!run.settings.measureQuota || !run.instances.some((i) => i.provider === 'claude' && i.startedAt)) return;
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
  function readSuite(id) {
    return store.getSuite(id);
  }
  const saveSuite = (s) => store.saveSuite(s);
  const allSuites = () => store.listSuites();

  async function createSuite({ promptIds, instances, settings, rules, followUps, name, tags = null, isRemote = false }) {
    const lib = loadPrompts();
    const prompts = [...new Set(Array.isArray(promptIds) ? promptIds : [])].map((id) => lib.find((p) => p.id === id)).filter(Boolean);
    if (!prompts.length) throw Object.assign(new Error('Escolha ao menos um prompt da biblioteca.'), { status: 400 });
    if (prompts.length > 30) throw Object.assign(new Error('Uma suíte aceita até 30 prompts.'), { status: 400 });
    const now = new Date();
    const stamp = now.toISOString().slice(0, 16).replace('T', '_').replace(':', '');
    const title = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 80) || `Suíte de ${prompts.length} prompts`;
    let id = `${stamp}-suite-${slug(title, 24)}`;
    for (let n = 2; store.hasSuite(id); n++) id = `${stamp}-suite-${slug(title, 24)}-${n}`;
    const runIds = [];
    for (const p of prompts) {
      const run = await createRun({ prompt: p.prompt, rules, instances, settings, promptId: p.id, followUps, held: true, suiteId: id, isRemote });
      runIds.push(run.id);
    }
    const suite = { id, name: title, createdAt: now.toISOString(), promptIds: prompts.map((p) => p.id), runIds, instances, settings: getRun(runIds[0]).settings };
    saveSuite(suite);
    if (Array.isArray(tags) && tags.length) {
      try { suite.tags = store.setItemTags('suite', suite.id, tags); } catch {}
    }
    advanceSuite(id);
    return suite;
  }
  function advanceSuite(id) {
    const suite = readSuite(id);
    if (!suite || suite.cancelledAt) return;
    let allFinished = true;
    for (const rid of suite.runIds) {
      const run = getRun(rid);
      if (!run) continue;
      const hasQueued = run.instances.some((i) => i.status === 'queued');
      if (run.held) {
        if (run.settings?.holdReason === 'budget_exceeded' && !run.settings?.ignoreBudget) return;
        if (enforceGuardrails(run).blocked) return;
        if (scheduler) {
          const sc = scheduler.beforeSuiteAdvance(id);
          if (sc && !sc.allow) {
            run.settings = { ...(run.settings || {}), holdReason: sc.status, holdMessage: sc.reason || '' };
            saveRun(run);
            broadcast({ type: 'runs', runId: run.id });
            broadcast({ type: 'suite', suiteId: id });
            return;
          }
          if (run.settings?.holdReason === 'waiting_quota' || run.settings?.holdReason === 'waiting_window') {
            delete run.settings.holdReason;
            delete run.settings.holdMessage;
          }
        }
        run.held = false;
        saveRun(run);
        broadcast({ type: 'runs' });
        if (hasQueued) { pump(run); return; }
        continue;
      }
      if (run.instances.some((i) => ACTIVE.has(i.status))) return;
      if (!run.finishedAt) allFinished = false;
    }
    if (allFinished && suite.runIds.length) {
      emitEvent({ type: 'suite_finished', suite });
      if (scheduler) setImmediate(() => { scheduler.tick().catch(() => {}); });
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
  async function resumeSuite(suite, { ignoreBudget = false } = {}) {
    delete suite.cancelledAt;
    saveSuite(suite);
    for (const rid of suite.runIds) {
      const run = getRun(rid);
      if (!run) continue;
      if (ignoreBudget) {
        run.settings = { ...(run.settings || {}), ignoreBudget: true };
        delete run.settings.holdReason;
        delete run.settings.holdMessage;
      } else if (run.held && ['budget_exceeded', 'waiting_quota', 'waiting_window'].includes(run.settings?.holdReason)) {
        delete run.settings.holdReason;
        delete run.settings.holdMessage;
      }
      const todo = run.instances.filter((i) => i.status === 'interrupted' || (i.status === 'cancelled' && !i.startedAt) || (ignoreBudget && i.status === 'budget'));
      if (todo.length) {
        for (const inst of todo) await resetInstance(run, inst);
        delete run.finishedAt;
      }
      if (!run.instances.some((i) => i.status === 'running') && run.instances.some((i) => i.status === 'queued')) {
        run.held = true;
      }
      saveRun(run);
    }
    advanceSuite(suite.id);
  }
  function suiteDetail(suite) {
    const runTagsMap = store.getTagsMap('run');
    const rawRuns = suite.runIds.map(getRun).filter(Boolean);
    const byConfig = new Map();
    for (const r of rawRuns) {
      for (const i of r.instances || []) {
        if (ACTIVE.has(i.status)) continue;
        const ck = guardrailsLib.configKeyOf(i);
        const cur = byConfig.get(ck) || {
          configKey: ck,
          provider: i.provider,
          providerLabel: i.providerLabel,
          model: i.model,
          modelLabel: i.modelLabel,
          effort: i.effort || '',
          mode: i.mode,
          skills: i.skills || [],
          n: 0,
          passCount: 0,
        };
        cur.n++;
        if (statsLib.isInstancePass(i)) cur.passCount++;
        byConfig.set(ck, cur);
      }
    }
    const consistencySummary = [...byConfig.values()].map((g) => ({
      ...g,
      pass1: statsLib.passAtK(g.n, g.passCount, 1),
      passPow3: g.n >= 3 ? statsLib.passPowK(g.n, g.passCount, 3) : null,
      ci95: statsLib.wilsonCI(g.n, g.passCount),
    }));

    const runs = rawRuns.map((r) => {
      const meta = summarizeRunMeta(r);
      const rc = statsLib.analyzeRunConsistency(r);
      const regCount = store.listAlerts({ runId: r.id, unackedOnly: true }).filter((a) => a.kind === 'regression').length;
      return {
        id: r.id, name: r.name, title: r.promptRef?.title, promptId: r.promptRef?.id, type: r.promptRef?.type || null, hasVerify: !!r.promptRef?.verify,
        checkTotal: r.promptRef?.checklist?.length || 0, createdAt: r.createdAt, finishedAt: r.finishedAt || null, held: !!r.held,
        holdReason: r.settings?.holdReason || null, holdMessage: r.settings?.holdMessage || null,
        regressionsCount: regCount,
        ...(rc.hasRepeats ? { consistency: rc } : {}),
        tags: runTagsMap.get(r.id) || [], statusSummary: meta.statusSummary, hasErrors: meta.hasErrors, winner: meta.winner,
        instances: r.instances.map((i) => ({
          id: i.id, slot: i.slot, group: i.group, rep: i.rep, status: i.status, startedAt: i.startedAt, provider: i.provider, providerLabel: i.providerLabel, model: i.model, modelLabel: i.modelLabel,
          effort: i.effort, mode: i.mode, skills: i.skills, costUsd: i.costUsd, costEstimate: i.costEstimate, billing: i.billing, durationMs: i.durationMs, tokensIn: i.tokensIn, tokensOut: i.tokensOut,
          verify: i.verify ? { status: i.verify.status, passed: i.verify.passed, total: i.verify.total } : null, checkScore: i.checkScore, score: i.score,
        })),
      };
    });
    return { ...suite, tags: store.getItemTags('suite', suite.id), runs, consistencySummary };
  }

  // ---------- resumo de run, busca e presets ----------
  function summarizeRunMeta(run) {
    const insts = run?.instances || [];
    const hasErrors = insts.some((i) =>
      i.status === 'error' ||
      i.status === 'timeout' ||
      i.verify?.status === 'error' ||
      (i.verify?.status === 'done' && i.verify.total > 0 && i.verify.passed < i.verify.total)
    );
    let statusSummary = 'done';
    if (!run.held && insts.some((i) => ACTIVE.has(i.status))) statusSummary = 'running';
    else if (run.held) statusSummary = 'held';
    else if (insts.some((i) => i.status === 'interrupted')) statusSummary = 'interrupted';
    else if (
      (insts.length > 0 && insts.every((i) => i.status === 'error' || i.status === 'timeout')) ||
      (hasErrors && !insts.some((i) => i.status === 'done'))
    ) statusSummary = 'error';

    const doneInsts = insts.filter((i) => i.status === 'done');
    let winner = null;
    if (doneInsts.length >= 2) {
      const verifyRate = (i) => (i.verify?.status === 'done' && i.verify.total > 0 ? i.verify.passed / i.verify.total : null);
      const costVal = (i) => (i.costUsd != null ? i.costUsd : i.costEstimate != null ? i.costEstimate : null);
      const anyVerify = doneInsts.some((i) => verifyRate(i) != null);
      const anyScore = doneInsts.some((i) => i.score != null);
      const anyCheck = doneInsts.some((i) => i.checkScore != null);
      const anyCost = doneInsts.some((i) => costVal(i) != null);

      const cmp = (a, b) => {
        if (anyVerify) {
          const va = verifyRate(a) ?? -1, vb = verifyRate(b) ?? -1;
          if (Math.abs(vb - va) > 1e-9) return vb - va;
        }
        if (anyScore) {
          const sa = a.score ?? -1, sb = b.score ?? -1;
          if (Math.abs(sb - sa) > 1e-9) return sb - sa;
        }
        if (anyCheck) {
          const ca = a.checkScore ?? -1, cb = b.checkScore ?? -1;
          if (cb !== ca) return cb - ca;
        }
        if (anyCost) {
          const ka = costVal(a) ?? Infinity, kb = costVal(b) ?? Infinity;
          if (Math.abs(ka - kb) > 1e-9) return ka - kb;
        }
        return 0;
      };
      const sorted = [...doneInsts].sort(cmp);
      const tied = cmp(sorted[0], sorted[1]) === 0 && (sorted[0].provider !== sorted[1].provider || sorted[0].model !== sorted[1].model);
      if (!tied) {
        const w = sorted[0], s = sorted[1];
        let basis = 'custo';
        if (anyVerify && Math.abs((verifyRate(w) ?? -1) - (verifyRate(s) ?? -1)) > 1e-9) basis = 'testes';
        else if (anyScore && Math.abs((w.score ?? -1) - (s.score ?? -1)) > 1e-9) basis = 'nota';
        else if (anyCheck && (w.checkScore ?? -1) !== (s.checkScore ?? -1)) basis = 'checklist';
        winner = { provider: w.provider, model: w.model, modelLabel: w.modelLabel || w.model, basis };
      }
    }

    const seenModels = new Set();
    const models = [];
    for (const i of insts) {
      const k = `${i.provider}/${i.model}`;
      if (seenModels.has(k)) continue;
      seenModels.add(k);
      models.push({ provider: i.provider, model: i.model, modelLabel: i.modelLabel || i.model });
    }
    return { statusSummary, hasErrors, winner, models };
  }

  function suggestedPresets() {
    const ps = loadProviders();
    const avail = Object.entries(ps).filter(([k, p]) => !p.experimental && availability[k]).map(([k, p]) => ({ key: k, p }));
    const pick = avail.length ? avail : Object.entries(ps).filter(([, p]) => !p.experimental).slice(0, 3).map(([k, p]) => ({ key: k, p }));
    const out = [];
    if (pick.length >= 2) {
      out.push({
        id: 'sug-cross-cli',
        name: 'Comparação entre CLIs instalados',
        description: 'Primeiro modelo padrão de cada harness detectado.',
        suggestion: true,
        instances: pick.slice(0, 4).map(({ key, p }) => {
          const m0 = p.models?.[0];
          const mEffs = Array.isArray(m0?.efforts) ? m0.efforts : (p.efforts || []);
          return {
            provider: key,
            model: m0?.id || '',
            effort: mEffs.includes('medium') ? 'medium' : (mEffs[0] || ''),
            mode: 'pure',
            skills: [],
            plugins: [],
            options: {},
          };
        }),
        settings: { permissions: 'full', timeoutMin: 20, repeats: 1, schedule: 'parallel', maxParallel: 4, measureQuota: true },
      });
    }
    if (ps.claude && (availability.claude || !avail.length)) {
      const claudeModel = ps.claude.models?.[1]?.id || ps.claude.models?.[0]?.id || 'claude-sonnet-5-5';
      out.push({
        id: 'sug-claude-modes',
        name: 'Claude: 3 modos de isolamento',
        description: 'Mesmo modelo em Só o modelo, Com skills e Livre.',
        suggestion: true,
        instances: ['pure', 'skills', 'full'].map((mode) => ({
          provider: 'claude',
          model: claudeModel,
          effort: 'medium',
          mode,
          skills: [],
          plugins: [],
          options: {},
        })),
        settings: { permissions: 'full', timeoutMin: 20, repeats: 1, schedule: 'parallel', maxParallel: 3, measureQuota: true },
      });
    }
    const fastInsts = [];
    if (ps.claude && (availability.claude || !avail.length)) fastInsts.push({ provider: 'claude', model: ps.claude.models?.find((m) => /haiku|sonnet/i.test(m.id))?.id || ps.claude.models?.[0]?.id || '', effort: 'low', mode: 'pure', skills: [], plugins: [], options: {} });
    if (ps.antigravity && (availability.antigravity || !avail.length)) fastInsts.push({ provider: 'antigravity', model: ps.antigravity.models?.find((m) => /flash|hydrogen/i.test(m.id))?.id || ps.antigravity.models?.[0]?.id || '', effort: 'low', mode: 'pure', skills: [], plugins: [], options: {} });
    if (ps.codex && (availability.codex || !avail.length)) fastInsts.push({ provider: 'codex', model: ps.codex.models?.at(-1)?.id || ps.codex.models?.[0]?.id || '', effort: 'low', mode: 'pure', skills: [], plugins: [], options: {} });
    if (fastInsts.length) {
      out.push({
        id: 'sug-fast',
        name: 'Modelos rápidos',
        description: 'Configuração leve com esforço baixo para triagem.',
        suggestion: true,
        instances: fastInsts,
        settings: { permissions: 'full', timeoutMin: 10, repeats: 1, schedule: 'parallel', maxParallel: 4, measureQuota: true },
      });
    }
    return out;
  }

  // ---------- histórico ----------
  function historyRows() {
    const rows = [];
    const runs = allRuns();
    const runTagsMap = store.getTagsMap('run');
    const regCounts = new Map();
    for (const a of store.listAlerts({ unackedOnly: true, limit: 500 })) {
      if (a.kind === 'regression' && a.runId) regCounts.set(a.runId, (regCounts.get(a.runId) || 0) + 1);
    }
    const byConfig = new Map();
    const byPromptConfig = new Map();
    const runMetaMap = new Map();
    for (const r of runs) {
      const meta = summarizeRunMeta(r);
      const tags = runTagsMap.get(r.id) || [];
      runMetaMap.set(r.id, { meta, tags });
      const pKey = guardrailsLib.promptKeyOf(r);
      for (const i of r.instances) {
        const cKey = guardrailsLib.configKeyOf(i);
        const passed = !ACTIVE.has(i.status) ? statsLib.isInstancePass(i) : null;
        if (passed !== null) {
          const cg = byConfig.get(cKey) || { n: 0, passCount: 0 };
          cg.n++;
          if (passed) cg.passCount++;
          byConfig.set(cKey, cg);
          const pk = `${pKey}::${cKey}`;
          const pg = byPromptConfig.get(pk) || { n: 0, passCount: 0 };
          pg.n++;
          if (passed) pg.passCount++;
          byPromptConfig.set(pk, pg);
        }
        rows.push({
          runId: r.id, createdAt: r.createdAt, prompt: r.prompt.slice(0, 160), schedule: r.settings?.schedule, permissions: r.settings?.permissions,
          id: i.id, provider: i.provider, providerLabel: i.providerLabel, model: i.model, modelLabel: i.modelLabel, effort: i.effort, mode: i.mode,
          skills: i.skills, variantLabel: i.variantLabel || null, status: i.status, durationMs: i.durationMs, turns: i.turns, usage: i.usage, tokensIn: i.tokensIn, tokensOut: i.tokensOut,
          costUsd: i.costUsd, costEstimate: i.costEstimate, billing: i.billing, quotaStart: i.quotaStart, score: i.score, askedQuestion: i.askedQuestion, group: i.group, rep: i.rep, category: r.promptRef?.category,
          promptTitle: r.promptRef?.title, runName: r.name, checkScore: i.checkScore, checkTotal: r.promptRef?.checklist?.length,
          type: r.promptRef?.type || null, verifyStatus: i.verify?.status || null, verifyPassed: i.verify?.status === 'done' ? i.verify.passed : null, verifyTotal: i.verify?.status === 'done' ? i.verify.total : null,
          leaks: i.leaks?.length || 0, isolation: i.isolation, cliVersion: i.cliVersion,
          toolCalls: i.toolStats?.calls ?? null, turnTotal: i.turnTotal || 1, suiteId: r.suiteId || null,
          tags, runStatus: meta.statusSummary, runHasErrors: meta.hasErrors, runWinner: meta.winner,
          regressionsCount: regCounts.get(r.id) || 0, configKey: cKey, passed,
        });
      }
    }
    const consistencyByConfig = {};
    for (const [ck, cg] of byConfig.entries()) {
      consistencyByConfig[ck] = {
        n: cg.n,
        passCount: cg.passCount,
        pass1: statsLib.passAtK(cg.n, cg.passCount, 1),
        passPow3: cg.n >= 3 ? statsLib.passPowK(cg.n, cg.passCount, 3) : null,
        ci95: statsLib.wilsonCI(cg.n, cg.passCount),
      };
    }
    return {
      rows,
      consistencyByConfig,
      runs: runs.map((r) => {
        const { meta, tags } = runMetaMap.get(r.id);
        const rc = statsLib.analyzeRunConsistency(r);
        return {
          id: r.id, name: r.name, title: r.promptRef?.title, createdAt: r.createdAt, prompt: r.prompt.slice(0, 160),
          quota: r.quota, probe: r.probe, schedule: r.settings?.schedule, count: r.instances.length, workspacePurged: !!r.workspacePurged,
          held: !!r.held, holdReason: r.settings?.holdReason || null,
          tags, statusSummary: meta.statusSummary, hasErrors: meta.hasErrors, winner: meta.winner, models: meta.models,
          regressionsCount: regCounts.get(r.id) || 0,
          pass1: rc.groups[0]?.passAt?.['1'] ?? null,
          passPow3: rc.groups[0]?.passPow?.['3'] ?? null,
        };
      }),
    };
  }

  // ---------- compartilhamento ----------
  function runDisplayName(run) {
    if (run.name) return run.name;
    if (run.promptRef?.title) return run.promptRef.title.replace(/^[^·]+·\s*/, '');
    const w = run.prompt.trim().split(/\s+/);
    return w.slice(0, 6).join(' ') + (w.length > 6 ? '…' : '');
  }
  function copyResult(src, dst) {
    const skipTop = new Set([...RULE_FILES, ...INTERNAL_ROOT_FILES, ...HIDDEN_ROOT_DIRS]);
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
      const winTar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
      const [cmd, args] = IS_WIN ? [winTar, ['-a', '-c', '-f', zipPath, '-C', dir, '.']] : ['zip', ['-qr', zipPath, '.']];
      execFile(cmd, args, { cwd: dir, windowsHide: true }, (err, _out, stderr) => {
        if (!err && fs.existsSync(zipPath)) return resolve();
        reject(new Error(`não foi possível criar o zip (${String(stderr || err?.message || '').trim().split('\n')[0] || 'arquivo não gerado'})`));
      });
    });
  }
  function unzipDir(zipPath, destDir) {
    return new Promise((resolve, reject) => {
      fs.mkdirSync(destDir, { recursive: true });
      const winTar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
      const [cmd, args] = IS_WIN ? [winTar, ['-xf', zipPath, '-C', destDir]] : ['unzip', ['-oq', zipPath, '-d', destDir]];
      execFile(cmd, args, { windowsHide: true }, (err, _out, stderr) => {
        if (!err) return resolve();
        reject(new Error(`não foi possível extrair o zip (${String(stderr || err?.message || '').trim().split('\n')[0] || 'erro'})`));
      });
    });
  }
  function dirSizeBytes(dir) {
    if (!dir || !fs.existsSync(dir)) return 0;
    let total = 0;
    const walk = (d) => {
      let entries; try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
      for (const e of entries) {
        const full = path.join(d, e.name);
        if (e.isDirectory()) walk(full);
        else if (e.isFile()) { try { total += fs.statSync(full).size; } catch {} }
      }
    };
    walk(dir);
    return total;
  }
  function formatStamp() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
  }
  function storageStatsSnapshot() {
    const base = store.getStorageStats({ dataDir, workspacesDir, logsDir: logsRoot, sharesDir });
    const verifyBytes = dirSizeBytes(verifyDir);
    const customPromptsBytes = dirSizeBytes(customPromptsDir);
    const backupsBytes = dirSizeBytes(backupsDir);
    const whisperBytes = whisper ? dirSizeBytes(whisper.whisperDir) : 0;
    const extraCounts = db.get(`SELECT
      (SELECT COUNT(*) FROM instances) AS instances,
      (SELECT COUNT(*) FROM suites) AS suites,
      (SELECT COUNT(*) FROM folders) AS folders,
      (SELECT COUNT(*) FROM shares) AS shares,
      (SELECT COUNT(*) FROM custom_prompts) AS customPrompts,
      (SELECT COUNT(*) FROM quota_log) AS quotaLogs`) || {};
    return {
      dataDir,
      dbPath,
      isDesktop,
      sizes: {
        db: base.dbBytes,
        workspaces: base.workspacesBytes,
        logs: base.logsBytes,
        shares: base.sharesBytes,
        verify: verifyBytes,
        customPrompts: customPromptsBytes,
        backups: backupsBytes,
        whisper: whisperBytes,
        total: base.totalBytes + verifyBytes + customPromptsBytes + backupsBytes + whisperBytes,
      },
      counts: {
        runs: base.runsTotal,
        purgedRuns: base.runsPurged,
        runsWithWorkspace: base.runsWithWorkspace,
        instances: Number(extraCounts.instances) || 0,
        suites: Number(extraCounts.suites) || 0,
        folders: Number(extraCounts.folders) || 0,
        shares: Number(extraCounts.shares) || 0,
        customPrompts: Number(extraCounts.customPrompts) || 0,
        quotaLogs: Number(extraCounts.quotaLogs) || 0,
      },
    };
  }
  const shareInactive = (s) => !!s.revoked || (!!s.expiresAt && Date.now() > Date.parse(s.expiresAt));
  function pruneSite(extraRun) {
    const dead = new Set();
    for (const r of [...allRuns(), extraRun]) for (const s of r?.shares || []) if (s.url && shareInactive(s)) dead.add(s.id);
    for (const id of dead) fs.rmSync(path.join(cloud.SITE_DIR, 's', id), { recursive: true, force: true });
  }
  async function revokeShare(run, shareId) {
    const s = (run.shares || []).find((x) => x.id === shareId && x.url);
    if (!s) throw Object.assign(new Error('Link não encontrado.'), { status: 404 });
    await cloud.setMeta(shareId, { revoked: true }, new URL(s.url).origin);
    s.revoked = true; s.revokedAt = new Date().toISOString();
    saveRun(run);
    try { pruneSite(run); await cloud.deploy(); } catch {}
    return s;
  }
  async function createShare(run, { blind, includeLogs, publish, days, voting }) {
    voting = !!(publish && voting);
    const shareId = crypto.randomBytes(4).toString('hex');
    const folder = `${run.id}--${blind ? 'cego' : 'identificado'}--${shareId}`;
    const dir = path.join(sharesDir, folder);
    fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });
    const order = blind ? shuffle(run.instances) : run.instances;
    const mapping = {};
    const items = order.map((inst, k) => {
      const key = blind ? `modelo-${blindName(k).slice(7).toLowerCase()}` : inst.id;
      mapping[key] = inst.id;
      const src = instDir(run.id, inst.id);
      const dst = path.join(dir, 'resultados', key);
      if (fs.existsSync(src)) copyResult(src, dst); else fs.mkdirSync(dst, { recursive: true });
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
        const lf = instLogFile(run.id, inst.id, 'log');
        if (fs.existsSync(lf)) { fs.mkdirSync(path.join(dir, 'logs'), { recursive: true }); fs.copyFileSync(lf, path.join(dir, 'logs', `${key}.txt`)); hasLog = true; }
      }
      return {
        ...item, hasLog, provider: inst.provider, sub: `${inst.providerLabel} · ${MODE_PT[inst.mode] || inst.mode}`, status: inst.status,
        ...(inst.variantLabel ? { variantLabel: inst.variantLabel } : {}),
        metrics: { durationMs: inst.durationMs, tokensIn: inst.tokensIn, tokensOut: inst.tokensOut, costUsd: inst.costUsd, costEstimate: inst.costEstimate, billing: inst.billing, turns: inst.turns, fileCount: inst.fileCount },
      };
    });
    const data = {
      format: 'modelmark-share', version: 1, shareId, runId: run.id, blind, voting, name: runDisplayName(run),
      createdAt: run.createdAt, sharedAt: new Date().toISOString(), prompt: run.prompt, items,
      ...(!blind && run.settings?.experiment ? { experiment: run.settings.experiment } : {}),
      type: run.promptRef?.type || null, typeLabel: TYPES[run.promptRef?.type]?.label || null,
    };
    fs.writeFileSync(path.join(dir, 'data.js'), `window.MM_SHARE = ${JSON.stringify(data, null, 2)};\n`);
    fs.copyFileSync(path.join(viewDir, 'index.html'), path.join(dir, 'index.html'));
    fs.copyFileSync(path.join(viewDir, 'viewer.js'), path.join(dir, 'assets', 'viewer.js'));
    fs.copyFileSync(path.join(viewDir, 'viewer.css'), path.join(dir, 'assets', 'viewer.css'));
    fs.copyFileSync(path.join(publicDir, 'styles.css'), path.join(dir, 'assets', 'styles.css'));
    fs.copyFileSync(path.join(publicDir, 'favicon.svg'), path.join(dir, 'assets', 'favicon.svg'));
    fs.copyFileSync(path.join(publicDir, 'ui.js'), path.join(dir, 'assets', 'ui.js'));
    fs.copyFileSync(path.join(publicDir, 'outputs.js'), path.join(dir, 'assets', 'outputs.js'));
    fs.copyFileSync(path.join(publicDir, 'format.js'), path.join(dir, 'assets', 'format.js'));
    fs.writeFileSync(path.join(dir, 'LEIA-ME.txt'), [
      `Crucible · ${data.name}`, '',
      '1. Descompacte esta pasta.',
      '2. Abra o arquivo index.html no Chrome, Edge ou Firefox.',
      blind ? '\nOs resultados estão identificados só por letra, em ordem aleatória.' : '',
    ].join('\r\n'));
    let url = null, file = null, expiresAt = null;
    if (publish) {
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
      try { await zipDir(dir, path.join(sharesDir, zipName)); }
      catch (e) { fs.rmSync(dir, { recursive: true, force: true }); throw e; }
      file = zipName;
    }
    const share = { id: shareId, blind, voting, includeLogs: !blind && !!includeLogs, createdAt: data.sharedAt, folder, file, url, expiresAt, mapping };
    run.shares = [...(run.shares || []), share];
    saveRun(run);
    return share;
  }

  // ---------- pastas da lista lateral ----------
  const ITEM_TYPES = new Set(['run', 'suite']);
  const itemExists = (type, id) => itemIdOk(id) && (type === 'run' ? !!getRun(id) : type === 'suite' ? !!readSuite(id) : false);
  const listFolders = () => store.listFolders(itemExists);
  const removeFromFolders = (type, id) => {
    if (store.removeFromFolders(type, id)) broadcast({ type: 'folders' });
  };
  const folderError = (status, error) => Object.assign(new Error(error), { status });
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
      const folder = store.createFolder(body.name);
      broadcast({ type: 'folders' });
      return send(res, 200, folder);
    }
    if (p === '/api/folders/move') {
      if (req.method !== 'POST') return send(res, 405, { error: 'Use POST' });
      const body = await folderBody(req);
      if (!ITEM_TYPES.has(body.type)) throw folderError(400, 'Tipo de item inválido: use run ou suite.');
      if (!itemIdOk(body.id)) throw folderError(400, 'Id de item inválido.');
      if (!itemExists(body.type, body.id)) throw folderError(404, body.type === 'run' ? 'Benchmark não encontrado' : 'Suíte não encontrada');
      const r = store.moveFolderItem(body.type, body.id, body.folderId);
      broadcast({ type: 'folders' });
      return send(res, 200, r);
    }
    const m = p.match(/^\/api\/folders\/([^/]+)(?:\/(rename))?$/);
    if (!m) return send(res, 404, { error: 'not found' });
    if (!FOLDER_ID.test(m[1])) return send(res, 400, { error: 'Id de pasta inválido.' });
    const folder = store.getFolder(m[1], itemExists);
    if (!folder) return send(res, 404, { error: 'Pasta não encontrada' });
    if (m[2] === 'rename') {
      if (req.method !== 'POST') return send(res, 405, { error: 'Use POST' });
      const r = store.renameFolder(folder.id, (await folderBody(req)).name);
      broadcast({ type: 'folders' });
      return send(res, 200, r);
    }
    if (req.method === 'DELETE') {
      const r = store.deleteFolder(folder.id);
      broadcast({ type: 'folders' });
      return send(res, 200, r);
    }
    if (req.method === 'GET') return send(res, 200, folder);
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

  function guardRequest(req, res) {
    if (!LOCAL_HOSTS.has(String(req.headers.host || '').toLowerCase())) { send(res, 403, { error: 'Host não permitido' }); return false; }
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
      if (p === '/api/settings' && req.method === 'GET') {
        return send(res, 200, store.getAllSettings());
      }
      if (p === '/api/settings' && req.method === 'PATCH') {
        const body = await readBody(req);
        const settings = store.patchSettings(body);
        return send(res, 200, { ok: true, settings });
      }
      if (p === '/api/providers/recheck' && req.method === 'POST') {
        await probeProviderAvailability({ startup: false });
        return send(res, 200, { availability, cliVersions: cliVersionInfo(), diagnostics: diagnostics() });
      }
      if (p === '/api/config' && req.method === 'GET') {
        if (availability.antigravity && Date.now() - agyModelsAt > 60000) refreshAgyModels();
        if (availability.codex && Date.now() - codexModelsAt > 60000) refreshCodexModels();
        refreshRemotePricing().catch(() => {});
        return send(res, 200, {
          providers: loadProviders(), availability, cliVersions: cliVersionInfo(), diagnostics: diagnostics(), skills: listSkills(), plugins: listClaudePlugins(),
          pricing: loadPricing(), types: TYPES, tools: toolAvailability,
          quota: latestQuota, providerStats, providerSummary: localProviderSummary(),
          rules: fs.readFileSync(path.join(resourcesDir, 'rules.default.md'), 'utf8'), previewOrigin,
          settings: store.getAllSettings(), guardrails: store.getGuardrailsConfig(), isDesktop, buildInfo,
          voice: whisper ? whisper.getStatus() : null,
          skipOnboarding: /^(1|true|yes)$/i.test(String(process.env.CRUCIBLE_SKIP_ONBOARDING || '').trim()),
        });
      }
      if (p === '/api/voice/status' && req.method === 'GET') {
        return send(res, 200, whisper.getStatus());
      }
      if (p === '/api/voice/config' && req.method === 'PATCH') {
        const body = await readBody(req);
        try {
          return send(res, 200, { ok: true, status: whisper.updateConfig(body) });
        } catch (e) {
          return send(res, 400, { error: e.message });
        }
      }
      if (p === '/api/voice/setup' && req.method === 'POST') {
        const body = await readBody(req);
        try {
          const out = whisper.startSetup({
            modelId: body.modelId || body.model || undefined,
            includeRuntime: body.includeRuntime !== false,
          });
          return send(res, 200, out);
        } catch (e) {
          return send(res, 400, { error: e.message });
        }
      }
      if (p === '/api/voice/setup/cancel' && req.method === 'POST') {
        await readBody(req).catch(() => ({}));
        return send(res, 200, whisper.cancelSetup());
      }
      if (p.startsWith('/api/voice/models/') && req.method === 'DELETE') {
        await readBody(req).catch(() => ({}));
        const modelId = p.slice('/api/voice/models/'.length);
        try {
          return send(res, 200, { ok: true, status: whisper.deleteModel(modelId) });
        } catch (e) {
          return send(res, 400, { error: e.message });
        }
      }
      if (p === '/api/voice/transcribe' && req.method === 'POST') {
        const body = await readBody(req);
        const b64 = String(body.audioBase64 || '').trim();
        if (!b64) return send(res, 400, { error: 'Áudio ausente na requisição.' });
        if (b64.length > Math.ceil(whisperLib.MAX_WAV_BYTES * 1.4)) {
          return send(res, 413, { error: 'Áudio excede o limite máximo de 25 MB.' });
        }
        const wavBuffer = Buffer.from(b64, 'base64');
        try {
          const result = await whisper.transcribe({
            wavBuffer,
            modelId: body.model || undefined,
            language: body.language || undefined,
          });
          return send(res, 200, result);
        } catch (e) {
          return send(res, e.statusCode || 500, { error: e.message });
        }
      }
      if (p === '/api/storage' && req.method === 'GET') {
        return send(res, 200, storageStatsSnapshot());
      }
      if (p === '/api/storage/backup' && req.method === 'POST') {
        const body = await readBody(req);
        const includeWorkspaces = body.includeWorkspaces === true;
        const ext = includeWorkspaces ? 'zip' : 'db';
        const defaultPath = path.join(backupsDir, `crucible-backup-${formatStamp()}.${ext}`);
        const finalPath = body.destPath ? path.resolve(String(body.destPath)) : defaultPath;
        fs.mkdirSync(path.dirname(finalPath), { recursive: true });
        if (!includeWorkspaces) {
          db.backupTo(finalPath);
        } else {
          const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'crucible-bkp-'));
          try {
            db.backupTo(path.join(tmp, 'crucible.db'));
            if (fs.existsSync(workspacesDir)) fs.cpSync(workspacesDir, path.join(tmp, 'workspaces'), { recursive: true });
            if (logsRoot && fs.existsSync(logsRoot)) fs.cpSync(logsRoot, path.join(tmp, 'logs'), { recursive: true });
            if (fs.existsSync(verifyDir)) fs.cpSync(verifyDir, path.join(tmp, 'verify'), { recursive: true });
            if (fs.existsSync(customPromptsDir)) fs.cpSync(customPromptsDir, path.join(tmp, 'custom-prompts'), { recursive: true });
            fs.rmSync(finalPath, { force: true });
            await zipDir(tmp, finalPath);
          } finally {
            fs.rmSync(tmp, { recursive: true, force: true });
          }
        }
        const bytes = fs.existsSync(finalPath) ? fs.statSync(finalPath).size : 0;
        return send(res, 200, { ok: true, path: finalPath, bytes, includeWorkspaces });
      }
      if (p === '/api/storage/restore' && req.method === 'POST') {
        if (hasActiveRuns()) return send(res, 409, { error: 'Encerre os benchmarks em andamento antes de restaurar um backup.' });
        const body = await readBody(req);
        const srcRaw = String(body.sourcePath || '').trim();
        if (!srcRaw) return send(res, 400, { error: 'Informe o caminho do arquivo de backup.' });
        const srcPath = path.resolve(srcRaw);
        if (!fs.existsSync(srcPath) || !fs.statSync(srcPath).isFile()) {
          return send(res, 400, { error: 'Arquivo de backup não encontrado.' });
        }
        let tmp = null;
        try {
          let candidateDb = srcPath;
          let extraDir = null;
          if (/\.zip$/i.test(srcPath)) {
            tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'crucible-rst-'));
            await unzipDir(srcPath, tmp);
            candidateDb = path.join(tmp, 'crucible.db');
            extraDir = tmp;
          }
          const chk = integrityCheck(candidateDb);
          if (!chk.ok) return send(res, 400, { error: chk.error });
          if (path.resolve(candidateDb) === path.resolve(dbPath)) {
            return send(res, 400, { error: 'O backup selecionado já é o banco ativo.' });
          }

          fs.mkdirSync(backupsDir, { recursive: true });
          const preRestoreBackup = path.join(backupsDir, `pre-restore-${formatStamp()}.db`);
          db.backupTo(preRestoreBackup);

          db.checkpoint();
          db.close();
          for (const ext of ['-wal', '-shm']) fs.rmSync(dbPath + ext, { force: true });
          fs.copyFileSync(candidateDb, dbPath);

          if (extraDir) {
            const swapFolder = (subName, targetDir) => {
              const srcSub = path.join(extraDir, subName);
              if (!targetDir || !fs.existsSync(srcSub)) return;
              fs.rmSync(targetDir, { recursive: true, force: true });
              fs.cpSync(srcSub, targetDir, { recursive: true });
            };
            swapFolder('workspaces', workspacesDir);
            if (logsRoot) swapFolder('logs', logsRoot);
            swapFolder('verify', verifyDir);
            swapFolder('custom-prompts', customPromptsDir);
          }

          db = openDb(dbPath);
          store = createStore({ db });
          api.reloadFromStore();
          return send(res, 200, { ok: true, preRestoreBackup });
        } finally {
          if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
        }
      }
      if (p === '/api/storage/migrate-legacy' && req.method === 'POST') {
        const body = await readBody(req);
        try {
          const summary = migrateLegacyDir({
            sourceDir: body.sourceDir,
            store,
            dataDir,
            workspacesDir,
            logsDir: logsRoot,
            verifyDir,
            secretStore,
            isDesktop,
          });
          api.reloadFromStore();
          return send(res, 200, { ok: true, ...summary });
        } catch (e) {
          return send(res, e.status || 500, { error: e.message });
        }
      }
      if (p === '/api/pricing/sync' && req.method === 'POST') {
        try {
          const synced = await refreshRemotePricing({ force: true });
          return send(res, 200, { pricing: loadPricing(), synced });
        } catch (e) { return send(res, 502, { error: `Falha ao atualizar preços: ${e.message}` }); }
      }
      if (p === '/api/quota') return send(res, 200, latestQuota);
      if (p === '/api/prompts') return send(res, 200, loadPrompts());
      if (p === '/api/custom-prompts' && req.method === 'GET') {
        return send(res, 200, { prompts: store.listCustomPrompts().map(formatCustomPromptItem) });
      }
      if (p === '/api/custom-prompts' && req.method === 'POST') {
        if (isRemoteReq(req)) return send(res, 403, { error: 'Criação e edição de prompts só estão disponíveis no PC host.' });
        try {
          const body = await readBody(req);
          const spec = { ...body };
          if ('verifierConfig' in spec) spec.verifierConfig = customPromptsLib.normalizeVerifierConfig(spec.verifierConfig);
          const created = store.saveCustomPrompt(spec);
          broadcast({ type: 'prompts' });
          return send(res, 201, formatCustomPromptItem(created));
        } catch (e) { return send(res, e.status || 500, { error: e.message }); }
      }
      if (p === '/api/custom-prompts/import-md' && req.method === 'POST') {
        if (isRemoteReq(req)) return send(res, 403, { error: 'Importação de prompts só está disponível no PC host.' });
        try {
          const body = await readBody(req);
          const parsed = customPromptsLib.parsePromptMarkdown(body.markdown ?? body.text ?? '');
          if (body.save) {
            const created = store.saveCustomPrompt({ ...parsed, tags: Array.isArray(body.tags) ? body.tags : [] });
            broadcast({ type: 'prompts' });
            return send(res, 201, { prompt: formatCustomPromptItem(created), parsed });
          }
          return send(res, 200, { parsed });
        } catch (e) { return send(res, e.status || 500, { error: e.message }); }
      }
      let cpm;
      if ((cpm = p.match(/^\/api\/custom-prompts\/([^/]+)(?:\/(update|duplicate|test-verifier|fixtures|export))?$/))) {
        const pid = cpm[1];
        const action = cpm[2] || null;
        if (action === 'export' && req.method === 'GET') {
          const target = store.getCustomPrompt(pid) || loadPrompts().find((x) => x.id === pid);
          if (!target) return send(res, 404, { error: 'Prompt não encontrado.' });
          const md = customPromptsLib.exportPromptMarkdown(target);
          if (url.searchParams.get('format') === 'json') return send(res, 200, { markdown: md });
          res.writeHead(200, {
            'Content-Type': 'text/markdown; charset=utf-8',
            'Content-Disposition': `attachment; filename="${pid.replace(/[^a-z0-9_-]/gi, '_')}.md"`,
            'Cache-Control': 'no-store',
          });
          return res.end(md);
        }
        if (!action && req.method === 'GET') {
          const cp = store.getCustomPrompt(pid);
          if (!cp) return send(res, 404, { error: 'Prompt personalizado não encontrado.' });
          return send(res, 200, formatCustomPromptItem(cp));
        }
        if (!action && req.method === 'DELETE') {
          if (isRemoteReq(req)) return send(res, 403, { error: 'Exclusão de prompts só está disponível no PC host.' });
          const ok = store.deleteCustomPrompt(pid);
          if (!ok) return send(res, 404, { error: 'Prompt personalizado não encontrado.' });
          fs.rmSync(path.join(customPromptsDir, pid), { recursive: true, force: true });
          broadcast({ type: 'prompts' });
          return send(res, 200, { ok: true, id: pid });
        }
        if (action === 'update' && req.method === 'POST') {
          if (isRemoteReq(req)) return send(res, 403, { error: 'Edição de prompts só está disponível no PC host.' });
          try {
            const body = await readBody(req);
            const spec = { ...body };
            if ('verifierConfig' in spec) spec.verifierConfig = customPromptsLib.normalizeVerifierConfig(spec.verifierConfig);
            const updated = store.saveCustomPrompt(spec, pid);
            broadcast({ type: 'prompts' });
            return send(res, 200, formatCustomPromptItem(updated));
          } catch (e) { return send(res, e.status || 500, { error: e.message }); }
        }
        if (action === 'duplicate' && req.method === 'POST') {
          if (isRemoteReq(req)) return send(res, 403, { error: 'Duplicação de prompts só está disponível no PC host.' });
          try {
            const body = await readBody(req);
            const customSrc = store.getCustomPrompt(pid);
            const builtinSrc = !customSrc ? loadPrompts().find((x) => x.id === pid && x.source === 'builtin') : null;
            if (!customSrc && !builtinSrc) return send(res, 404, { error: 'Prompt não encontrado.' });
            let created;
            if (customSrc) {
              created = store.saveCustomPrompt({
                title: body.title || `${customSrc.title} (cópia)`,
                category: customSrc.category,
                type: customSrc.type,
                difficulty: customSrc.difficulty,
                body: customSrc.body,
                followUps: customSrc.followUps,
                checklist: customSrc.checklist,
                verifierKind: customSrc.verifierKind,
                verifierConfig: customSrc.verifierConfig,
                verifierScript: customSrc.verifierScript,
                requires: customSrc.requires,
                tags: customSrc.tags,
              });
              const srcFx = customPromptFixturesDir(pid);
              if (fs.existsSync(srcFx)) fs.cpSync(srcFx, customPromptFixturesDir(created.id), { recursive: true });
            } else {
              const verifyFile = path.join(promptsDir, pid, 'verify.js');
              const hasScript = fs.existsSync(verifyFile);
              created = store.saveCustomPrompt({
                title: body.title || `${builtinSrc.title} (cópia)`,
                category: builtinSrc.category || 'Personalizado',
                type: builtinSrc.type,
                difficulty: builtinSrc.difficulty || 'média',
                body: builtinSrc.prompt,
                followUps: [],
                checklist: builtinSrc.checklist || [],
                verifierKind: hasScript ? 'script' : 'none',
                verifierConfig: { steps: [] },
                verifierScript: hasScript ? fs.readFileSync(verifyFile, 'utf8') : '',
                requires: builtinSrc.requires || [],
                tags: [],
              });
              const srcFx = path.join(promptsDir, pid, 'fixtures');
              if (fs.existsSync(srcFx)) fs.cpSync(srcFx, customPromptFixturesDir(created.id), { recursive: true });
            }
            broadcast({ type: 'prompts' });
            return send(res, 201, formatCustomPromptItem(created));
          } catch (e) { return send(res, e.status || 500, { error: e.message }); }
        }
        if (action === 'test-verifier' && req.method === 'POST') {
          if (isRemoteReq(req)) return send(res, 403, { error: 'Execução de verificadores de teste só está disponível no PC host.' });
          try {
            const body = await readBody(req);
            const existing = pid === 'draft' ? null : store.getCustomPrompt(pid);
            if (pid !== 'draft' && !existing) return send(res, 404, { error: 'Prompt personalizado não encontrado.' });
            const verifierKind = body.verifierKind ?? existing?.verifierKind ?? 'none';
            const verifierConfig = 'verifierConfig' in body
              ? customPromptsLib.normalizeVerifierConfig(body.verifierConfig)
              : (existing?.verifierConfig || { steps: [] });
            const verifierScript = body.verifierScript ?? existing?.verifierScript ?? '';
            const fixturesDir = pid !== 'draft'
              ? customPromptFixturesDir(pid)
              : (body.fixturesFromId && validId(body.fixturesFromId) ? customPromptFixturesDir(body.fixturesFromId) : null);
            const result = await customPromptsLib.testVerifier({
              verifierKind,
              verifierConfig,
              verifierScript,
              fixturesDir,
              mode: body.mode === 'dir' ? 'dir' : 'empty',
              withFixtures: body.withFixtures !== false,
              targetDir: body.targetDir,
              promptsDir,
              verifyEnvFn: verifyEnv,
              killTreeFn: killTree,
            });
            return send(res, 200, result);
          } catch (e) { return send(res, e.status || 500, { error: e.message }); }
        }
        if (action === 'fixtures') {
          const cp = store.getCustomPrompt(pid);
          if (!cp) return send(res, 404, { error: 'Prompt personalizado não encontrado.' });
          if (req.method === 'GET') {
            return send(res, 200, { fixtures: customPromptsLib.listPromptFixtures(customPromptFixturesDir(pid)) });
          }
          if (isRemoteReq(req)) return send(res, 403, { error: 'Edição de arquivos de entrada só está disponível no PC host.' });
          try {
            const body = await readBody(req);
            if (req.method === 'POST') {
              const buf = body.encoding === 'base64'
                ? Buffer.from(String(body.content || ''), 'base64')
                : Buffer.from(String(body.content ?? ''), 'utf8');
              const fixtures = customPromptsLib.savePromptFixture(customPromptFixturesDir(pid), body.path, buf);
              broadcast({ type: 'prompts' });
              return send(res, 200, { fixtures });
            }
            if (req.method === 'DELETE') {
              const rel = body.path ?? url.searchParams.get('path') ?? '';
              const fixtures = customPromptsLib.deletePromptFixture(customPromptFixturesDir(pid), rel);
              broadcast({ type: 'prompts' });
              return send(res, 200, { fixtures });
            }
            return send(res, 405, { error: 'Use GET, POST ou DELETE' });
          } catch (e) { return send(res, e.status || 500, { error: e.message }); }
        }
      }
      if (p === '/api/cloud/status') return send(res, 200, cloud.status());
      if (p === '/api/cloud/config' && req.method === 'POST') {
        const body = await readBody(req);
        try { await cloud.configure(body); } catch (e) { return send(res, e.status === 409 ? 409 : 400, { error: e.message, accounts: e.accounts }); }
        try { await cloud.setup(); return send(res, 200, cloud.status()); } catch (e) { return send(res, 500, { error: e.message }); }
      }
      if (p === '/api/cloud/reset' && req.method === 'POST') return send(res, 200, cloud.reset());
      if (p === '/api/remote/status' && req.method === 'GET') {
        return send(res, 200, remote ? remote.getStatus() : { enabled: false, devices: [] });
      }
      if (p === '/api/remote/config' && (req.method === 'POST' || req.method === 'PATCH')) {
        const body = await readBody(req);
        try { return send(res, 200, await remote.updateConfig(body)); }
        catch (e) { return send(res, e.status || 400, { error: e.message }); }
      }
      if (p === '/api/remote/pair' && req.method === 'POST') {
        const body = await readBody(req);
        try { return send(res, 200, remote.createPairingOffer({ lanAddress: body.lanAddress })); }
        catch (e) { return send(res, e.status || 400, { error: e.message }); }
      }
      if (p === '/api/remote/pair/cancel' && req.method === 'POST') {
        remote?.cancelPairingOffer();
        return send(res, 200, remote ? remote.getStatus() : { ok: true });
      }
      if (p === '/api/remote/relay/deploy' && req.method === 'POST') {
        const body = await readBody(req);
        try {
          await relayCloud.deployRelay(body);
          const status = await remote.updateConfig({ relayMode: 'cloudflare' });
          return send(res, 200, status);
        } catch (e) {
          return send(res, e.status === 409 ? 409 : 500, { error: e.message, accounts: e.accounts });
        }
      }
      if (p === '/api/remote/relay/reset' && req.method === 'POST') {
        relayCloud.reset();
        const status = await remote.updateConfig({ relayMode: 'none' });
        return send(res, 200, status);
      }
      if (p === '/api/remote/relay/test' && req.method === 'POST') {
        const body = await readBody(req);
        try {
          const base = normalizeRelayHttpUrl(body.url);
          if (!base) return send(res, 400, { error: 'Informe o endereço do servidor relay.' });
          const ctrl = new AbortController();
          const timer = setTimeout(() => ctrl.abort(), 5000);
          let r;
          try { r = await fetch(`${base}/health`, { signal: ctrl.signal }); }
          finally { clearTimeout(timer); }
          const data = await r.json().catch(() => ({}));
          if (!r.ok || data.service !== 'crucible-relay') {
            return send(res, 502, { error: 'O endereço respondeu, mas não é um Crucible Relay compatível.' });
          }
          return send(res, 200, { ok: true, url: base, version: data.version || 1 });
        } catch (e) {
          return send(res, 502, { error: `Não foi possível alcançar o relay: ${e.message}` });
        }
      }
      const rdev = p.match(/^\/api\/remote\/devices\/([^/]+)\/revoke$/);
      if (rdev && req.method === 'POST') {
        remote?.revokeDevice(rdev[1]);
        return send(res, 200, remote ? remote.getStatus() : { ok: true });
      }
      const rn = p.match(/^\/api\/runs\/([^/]+)\/rename$/);
      if (rn && req.method === 'POST') {
        const run = getRun(rn[1]);
        if (!run) return send(res, 404, { error: 'Benchmark não encontrado' });
        const name = String((await readBody(req)).name ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
        if (name) run.name = name; else delete run.name;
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
        if (run.workspacePurged) return send(res, 409, { error: 'Os arquivos de workspace deste benchmark foram limpos.' });
        try {
          const share = await createShare(run, { blind: body.blind !== false, includeLogs: !!body.includeLogs, publish: body.publish === true, voting: body.voting === true, days: Math.max(0, Math.min(365, Number(body.days ?? 7) || 0)) });
          return send(res, 200, share);
        } catch (e) { return send(res, 500, { error: `${body.publish === true ? 'Falha ao publicar' : 'Falha ao gerar o pacote'}: ${e.message}` }); }
      }
      if (p === '/api/shares/open' && req.method === 'POST') {
        const body = await readBody(req);
        const target = path.normalize(path.join(sharesDir, String(body.name || '')));
        if (!target.startsWith(sharesDir + path.sep) || !fs.existsSync(target)) return send(res, 404, { error: 'Pacote não encontrado' });
        if (IS_WIN) execFile('explorer.exe', [`/select,${target}`], () => {}); else execFile('xdg-open', [sharesDir], () => {});
        return send(res, 200, { ok: true });
      }
      if (p === '/api/folders' || p.startsWith('/api/folders/')) {
        try { return await handleFolders(req, res, p); } catch (e) { return send(res, e.status || 500, { error: e.message }); }
      }
      if (p === '/api/tags') {
        if (req.method === 'GET') return send(res, 200, { tags: store.listTags(itemExists) });
        if (req.method !== 'POST') return send(res, 405, { error: 'Use GET ou POST' });
        try {
          const body = await folderBody(req);
          const tag = store.createTag(body.name);
          broadcast({ type: 'tags' });
          return send(res, tag.existing ? 200 : 201, tag);
        } catch (e) { return send(res, e.status || 500, { error: e.message }); }
      }
      let mt;
      if ((mt = p.match(/^\/api\/tags\/([^/]+)$/)) && req.method === 'DELETE') {
        try {
          const r = store.deleteTag(mt[1]);
          broadcast({ type: 'tags' });
          broadcast({ type: 'runs' });
          return send(res, 200, r);
        } catch (e) { return send(res, e.status || 500, { error: e.message }); }
      }
      if (p === '/api/search' && req.method === 'GET') {
        const q = String(url.searchParams.get('q') || '').trim().toLowerCase();
        const tagFilter = String(url.searchParams.get('tag') || '').trim().toLowerCase();
        const statusFilter = String(url.searchParams.get('status') || '').trim().toLowerCase();
        const winnerFilter = String(url.searchParams.get('winner') || '').trim().toLowerCase();
        const onlyErrors = ['1', 'true', 'yes'].includes(String(url.searchParams.get('onlyErrors') || '').toLowerCase());
        const folderId = String(url.searchParams.get('folderId') || '').trim();
        let folderKeys = null;
        if (folderId) {
          const f = store.getFolder(folderId, itemExists);
          if (!f) return send(res, 200, { runs: [], suites: [], total: 0 });
          folderKeys = new Set(f.items.map((it) => `${it.type}:${it.id}`));
        }
        const runTagsMap = store.getTagsMap('run');
        const suiteTagsMap = store.getTagsMap('suite');
        const runsAll = allRuns();
        const suitesAll = allSuites();
        const suiteIds = new Set(suitesAll.map((s) => s.id));
        const matchedRuns = runsAll.map((r) => {
          const meta = summarizeRunMeta(r);
          const tags = runTagsMap.get(r.id) || [];
          return {
            id: r.id, name: r.name, title: r.promptRef?.title, prompt: r.prompt.slice(0, 200), createdAt: r.createdAt,
            suiteId: r.suiteId || null, held: !!r.held, workspacePurged: !!r.workspacePurged,
            tags, statusSummary: meta.statusSummary, hasErrors: meta.hasErrors, winner: meta.winner, models: meta.models,
            instances: r.instances.map((i) => ({ id: i.id, status: i.status })),
          };
        }).filter((r) => {
          if (folderKeys && !folderKeys.has(`run:${r.id}`) && !(r.suiteId && suiteIds.has(r.suiteId) && folderKeys.has(`suite:${r.suiteId}`))) return false;
          if (tagFilter && !r.tags.some((tg) => tg.toLowerCase() === tagFilter)) return false;
          if (statusFilter && r.statusSummary !== statusFilter) return false;
          if (onlyErrors && !r.hasErrors) return false;
          if (winnerFilter) {
            if (!r.winner) return false;
            const wHay = `${r.winner.provider}/${r.winner.model} ${r.winner.modelLabel}`.toLowerCase();
            if (!wHay.includes(winnerFilter) && r.winner.model.toLowerCase() !== winnerFilter) return false;
          }
          if (q) {
            const hay = [
              r.id, r.name || '', r.title || '', r.prompt || '',
              ...r.tags,
              ...r.models.flatMap((mm) => [mm.provider, mm.model, mm.modelLabel]),
            ].join(' ').toLowerCase();
            if (!hay.includes(q)) return false;
          }
          return true;
        });

        const matchedSuites = suitesAll.map((s) => {
          const runs = s.runIds.map(getRun).filter(Boolean);
          const tags = suiteTagsMap.get(s.id) || [];
          const hasErrors = runs.some((r) => summarizeRunMeta(r).hasErrors);
          const running = runs.some((r) => r.instances.some((i) => ACTIVE.has(i.status)));
          const statusSummary = running ? 'running' : s.cancelledAt ? 'cancelled' : hasErrors ? 'error' : 'done';
          return {
            id: s.id, name: s.name, createdAt: s.createdAt, count: runs.length,
            finished: runs.filter((r) => r.finishedAt && !r.instances.some((i) => ACTIVE.has(i.status))).length,
            running, cancelled: !!s.cancelledAt, runIds: s.runIds, tags, hasErrors, statusSummary,
          };
        }).filter((s) => {
          if (folderKeys && !folderKeys.has(`suite:${s.id}`)) return false;
          if (tagFilter && !s.tags.some((tg) => tg.toLowerCase() === tagFilter)) return false;
          if (statusFilter && s.statusSummary !== statusFilter) return false;
          if (onlyErrors && !s.hasErrors) return false;
          if (winnerFilter) return false;
          if (q) {
            const hay = [s.id, s.name || '', ...s.tags].join(' ').toLowerCase();
            if (!hay.includes(q)) return false;
          }
          return true;
        });
        return send(res, 200, { runs: matchedRuns, suites: matchedSuites, total: matchedRuns.length + matchedSuites.length });
      }
      if (p === '/api/presets') {
        if (req.method === 'GET') return send(res, 200, { presets: store.listPresets(), suggestions: suggestedPresets() });
        if (req.method === 'POST') {
          try {
            const preset = store.savePreset(await folderBody(req));
            broadcast({ type: 'presets' });
            return send(res, 201, preset);
          } catch (e) { return send(res, e.status || 500, { error: e.message }); }
        }
        return send(res, 405, { error: 'Use GET ou POST' });
      }
      if (p === '/api/presets/reorder' && req.method === 'POST') {
        try {
          const presets = store.reorderPresets((await folderBody(req)).ids);
          broadcast({ type: 'presets' });
          return send(res, 200, { presets });
        } catch (e) { return send(res, e.status || 500, { error: e.message }); }
      }
      let mp;
      if ((mp = p.match(/^\/api\/presets\/([^/]+)(?:\/(update|quick-run|reorder))?$/))) {
        const [, pid, action] = mp;
        if (!action && req.method === 'GET') {
          const preset = store.getPreset(pid);
          return preset ? send(res, 200, preset) : send(res, 404, { error: 'Bancada não encontrada.' });
        }
        if (!action && req.method === 'DELETE') {
          if (!store.deletePreset(pid)) return send(res, 404, { error: 'Bancada não encontrada.' });
          broadcast({ type: 'presets' });
          return send(res, 200, { ok: true });
        }
        if (req.method !== 'POST') return send(res, 405, { error: 'Use POST' });
        if (action === 'update') {
          try {
            const preset = store.savePreset(await folderBody(req), pid);
            broadcast({ type: 'presets' });
            return send(res, 200, preset);
          } catch (e) { return send(res, e.status || 500, { error: e.message }); }
        }
        if (action === 'reorder') {
          try {
            const presets = store.reorderPresets((await folderBody(req)).ids);
            broadcast({ type: 'presets' });
            return send(res, 200, { presets });
          } catch (e) { return send(res, e.status || 500, { error: e.message }); }
        }
        if (action === 'quick-run') {
          const preset = store.getPreset(pid);
          if (!preset) return send(res, 404, { error: 'Bancada não encontrada.' });
          try {
            const body = await folderBody(req);
            const rules = body.rules || preset.rules || fs.readFileSync(path.join(resourcesDir, 'rules.default.md'), 'utf8');
            const settings = { ...(preset.settings || {}), ...(body.settings || {}), ...(body.overrides?.settings || {}) };
            const instances = Array.isArray(body.overrides?.instances) && body.overrides.instances.length ? body.overrides.instances : preset.instances;
            const tags = [...new Set([...(preset.tags || []), ...(Array.isArray(body.tags) ? body.tags : [])])];
            if (Array.isArray(body.promptIds) && body.promptIds.length) {
              const suite = await createSuite({ promptIds: body.promptIds, instances, settings, rules, followUps: body.followUps, name: body.name, tags, isRemote: isRemoteReq(req) });
              store.recordPresetUsage(preset.id);
              broadcast({ type: 'presets' });
              broadcast({ type: 'runs' });
              if (tags.length) broadcast({ type: 'tags' });
              return send(res, 201, { kind: 'suite', suite });
            }
            let promptText = String(body.prompt || '');
            let promptId = body.promptId || undefined;
            let followUps = body.followUps;
            if (promptId && !promptText.trim()) {
              const lib = loadPrompts().find((x) => x.id === promptId);
              if (!lib) return send(res, 404, { error: 'Prompt da biblioteca não encontrado.' });
              promptText = lib.prompt;
              if (followUps === undefined && Array.isArray(lib.followUps) && lib.followUps.length) followUps = lib.followUps;
            }
            if (!promptText.trim()) return send(res, 400, { error: 'Informe um prompt ou promptId para disparar a bancada.' });
            const run = await createRun({ prompt: promptText, promptId, rules, instances, settings, followUps, tags, isRemote: isRemoteReq(req) });
            if (body.name) {
              const cleanName = String(body.name).replace(/\s+/g, ' ').trim().slice(0, 80);
              if (cleanName) { run.name = cleanName; saveRun(run); }
            }
            store.recordPresetUsage(preset.id);
            broadcast({ type: 'presets' });
            broadcast({ type: 'runs', runId: run.id });
            if (tags.length) broadcast({ type: 'tags' });
            return send(res, 201, { kind: 'run', run });
          } catch (e) { return send(res, e.status || 500, { error: e.message }); }
        }
      }
      if (p === '/api/history') return send(res, 200, historyRows());
      if (p === '/api/estimate' && req.method === 'POST') return send(res, 200, estimateRun(allRuns(), latestQuota.claude, await readBody(req)));
      if (p === '/api/runs' && req.method === 'GET') {
        const runTagsMap = store.getTagsMap('run');
        return send(res, 200, allRuns().map((r) => {
          const meta = summarizeRunMeta(r);
          return {
            id: r.id, name: r.name, title: r.promptRef?.title, prompt: r.prompt.slice(0, 200), createdAt: r.createdAt, suiteId: r.suiteId || null, held: !!r.held,
            workspacePurged: !!r.workspacePurged,
            ...(r.settings?.gitRepo ? { gitRepo: { repoName: r.settings.gitRepo.repoName, branch: r.settings.gitRepo.branch, shortSha: r.settings.gitRepo.shortSha } } : {}),
            tags: runTagsMap.get(r.id) || [], statusSummary: meta.statusSummary, hasErrors: meta.hasErrors, winner: meta.winner, models: meta.models,
            instances: r.instances.map((i) => ({ id: i.id, status: i.status })),
          };
        }));
      }
      if (p === '/api/runs' && req.method === 'POST') {
        const body = await readBody(req);
        if (!body.prompt?.trim()) return send(res, 400, { error: 'Prompt vazio' });
        if (!Array.isArray(body.instances) || !body.instances.length) return send(res, 400, { error: 'Adicione ao menos uma instância' });
        try {
          const run = await createRun({
            prompt: body.prompt, settings: body.settings, instances: body.instances, promptId: body.promptId, followUps: body.followUps,
            tags: body.tags, isRemote: isRemoteReq(req),
            rules: body.rules || fs.readFileSync(path.join(resourcesDir, 'rules.default.md'), 'utf8'),
          });
          if (run.tags?.length) broadcast({ type: 'tags' });
          return send(res, 200, run);
        } catch (e) { return send(res, e.status || 500, { error: e.message }); }
      }
      if (p === '/api/suites' && req.method === 'GET') {
        const suiteTagsMap = store.getTagsMap('suite');
        return send(res, 200, allSuites().map((s) => {
          const runs = s.runIds.map(getRun).filter(Boolean);
          const hasErrors = runs.some((r) => summarizeRunMeta(r).hasErrors);
          return { id: s.id, name: s.name, createdAt: s.createdAt, count: runs.length, finished: runs.filter((r) => r.finishedAt && !r.instances.some((i) => ACTIVE.has(i.status))).length,
            running: runs.some((r) => r.instances.some((i) => i.status === 'running')), cancelled: !!s.cancelledAt, runIds: s.runIds,
            tags: suiteTagsMap.get(s.id) || [], hasErrors };
        }));
      }
      if (p === '/api/suites' && req.method === 'POST') {
        const body = await readBody(req);
        if (!Array.isArray(body.instances) || !body.instances.length) return send(res, 400, { error: 'Adicione ao menos uma instância' });
        try {
          const suite = await createSuite({ promptIds: body.promptIds, instances: body.instances, settings: body.settings, followUps: body.followUps, name: body.name,
            tags: body.tags, isRemote: isRemoteReq(req),
            rules: body.rules || fs.readFileSync(path.join(resourcesDir, 'rules.default.md'), 'utf8') });
          if (suite.tags?.length) broadcast({ type: 'tags' });
          return send(res, 200, suite);
        } catch (e) { return send(res, e.status || 500, { error: e.message }); }
      }
      const sendReportResponse = (res, data, url, filenameBase) => {
        const format = String(url.searchParams.get('format') || 'md').toLowerCase();
        const theme = url.searchParams.get('theme') === 'light' ? 'light' : 'dark';
        const aspect = ['landscape', 'portrait', 'compact'].includes(url.searchParams.get('aspect')) ? url.searchParams.get('aspect') : 'landscape';
        const showPrompt = url.searchParams.get('prompt') !== '0';
        const safeName = String(filenameBase || 'crucible-relatorio').replace(/[^a-z0-9._-]/gi, '_');
        if (format === 'json') return send(res, 200, data);
        if (format === 'svg') {
          const svg = reportCardLib.renderReportCardSvg(data, { theme, aspect, showPrompt });
          res.writeHead(200, { 'Content-Type': 'image/svg+xml; charset=utf-8', 'Cache-Control': 'no-store' });
          return res.end(svg);
        }
        if (format === 'html') {
          const html = reportLib.renderPrintHtml(data, { theme: url.searchParams.get('theme') || 'light' });
          res.writeHead(200, {
            'Content-Type': 'text/html; charset=utf-8',
            'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:;",
            'Cache-Control': 'no-store',
          });
          return res.end(html);
        }
        const md = data.kind === 'suite' ? reportLib.renderSuiteMarkdown(data) : reportLib.renderRunMarkdown(data);
        res.writeHead(200, {
          'Content-Type': 'text/markdown; charset=utf-8',
          'Content-Disposition': `inline; filename="${safeName}.md"`,
          'Cache-Control': 'no-store',
        });
        return res.end(md);
      };
      let m;
      if ((m = p.match(/^\/api\/suites\/([^/]+)\/report$/)) && req.method === 'GET') {
        const suite = readSuite(m[1]);
        if (!suite) return send(res, 404, { error: 'Suíte não encontrada' });
        const blind = ['1', 'true', 'yes'].includes(String(url.searchParams.get('blind') || '').toLowerCase());
        const data = reportLib.buildSuiteReportData(suiteDetail(suite), { blind });
        return sendReportResponse(res, data, url, `crucible-suite-${suite.id}`);
      }
      if ((m = p.match(/^\/api\/runs\/([^/]+)\/report$/)) && req.method === 'GET') {
        const run = getRun(m[1]);
        if (!run) return send(res, 404, { error: 'Benchmark não encontrado' });
        const blind = ['1', 'true', 'yes'].includes(String(url.searchParams.get('blind') || '').toLowerCase());
        const rc = statsLib.analyzeRunConsistency(run);
        const data = reportLib.buildRunReportData(run, {
          blind,
          arena: buildRunArenaState(run),
          consistency: rc.hasRepeats ? rc : null,
        });
        return sendReportResponse(res, data, url, `crucible-${run.id}`);
      }
      if ((m = p.match(/^\/api\/runs\/([^/]+)\/diff$/)) && req.method === 'GET') {
        const run = getRun(m[1]);
        if (!run) return send(res, 404, { error: 'Benchmark não encontrado' });
        if (run.workspacePurged) return send(res, 409, { error: 'Os arquivos de workspace deste benchmark foram limpos.' });
        const a = String(url.searchParams.get('a') || '');
        const b = String(url.searchParams.get('b') || '');
        const file = String(url.searchParams.get('file') || '');
        const onlyChanged = ['1', 'true', 'yes'].includes(String(url.searchParams.get('onlyChanged') || '').toLowerCase());
        const instA = validId(a) ? run.instances.find((i) => i.id === a) : null;
        const instB = validId(b) ? run.instances.find((i) => i.id === b) : null;
        if (!instA || !instB) return send(res, 400, { error: 'Instâncias para comparação inválidas.' });
        if (a === b) return send(res, 400, { error: 'Escolha duas instâncias diferentes para comparar.' });
        try {
          const result = diffLib.diffRunInstances(instDir(run.id, a), instDir(run.id, b), {
            file: file || undefined,
            fixturesSet: new Set(run.promptRef?.fixtures || []),
            onlyChanged,
          });
          return send(res, 200, { a, b, ...result });
        } catch (e) {
          return send(res, e.status || 500, { error: e.message });
        }
      }
      if ((m = p.match(/^\/api\/suites\/([^/]+)(?:\/(cancel|resume|rename|tags))?$/))) {
        const suite = readSuite(m[1]);
        if (!suite) return send(res, 404, { error: 'Suíte não encontrada' });
        const action = m[2];
        if (!action && req.method === 'GET') return send(res, 200, suiteDetail(suite));
        if (!action && req.method === 'DELETE') {
          if (suite.runIds.some((rid) => getRun(rid)?.instances.some((i) => ACTIVE.has(i.status)))) return send(res, 409, { error: 'A suíte ainda está rodando. Cancele antes de excluir.' });
          for (const rid of suite.runIds) { const r = getRun(rid); if (r) { delete r.suiteId; delete r.held; saveRun(r); } }
          store.deleteSuite(suite.id);
          broadcast({ type: 'folders' });
          broadcast({ type: 'tags' });
          broadcast({ type: 'runs' });
          return send(res, 200, { ok: true });
        }
        if (req.method !== 'POST') return send(res, 405, { error: 'Use POST' });
        if (action === 'cancel') { cancelSuite(suite); return send(res, 200, { ok: true }); }
        if (action === 'resume') {
          const body = await readBody(req).catch(() => ({}));
          await resumeSuite(suite, { ignoreBudget: body?.ignoreBudget === true });
          return send(res, 200, { ok: true });
        }
        if (action === 'rename') {
          const name = String((await readBody(req)).name ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
          if (name) { suite.name = name; saveSuite(suite); }
          return send(res, 200, { name: suite.name });
        }
        if (action === 'tags') {
          try {
            const body = await folderBody(req);
            const tags = store.setItemTags('suite', suite.id, body.tags);
            broadcast({ type: 'tags' });
            broadcast({ type: 'runs' });
            return send(res, 200, { tags });
          } catch (e) { return send(res, e.status || 500, { error: e.message }); }
        }
      }
      if ((m = p.match(/^\/api\/runs\/([^/]+)\/tags$/)) && req.method === 'POST') {
        const run = getRun(m[1]);
        if (!run) return send(res, 404, { error: 'Benchmark não encontrado' });
        try {
          const body = await folderBody(req);
          const tags = store.setItemTags('run', run.id, body.tags);
          run.tags = tags;
          broadcast({ type: 'tags' });
          broadcast({ type: 'runs', runId: run.id });
          return send(res, 200, { tags });
        } catch (e) { return send(res, e.status || 500, { error: e.message }); }
      }
      if ((m = p.match(/^\/api\/runs\/([^/]+)\/shares\/([a-f0-9]{8})\/votes$/))) {
        const run = getRun(m[1]);
        const share = run?.shares?.find((s) => s.id === m[2] && s.url);
        if (!share) return send(res, 404, { error: 'Link não encontrado.' });
        try { return send(res, 200, await cloud.getVotes(share.id, new URL(share.url).origin)); } catch (e) { return send(res, 502, { error: e.message }); }
      }
      if ((m = p.match(/^\/api\/runs\/([^/]+)\/resume$/)) && req.method === 'POST') {
        const run = getRun(m[1]);
        if (!run) return send(res, 404, { error: 'Benchmark não encontrado' });
        const body = await readBody(req).catch(() => ({}));
        const ignoreBudget = body?.ignoreBudget === true;
        if (ignoreBudget) {
          run.settings = { ...(run.settings || {}), ignoreBudget: true };
          delete run.settings.holdReason;
          delete run.settings.holdMessage;
          run.held = false;
        } else if (run.held && run.settings?.holdReason === 'budget_exceeded') {
          run.held = false;
          delete run.settings.holdReason;
          delete run.settings.holdMessage;
        }
        const todo = run.instances.filter((i) => i.status === 'interrupted' || (ignoreBudget && i.status === 'budget'));
        const queuedCount = run.instances.filter((i) => i.status === 'queued').length;
        if (!todo.length && !queuedCount) return send(res, 400, { error: 'Nenhuma instância interrompida neste benchmark.' });
        for (const inst of todo) await resetInstance(run, inst);
        delete run.finishedAt;
        saveRun(run);
        broadcast({ type: 'runs', runId: run.id });
        broadcast({ type: 'run', runId: run.id, held: run.held, settings: run.settings });
        pump(run);
        return send(res, 200, { ok: true, count: todo.length + queuedCount });
      }
      if ((m = p.match(/^\/api\/runs\/([^/]+)\/purge-workspace$/)) && req.method === 'POST') {
        const run = getRun(m[1]);
        if (!run) return send(res, 404, { error: 'Benchmark não encontrado' });
        if (run.instances.some((i) => ACTIVE.has(i.status) || verifying.has(`${run.id}/${i.id}`))) {
          return send(res, 409, { error: 'Espere o benchmark e as verificações terminarem antes de limpar os arquivos.' });
        }
        const fallbackRoot = run.settings?.gitRepo?.repoRoot || null;
        for (const i of run.instances) {
          const wtRoot = i.git?.repoRoot || fallbackRoot;
          if (wtRoot) await gitWorktreeLib.removeWorktree(wtRoot, instDir(run.id, i.id));
        }
        fs.rmSync(runBaseDir(run.id), { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
        if (logsRoot) fs.rmSync(runLogsDir(run.id), { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
        fs.rmSync(path.join(verifyDir, run.id), { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
        run.workspacePurged = true;
        run.workspaceBytes = 0;
        store.markWorkspacePurged(run.id);
        broadcast({ type: 'runs', runId: run.id });
        return send(res, 200, { ok: true, id: run.id, workspacePurged: true });
      }
      if ((m = p.match(/^\/api\/runs\/([^/]+)$/))) {
        const run = getRun(m[1]);
        if (!run) return send(res, 404, { error: 'not found' });
        if (req.method === 'DELETE') {
          run.held = true;
          run.instances.forEach((i) => killInstance(run, i, 'cancelled'));
          for (const i of run.instances) { const v = verifying.get(`${run.id}/${i.id}`); if (v) killTree(v); }
          const wtPairs = run.instances
            .map((i) => ({ repoRoot: i.git?.repoRoot || run.settings?.gitRepo?.repoRoot || null, dir: instDir(run.id, i.id) }))
            .filter((x) => x.repoRoot);
          runCache.delete(run.id);
          store.deleteRun(run.id);
          broadcast({ type: 'folders' });
          broadcast({ type: 'tags' });
          if (wtPairs.length) {
            for (const wt of wtPairs) await gitWorktreeLib.removeWorktree(wt.repoRoot, wt.dir);
            try { fs.rmSync(runBaseDir(m[1]), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {}
            if (logsRoot) { try { fs.rmSync(runLogsDir(m[1]), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {} }
            try { fs.rmSync(path.join(verifyDir, m[1]), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {}
          } else {
            setTimeout(() => {
              fs.rm(runBaseDir(m[1]), { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }, () => {});
              if (logsRoot) fs.rm(runLogsDir(m[1]), { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }, () => {});
              fs.rm(path.join(verifyDir, m[1]), { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }, () => {});
            }, 800);
          }
          return send(res, 200, { ok: true });
        }
        if (!run.workspacePurged) {
          const stale = run.instances.filter((i) => !ACTIVE.has(i.status) && !verifying.has(`${run.id}/${i.id}`) && i.outputs === undefined);
          if (stale.length) { for (const i of stale) Object.assign(i, outputsPatch(run, i)); saveRun(run); }
        }
        const meta = summarizeRunMeta(run);
        const rc = statsLib.analyzeRunConsistency(run);
        const runAlerts = store.listAlerts({ runId: run.id });
        const regressions = runAlerts.filter((a) => a.kind === 'regression');
        const remoteReq = isRemoteReq(req);
        const safeSettings = remoteReq && run.settings?.gitRepo
          ? {
            ...run.settings,
            gitRepo: {
              ...(run.settings.gitRepo.repoId ? { repoId: run.settings.gitRepo.repoId } : {}),
              repoName: run.settings.gitRepo.repoName,
              branch: run.settings.gitRepo.branch,
              ref: run.settings.gitRepo.ref,
              baseSha: run.settings.gitRepo.baseSha,
              shortSha: run.settings.gitRepo.shortSha,
              usedDirtySnapshot: !!run.settings.gitRepo.usedDirtySnapshot,
              rulesStrategy: run.settings.gitRepo.rulesStrategy,
              ...(run.settings.gitRepo.verifyCmd ? { verifyCmd: run.settings.gitRepo.verifyCmd } : {}),
            },
          }
          : run.settings;
        const safeInstances = remoteReq
          ? run.instances.map((inst) => {
            let out = inst;
            if (inst.mcpConfig?.servers) {
              const servers = Object.fromEntries(Object.entries(inst.mcpConfig.servers).map(([sk, sv]) => [
                sk,
                sv?.env ? { ...sv, env: Object.fromEntries(Object.keys(sv.env).map((ek) => [ek, '•••'])) } : sv,
              ]));
              out = { ...out, mcpConfig: { ...inst.mcpConfig, servers } };
            }
            if (inst.git?.repoRoot) {
              const { repoRoot: _omitted, ...restGit } = inst.git;
              out = { ...out, git: restGit };
            }
            return out;
          })
          : run.instances;
        return send(res, 200, {
          ...run,
          settings: safeSettings,
          instances: safeInstances,
          tags: store.getItemTags('run', run.id),
          statusSummary: meta.statusSummary,
          hasErrors: meta.hasErrors,
          winner: meta.winner,
          ...(rc.hasRepeats ? { consistency: rc } : {}),
          alerts: runAlerts,
          regressions,
        });
      }
      if ((m = p.match(/^\/api\/runs\/([^/]+)\/([^/]+)\/(log|files|timeline|cancel|open|rerun|retry|rate|verify)$/))) {
        const [, runId, instId, action] = m;
        const run = validId(instId) ? getRun(runId) : null;
        const inst = run?.instances.find((i) => i.id === instId);
        if (!inst) return send(res, 404, { error: 'not found' });
        if (['cancel', 'open', 'rate', 'rerun', 'retry', 'verify'].includes(action) && req.method !== 'POST') return send(res, 405, { error: 'Use POST' });
        const dir = instDir(runId, instId);
        if (action === 'log') {
          const f = instLogFile(runId, instId, 'log');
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
          if ('score' in patch) runRegressionsForRun(run);
          return send(res, 200, { ok: true });
        }
        if (action === 'verify') {
          if (procs.has(`${runId}/${instId}`)) return send(res, 409, { error: 'Espere a instância terminar para verificar.' });
          if (run.workspacePurged) return send(res, 409, { error: 'Os arquivos de workspace deste benchmark foram limpos.' });
          if (!run.promptRef?.verify && !run.settings?.gitRepo?.verifyCmd) return send(res, 400, { error: 'Este benchmark não tem verificação automática.' });
          if (verifying.has(`${runId}/${instId}`)) return send(res, 409, { error: 'A verificação já está rodando.' });
          runVerify(run, inst);
          return send(res, 200, { ok: true });
        }
        if (ACTIVE.has(inst.status) || procs.has(`${runId}/${instId}`)) return send(res, 409, { error: 'Ainda está rodando' });
        if (verifying.has(`${runId}/${instId}`)) return send(res, 409, { error: 'Espere a verificação terminar.' });
        if (action === 'retry') {
          try {
            const added = await addRepetition(run, inst);
            saveRun(run);
            broadcast({ type: 'runs', runId: run.id });
            pump(run);
            return send(res, 200, { ok: true, id: added.id });
          } catch (e) { return send(res, e.status || 500, { error: e.message }); }
        }
        if (action === 'rerun') {
          await resetInstance(run, inst);
          saveRun(run);
          broadcast({ type: 'instance', runId: run.id, instance: inst });
          pump(run);
          return send(res, 200, { ok: true });
        }
      }
      if (p === '/api/settings/guardrails') {
        if (req.method === 'GET') return send(res, 200, store.getGuardrailsConfig());
        if (req.method === 'POST') {
          if (isRemoteReq(req)) return send(res, 403, { error: 'Configurações de alertas só podem ser alteradas no PC host.' });
          const cfg = store.setGuardrailsConfig(await readBody(req));
          broadcast({ type: 'guardrails', config: cfg });
          return send(res, 200, cfg);
        }
      }
      if (p === '/api/alerts' && req.method === 'GET') {
        const runId = url.searchParams.get('runId') || null;
        const unackedOnly = ['1', 'true', 'yes'].includes(String(url.searchParams.get('unacked') || '').toLowerCase());
        const limit = Number(url.searchParams.get('limit')) || 100;
        return send(res, 200, { alerts: store.listAlerts({ runId, unackedOnly, limit }) });
      }
      if ((m = p.match(/^\/api\/alerts\/([^/]+)\/ack$/)) && req.method === 'POST') {
        const alert = store.ackAlert(m[1]);
        if (!alert) return send(res, 404, { error: 'Alerta não encontrado.' });
        broadcast({ type: 'guardrail_alert', alert });
        return send(res, 200, { ok: true, alert });
      }
      if ((m = p.match(/^\/api\/runs\/([^/]+)\/regressions$/)) && req.method === 'GET') {
        const run = getRun(m[1]);
        if (!run) return send(res, 404, { error: 'Benchmark não encontrado' });
        const regressions = store.listAlerts({ runId: run.id }).filter((a) => a.kind === 'regression');
        return send(res, 200, { runId: run.id, regressions });
      }
      if (p === '/api/baselines') {
        if (req.method === 'GET') {
          const promptKey = url.searchParams.get('promptKey') || null;
          return send(res, 200, { baselines: store.listBaselines({ promptKey }) });
        }
        if (req.method === 'POST') {
          const body = await readBody(req);
          const run = validId(body?.runId) ? getRun(body.runId) : null;
          const inst = run && validId(body?.instanceId) ? run.instances.find((i) => i.id === body.instanceId) : null;
          if (!inst) return send(res, 404, { error: 'Instância não encontrada.' });
          const baseline = store.upsertBaseline({
            promptKey: guardrailsLib.promptKeyOf(run),
            configKey: guardrailsLib.configKeyOf(inst),
            runId: run.id,
            instanceId: inst.id,
            metrics: guardrailsLib.instanceMetrics(inst),
          });
          for (const a of store.listAlerts({ runId: run.id, unackedOnly: true })) {
            if (a.kind === 'regression' && a.instanceId === inst.id) store.ackAlert(a.id);
          }
          broadcast({ type: 'baselines', baseline });
          return send(res, 200, { baseline });
        }
      }
      if ((m = p.match(/^\/api\/baselines\/([^/]+)$/)) && req.method === 'DELETE') {
        if (!store.deleteBaseline(m[1])) return send(res, 404, { error: 'Baseline não encontrada.' });
        broadcast({ type: 'baselines' });
        return send(res, 200, { ok: true });
      }
      if ((m = p.match(/^\/api\/runs\/([^/]+)\/arena$/)) && req.method === 'GET') {
        const run = getRun(m[1]);
        if (!run) return send(res, 404, { error: 'Benchmark não encontrado' });
        return send(res, 200, buildRunArenaState(run));
      }
      if ((m = p.match(/^\/api\/runs\/([^/]+)\/arena\/vote$/)) && req.method === 'POST') {
        const run = getRun(m[1]);
        if (!run) return send(res, 404, { error: 'Benchmark não encontrado' });
        const body = await readBody(req);
        if (!body?.instA || !body?.instB || body.instA === body.instB) return send(res, 400, { error: 'Selecione duas instâncias distintas para comparar.' });
        const hasA = run.instances.some((i) => i.id === body.instA);
        const hasB = run.instances.some((i) => i.id === body.instB);
        if (!hasA || !hasB) return send(res, 404, { error: 'Instância não encontrada neste benchmark.' });
        try {
          const vote = store.savePairwiseVote({
            runId: run.id,
            instA: body.instA,
            instB: body.instB,
            winner: body.winner,
            blind: body.blind !== false,
            notes: body.notes || '',
            source: isRemoteReq(req) ? 'remote' : 'local',
          });
          broadcast({ type: 'arena', runId: run.id });
          return send(res, 200, { vote, ...buildRunArenaState(run) });
        } catch (e) {
          return send(res, e.status || 400, { error: e.message });
        }
      }
      if ((m = p.match(/^\/api\/runs\/([^/]+)\/arena\/votes\/([^/]+)$/)) && req.method === 'DELETE') {
        const run = getRun(m[1]);
        if (!run) return send(res, 404, { error: 'Benchmark não encontrado' });
        if (!store.deletePairwiseVote(run.id, m[2])) return send(res, 404, { error: 'Voto não encontrado.' });
        broadcast({ type: 'arena', runId: run.id });
        return send(res, 200, { ok: true, ...buildRunArenaState(run) });
      }
      if (p === '/api/arena/leaderboard' && req.method === 'GET') {
        const filters = {
          provider: url.searchParams.get('provider') || null,
          prompt: url.searchParams.get('prompt') || null,
          category: url.searchParams.get('category') || null,
          period: url.searchParams.get('period') || null,
          tag: url.searchParams.get('tag') || null,
        };
        const items = store.listAllPairwiseVotes(filters);
        const compMap = new Map();
        const matches = [];
        for (const it of items) {
          if (!compMap.has(it.aKey)) compMap.set(it.aKey, { id: it.aKey, ...it.aInst });
          if (!compMap.has(it.bKey)) compMap.set(it.bKey, { id: it.bKey, ...it.bInst });
          matches.push({ a: it.aKey, b: it.bKey, outcome: it.vote.winner });
        }
        const { leaderboard, headToHead } = arenaLib.fitBradleyTerry([...compMap.values()], matches);
        return send(res, 200, { leaderboard, headToHead, totalVotes: matches.length });
      }
      if (p === '/api/git/inspect' && req.method === 'POST') {
        if (isRemoteReq(req)) return send(res, 403, { error: 'Inspeção de diretórios Git só pode ser feita no PC host.' });
        const body = await readBody(req);
        if (!body?.path) return send(res, 400, { error: 'Informe o caminho do repositório.' });
        try {
          return send(res, 200, await gitWorktreeLib.inspectRepo(body.path));
        } catch (e) {
          return send(res, e.status || 400, { error: e.message });
        }
      }
      if (p === '/api/git/repos') {
        if (req.method === 'GET') {
          const remoteReq = isRemoteReq(req);
          const repos = store.listAuthorizedGitRepos();
          const enriched = await Promise.all(repos.map(async (r) => {
            let live = { exists: false };
            try {
              const info = await gitWorktreeLib.inspectRepo(r.path);
              live = {
                exists: true,
                branch: info.branch,
                shortSha: info.shortSha,
                dirty: info.dirty,
                dirtyCount: info.dirtyCount,
                hasRuleFiles: info.hasRuleFiles,
              };
            } catch {}
            return {
              id: r.id,
              name: r.name,
              ...(remoteReq ? {} : { path: r.path }),
              branch: live.branch || r.defaultBranch || '',
              shortSha: live.shortSha || (r.lastHeadSha ? r.lastHeadSha.slice(0, 7) : ''),
              dirty: !!live.dirty,
              dirtyCount: live.dirtyCount || 0,
              exists: live.exists,
              hasRuleFiles: live.hasRuleFiles || null,
            };
          }));
          return send(res, 200, { repos: enriched });
        }
        if (req.method === 'POST') {
          if (isRemoteReq(req)) return send(res, 403, { error: 'Repositórios Git autorizados só podem ser configurados no PC host.' });
          const body = await readBody(req);
          if (!body?.path) return send(res, 400, { error: 'Informe o caminho do repositório.' });
          try {
            const info = await gitWorktreeLib.inspectRepo(body.path);
            const entry = store.saveAuthorizedGitRepo({
              id: body.id,
              name: body.name,
              path: info.root,
              defaultBranch: info.branch,
              lastHeadSha: info.headSha,
            });
            broadcast({ type: 'git_repos' });
            return send(res, 201, {
              ...entry,
              branch: info.branch,
              shortSha: info.shortSha,
              dirty: info.dirty,
              dirtyCount: info.dirtyCount,
              exists: true,
              hasRuleFiles: info.hasRuleFiles,
            });
          } catch (e) {
            return send(res, e.status || 400, { error: e.message });
          }
        }
      }
      if ((m = p.match(/^\/api\/git\/repos\/([^/]+)$/)) && req.method === 'DELETE') {
        if (isRemoteReq(req)) return send(res, 403, { error: 'Repositórios Git autorizados só podem ser removidos no PC host.' });
        if (!store.deleteAuthorizedGitRepo(m[1])) return send(res, 404, { error: 'Repositório não encontrado.' });
        broadcast({ type: 'git_repos' });
        return send(res, 200, { ok: true });
      }
      if (p === '/api/git/prune' && req.method === 'POST') {
        if (isRemoteReq(req)) return send(res, 403, { error: 'Limpeza de worktrees só pode ser feita no PC host.' });
        const roots = new Set(store.listAuthorizedGitRepos().map((r) => r.path));
        const activeDirs = [];
        for (const r of allRuns()) {
          if (r.settings?.gitRepo?.repoRoot) roots.add(r.settings.gitRepo.repoRoot);
          for (const i of r.instances || []) {
            if (i.git?.repoRoot) roots.add(i.git.repoRoot);
            if (!r.workspacePurged && i.git?.isWorktree) activeDirs.push(instDir(r.id, i.id));
          }
        }
        let pruned = 0;
        let checked = 0;
        for (const root of roots) {
          checked++;
          const resPrune = await gitWorktreeLib.pruneOrphanWorktrees(root, { activeDirs });
          pruned += resPrune.pruned || 0;
        }
        return send(res, 200, { ok: true, pruned, checked });
      }
      if ((m = p.match(/^\/api\/runs\/([^/]+)\/([^/]+)\/git-diff$/)) && req.method === 'GET') {
        const [, runId, instId] = m;
        const run = validId(instId) ? getRun(runId) : null;
        const inst = run?.instances.find((i) => i.id === instId);
        if (!inst) return send(res, 404, { error: 'Instância não encontrada.' });
        if (!run.settings?.gitRepo && !inst.git?.isWorktree) return send(res, 400, { error: 'Este benchmark não usa repositório Git.' });
        const patchFile = instLogFile(run.id, inst.id, 'patch');
        let patch = fs.existsSync(patchFile) ? fs.readFileSync(patchFile, 'utf8') : '';
        let summary = inst.gitResult || null;
        if (!summary && !run.workspacePurged && !ACTIVE.has(inst.status) && inst.git?.baseSha && fs.existsSync(instDir(run.id, inst.id))) {
          try {
            summary = await gitWorktreeLib.captureWorktreeDiff(instDir(run.id, inst.id), inst.git.baseSha, patchFile, {
              ignoreFiles: inst.git.ignoredRuleFiles || [],
            });
            patch = fs.existsSync(patchFile) ? fs.readFileSync(patchFile, 'utf8') : '';
            updateInst(run, inst, { gitResult: summary });
          } catch {}
        }
        const baseSha = inst.git?.baseSha || run.settings?.gitRepo?.baseSha || null;
        return send(res, 200, {
          summary,
          patch,
          files: summary?.changedFiles || [],
          baseSha,
          shortSha: baseSha ? baseSha.slice(0, 7) : '',
          repoName: run.settings?.gitRepo?.repoName || '',
          branch: run.settings?.gitRepo?.branch || '',
          appliedBranch: inst.gitAppliedBranch || null,
        });
      }
      if ((m = p.match(/^\/api\/runs\/([^/]+)\/([^/]+)\/git-apply$/)) && req.method === 'POST') {
        if (isRemoteReq(req)) return send(res, 403, { error: 'Aplicar alterações em branch só pode ser feito no PC host.' });
        const [, runId, instId] = m;
        const run = validId(instId) ? getRun(runId) : null;
        const inst = run?.instances.find((i) => i.id === instId);
        if (!inst) return send(res, 404, { error: 'Instância não encontrada.' });
        if (ACTIVE.has(inst.status) || verifying.has(`${runId}/${instId}`)) {
          return send(res, 409, { error: 'Espere a execução e a verificação terminarem antes de criar a branch.' });
        }
        if (run.workspacePurged) return send(res, 409, { error: 'Os arquivos de workspace deste benchmark foram limpos.' });
        const repoRoot = inst.git?.repoRoot || run.settings?.gitRepo?.repoRoot;
        const baseSha = inst.git?.baseSha || run.settings?.gitRepo?.baseSha;
        if (!repoRoot || !baseSha) return send(res, 400, { error: 'Esta instância não está associada a um worktree Git.' });
        const body = await readBody(req);
        const branchName = String(body?.branchName || `crucible/${slug(inst.id, 40)}`).trim();
        try {
          const applied = await gitWorktreeLib.applyWorktreeAsBranch(
            repoRoot,
            instDir(run.id, inst.id),
            baseSha,
            branchName,
            {
              ignoreFiles: inst.git?.ignoredRuleFiles || [],
              commitMessage: `Crucible: aplicar ${inst.modelLabel || inst.id} (${run.id})`,
            }
          );
          updateInst(run, inst, { gitAppliedBranch: applied.branch });
          return send(res, 200, { ok: true, ...applied });
        } catch (e) {
          return send(res, e.status || 400, { error: e.message });
        }
      }
      if (p === '/api/schedules') {
        if (req.method === 'GET') return send(res, 200, { jobs: store.listScheduledJobs() });
        if (req.method === 'POST') {
          const body = await readBody(req);
          const remoteReq = isRemoteReq(req);
          const payload = body?.payload && typeof body.payload === 'object' ? { ...body.payload } : {};
          const kind = body?.kind === 'suite' || (Array.isArray(payload.promptIds) && payload.promptIds.length > 0) ? 'suite' : 'run';
          if (!Array.isArray(payload.instances) || !payload.instances.length) {
            return send(res, 400, { error: 'Adicione ao menos uma instância para agendar.' });
          }
          if (remoteReq && payload.settings?.gitRepo?.repoPath && !payload.settings?.gitRepo?.repoId) {
            return send(res, 403, { error: 'Por segurança, o controle remoto só pode usar repositórios Git autorizados no PC host.' });
          }
          if (kind === 'suite') {
            if (!Array.isArray(payload.promptIds) || !payload.promptIds.length) {
              return send(res, 400, { error: 'Escolha ao menos um prompt para agendar a suíte.' });
            }
          } else {
            if (payload.promptId && !String(payload.prompt || '').trim()) {
              const lib = loadPrompts().find((x) => x.id === payload.promptId);
              if (lib) {
                payload.prompt = lib.prompt;
                if (payload.followUps === undefined && Array.isArray(lib.followUps)) payload.followUps = lib.followUps;
              }
            }
            if (!String(payload.prompt || '').trim()) return send(res, 400, { error: 'Informe um prompt para agendar.' });
          }
          if (!payload.rules) {
            payload.rules = fs.readFileSync(path.join(resourcesDir, 'rules.default.md'), 'utf8');
          }
          const scheduleKind = String(body?.scheduleKind || 'on_quota_reset').trim();
          const normKind = scheduleKind === 'nightly_window' ? 'window' : scheduleKind;
          if (!['on_quota_reset', 'at_time', 'window'].includes(normKind)) {
            return send(res, 400, { error: 'Tipo de agendamento inválido.' });
          }
          let scheduledAt = body?.scheduledAt ? String(body.scheduledAt) : null;
          let windowStart = body?.windowStart ? String(body.windowStart) : null;
          let windowEnd = body?.windowEnd ? String(body.windowEnd) : null;
          const quotaPolicy = {
            enabled: body?.quotaPolicy?.enabled !== false,
            pauseAtPct: Math.max(10, Math.min(100, Number(body?.quotaPolicy?.pauseAtPct ?? 85) || 85)),
            resumeMarginMin: Math.max(0, Math.min(60, Number(body?.quotaPolicy?.resumeMarginMin ?? 2) || 2)),
          };
          if (normKind === 'at_time') {
            const parsed = scheduledAt ? Date.parse(scheduledAt) : NaN;
            if (!Number.isFinite(parsed)) return send(res, 400, { error: 'Informe data e horário válidos.' });
            scheduledAt = new Date(parsed).toISOString();
          } else if (normKind === 'window') {
            windowStart = windowStart || '23:00';
            windowEnd = windowEnd || '07:00';
            if (schedulerLib.parseHHMM(windowStart) == null || schedulerLib.parseHHMM(windowEnd) == null) {
              return send(res, 400, { error: 'Horário de janela noturna inválido (use HH:MM).' });
            }
          } else if (normKind === 'on_quota_reset' && !scheduledAt) {
            const provs = [...new Set(payload.instances.map((i) => i.provider).filter(Boolean))];
            const nextMs = schedulerLib.nextResetWaitMs(provs, latestQuota, quotaPolicy, nowFn());
            if (nextMs > nowFn()) scheduledAt = new Date(nextMs).toISOString();
          }
          const title = String(
            body?.title || payload.name || (kind === 'suite' ? `Suíte (${payload.promptIds.length} prompts)` : payload.prompt) || 'Execução agendada'
          ).replace(/\s+/g, ' ').trim().slice(0, 140);
          try {
            const created = store.createScheduledJob({
              title,
              kind,
              payload,
              scheduleKind: normKind,
              scheduledAt,
              windowStart,
              windowEnd,
              quotaPolicy,
              missedPolicy: body?.missedPolicy || 'pause',
              status: 'pending',
              nextCheckAt: scheduledAt || null,
            });
            broadcast({ type: 'schedules', jobs: store.listScheduledJobs() });
            if (scheduler) await scheduler.tick();
            return send(res, 201, store.getScheduledJob(created.id) || created);
          } catch (e) {
            return send(res, e.status || 400, { error: e.message });
          }
        }
      }
      if ((m = p.match(/^\/api\/schedules\/([^/]+)\/(pause|resume|run-now|cancel)$/)) && req.method === 'POST') {
        const [, sid, action] = m;
        const job = store.getScheduledJob(sid);
        if (!job) return send(res, 404, { error: 'Agendamento não encontrado.' });
        if (action === 'pause') {
          if (['done', 'cancelled', 'failed'].includes(job.status)) return send(res, 409, { error: 'Este agendamento já foi encerrado.' });
          if (job.resultSuiteId) {
            const suite = readSuite(job.resultSuiteId);
            if (suite) {
              for (const rid of suite.runIds) {
                const r = getRun(rid);
                if (r && r.instances.some((i) => i.status === 'queued') && !r.instances.some((i) => i.status === 'running')) {
                  r.held = true;
                  saveRun(r);
                }
              }
            }
          }
          const updated = store.updateScheduledJob(job.id, { status: 'paused', nextCheckAt: null });
          broadcast({ type: 'schedules', jobs: store.listScheduledJobs() });
          return send(res, 200, updated);
        }
        if (action === 'resume') {
          if (['done', 'cancelled'].includes(job.status)) return send(res, 409, { error: 'Este agendamento já foi encerrado.' });
          const updated = store.updateScheduledJob(job.id, { status: 'pending', nextCheckAt: null, lastError: '' });
          broadcast({ type: 'schedules', jobs: store.listScheduledJobs() });
          if (scheduler) await scheduler.tick();
          return send(res, 200, store.getScheduledJob(job.id) || updated);
        }
        if (action === 'run-now') {
          if (['done', 'cancelled'].includes(job.status)) return send(res, 409, { error: 'Este agendamento já foi encerrado.' });
          const otherRunning = store.listScheduledJobs().some((j) => j.id !== job.id && j.status === 'running');
          if (otherRunning) return send(res, 409, { error: 'Já há outro agendamento em execução no momento.' });
          const updated = store.updateScheduledJob(job.id, {
            status: 'pending',
            nextCheckAt: null,
            scheduledAt: null,
            lastError: '',
            quotaPolicy: { ...(job.quotaPolicy || {}), forceNow: true },
          });
          broadcast({ type: 'schedules', jobs: store.listScheduledJobs() });
          if (scheduler) await scheduler.tick();
          return send(res, 200, store.getScheduledJob(job.id) || updated);
        }
        if (action === 'cancel') {
          if (job.resultSuiteId) {
            const suite = readSuite(job.resultSuiteId);
            if (suite) cancelSuite(suite);
          } else if (job.resultRunId) {
            const run = getRun(job.resultRunId);
            if (run) run.instances.forEach((i) => killInstance(run, i, 'cancelled'));
          }
          const updated = store.updateScheduledJob(job.id, {
            status: 'cancelled',
            finishedAt: new Date(nowFn()).toISOString(),
            nextCheckAt: null,
          });
          broadcast({ type: 'schedules', jobs: store.listScheduledJobs() });
          if (scheduler) await scheduler.tick();
          return send(res, 200, updated);
        }
      }
      if ((m = p.match(/^\/api\/schedules\/([^/]+)$/)) && req.method === 'DELETE') {
        const job = store.getScheduledJob(m[1]);
        if (!job) return send(res, 404, { error: 'Agendamento não encontrado.' });
        if (job.status === 'running') return send(res, 409, { error: 'Cancele o agendamento antes de removê-lo.' });
        store.deleteScheduledJob(job.id);
        broadcast({ type: 'schedules', jobs: store.listScheduledJobs() });
        return send(res, 200, { ok: true });
      }
      if (p === '/stats.js') {
        return serveStatic(res, path.join(rootDir, 'lib'), 'stats.js');
      }
      if (p.startsWith('/runs/')) {
        const rest = p.slice('/runs/'.length);
        const [runId, instId, ...parts] = rest.split('/');
        const run = validId(runId) && validId(instId) ? getRun(runId) : null;
        if (!run || !run.instances.some((i) => i.id === instId)) return send(res, 404, 'not found', 'text/plain');
        return serveStatic(res, instDir(runId, instId), parts.join('/'), RUNS_HEADERS);
      }
      return serveStatic(res, publicDir, p === '/' ? 'index.html' : p.slice(1));
    } catch (e) {
      console.error(e);
      return send(res, 500, { error: e.message });
    }
  });

  const previewServer = http.createServer((req, res) => {
    const hosts = new Set([`localhost:${actualPreviewPort}`, `127.0.0.1:${actualPreviewPort}`]);
    if (!hosts.has(String(req.headers.host || '').toLowerCase())) return send(res, 403, 'forbidden', 'text/plain');
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'method not allowed', 'text/plain');
    let p;
    try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { return send(res, 400, 'bad request', 'text/plain'); }
    if (!p.startsWith('/runs/')) return send(res, 404, 'not found', 'text/plain');
    const [runId, instId, ...restParts] = p.slice('/runs/'.length).split('/');
    const run = validId(runId) && validId(instId) ? getRun(runId) : null;
    if (!run || !run.instances.some((i) => i.id === instId)) return send(res, 404, 'not found', 'text/plain');
    return serveStatic(res, instDir(runId, instId), restParts.join('/'), PREVIEW_HEADERS);
  });

  function killAllChildren() {
    const all = [...procs.values(), ...verifying.values(), ...probes];
    procs.clear(); verifying.clear(); probes.clear();
    for (const c of all) killTree(c, true);
  }

  function probeProviderAvailability({ startup = false } = {}) {
    const entries = Object.entries(loadProviders());
    return Promise.all(entries.map(([key, p]) => new Promise((resolve) => {
      execFile(IS_WIN ? 'where' : 'which', [p.command], { shell: IS_WIN, windowsHide: true }, (err) => {
        availability[key] = !err;
        if (!err && key === 'opencode') refreshOpenCodeCache();
        if (!err && key === 'antigravity') {
          if (startup && startupQuotaEnabled()) refreshAgyQuota({ startup: true });
          refreshAgyModels();
        }
        if (!err && key === 'codex') {
          if (startup && startupQuotaEnabled()) refreshCodexQuota({ startup: true });
          refreshCodexModels();
        }
        if (!err && key === 'claude' && startup) startupClaudeQuota();
        if (err) { delete installedVersions[key]; return resolve(); }
        cliVersion(p).then((v) => { if (/\d+\.\d+/.test(v)) installedVersions[key] = v; resolve(); });
      });
    })));
  }

  function start() {
    return new Promise((resolve, reject) => {
      server.once('error', (e) => {
        const msg = e.code === 'EADDRINUSE'
          ? `A porta ${requestedPort} já está ocupada (EADDRINUSE). Provavelmente o Crucible já está rodando; este processo vai encerrar sem alterar nada.`
          : `Não foi possível iniciar o servidor: ${e.message}`;
        console.error(msg);
        reject(e);
      });

      server.listen(requestedPort, '127.0.0.1', () => {
        actualPort = server.address().port;
        LOCAL_HOSTS = new Set([`localhost:${actualPort}`, `127.0.0.1:${actualPort}`]);
        LOCAL_ORIGINS = new Set([`http://localhost:${actualPort}`, `http://127.0.0.1:${actualPort}`]);

        for (const d of [dataDir, workspacesDir, verifyDir, customPromptsDir, sharesDir, backupsDir, skillsDir]) {
          fs.mkdirSync(d, { recursive: true });
        }
        if (logsRoot) fs.mkdirSync(logsRoot, { recursive: true });

        db = openDb(dbPath);
        store = createStore({ db });
        whisper = whisperLib.createWhisperService({
          dataDir,
          store,
          onStatusChange: (status) => broadcast({ type: 'voice', status }),
        });
        configurePricing({ rootDir: resourcesDir, store });
        cloud.configureCloud({
          dataDir,
          cfDir: path.join(resourcesDir, 'cloudflare'),
          workDir: isDesktop ? path.join(dataDir, 'cloudflare-work') : path.join(resourcesDir, 'cloudflare'),
          secretStore,
        });
        relayCloud.configureRelayCloud({
          dataDir,
          relaySrcDir: path.join(resourcesDir, 'cloudflare', 'relay'),
          workDir: isDesktop ? path.join(dataDir, 'cloudflare-relay-work') : path.join(resourcesDir, 'cloudflare', 'relay'),
          secretStore,
          fallbackCloudRead: () => cloud.readCfg(),
        });
        remote = createRemoteManager({
          dataDir,
          secretStore,
          getStore: () => store,
          getLocalPort: () => actualPort,
          getBuildInfo: () => buildInfo,
          relayCloud,
          remoteInternalToken,
          onStatusChange: (snap) => emitEvent({ type: 'remote_status', remote: snap }),
          broadcastLocal: (evt) => {
            const data = `data: ${JSON.stringify(evt)}\n\n`;
            for (const res of clients) { try { res.write(data); } catch {} }
          },
        });

        seedLegacyIntoStore();
        Object.assign(latestQuota, store.getLatestQuotas());
        recoverAfterRestart();
        loadPrompts();

        scheduler = schedulerLib.createScheduler({
          store,
          getStore: () => store,
          getLatestQuota: () => latestQuota,
          refreshProviderQuota: typeof options.refreshProviderQuota === 'function' ? options.refreshProviderQuota : refreshProviderQuota,
          startRunFromPayload: (payload) => createRun({
            prompt: payload.prompt,
            settings: payload.settings,
            instances: payload.instances,
            promptId: payload.promptId,
            followUps: payload.followUps,
            tags: payload.tags,
            rules: payload.rules || fs.readFileSync(path.join(resourcesDir, 'rules.default.md'), 'utf8'),
          }),
          startSuiteFromPayload: (payload) => createSuite({
            promptIds: payload.promptIds,
            instances: payload.instances,
            settings: payload.settings,
            followUps: payload.followUps,
            name: payload.name,
            tags: payload.tags,
            rules: payload.rules || fs.readFileSync(path.join(resourcesDir, 'rules.default.md'), 'utf8'),
          }),
          hasActiveRuns,
          getRun,
          getSuite: readSuite,
          resumeSuite: async (suiteId) => {
            const s = readSuite(suiteId);
            if (s) await resumeSuite(s);
          },
          onUpdate: (jobs) => broadcast({ type: 'schedules', jobs }),
          onNotify: (evt) => emitEvent({ type: evt.kind, ...evt }),
          nowFn,
          intervalMs: schedulerIntervalMs,
        });
        scheduler.start();
        setImmediate(() => { scheduler?.tick().catch(() => {}); });

        probeProviderAvailability({ startup: true });

        refreshRemotePricing().catch(() => {});
        startQuotaPolling();
        remote.syncFromSettings().catch((e) => console.error('Falha ao iniciar controle remoto:', e.message));

        previewServer.on('error', (e) => {
          previewOrigin = null;
          console.error(`Origem de preview indisponível na porta ${requestedPreviewPort}: ${e.message}. Os previews continuam em /runs/ com sandbox.`);
        });
        previewServer.listen(requestedPreviewPort, '127.0.0.1', () => {
          actualPreviewPort = previewServer.address().port;
          previewOrigin = `http://127.0.0.1:${actualPreviewPort}`;
          console.log(`Crucible rodando em http://localhost:${actualPort}`);
          resolve(api);
        });
        // Se previewServer falhar no bind de forma síncrona ou assíncrona após erro, garante resolve após breve fallback
        previewServer.once('error', () => {
          console.log(`Crucible rodando em http://localhost:${actualPort}`);
          resolve(api);
        });
      });
    });
  }

  async function close() {
    if (shuttingDown) return;
    shuttingDown = true;
    scheduler?.stop();
    try { whisper?.close(); } catch {}
    if (quotaPollTimer) { clearInterval(quotaPollTimer); quotaPollTimer = null; }
    try { await remote?.close(); } catch {}
    for (const res of clients) { try { res.end(); } catch {} }
    clients.clear();
    killAllChildren();
    await Promise.all([
      new Promise((r) => (server.listening ? server.close(() => r()) : r())),
      new Promise((r) => (previewServer.listening ? previewServer.close(() => r()) : r())),
    ]);
    try { db?.close(); } catch {}
  }

  if (handleSignals) {
    let exiting = false;
    const shutdown = async (sig) => {
      if (exiting) return;
      exiting = true;
      console.log(`${sig}: encerrando os processos filhos`);
      try { await close(); } catch {}
      process.exit(0);
    };
    for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) {
      try { process.on(sig, () => shutdown(sig)); } catch {}
    }
    process.on('exit', killAllChildren);
  }

  const api = {
    start,
    close,
    hasActiveRuns,
    hasScheduledPending,
    tickScheduler: () => (scheduler ? scheduler.tick() : Promise.resolve()),
    recordQuota,
    isRemoteEnabled: () => {
      if (shuttingDown) return false;
      try { return !!remote?.isEnabled?.(); } catch { return false; }
    },
    getRemoteStatus: () => remote?.getStatus?.() || { enabled: false, devices: [] },
    getPort: () => actualPort,
    getPreviewPort: () => actualPreviewPort,
    getPreviewOrigin: () => previewOrigin,
    getDataDir: () => dataDir,
    getWorkspacesDir: () => workspacesDir,
    getLogsDir: () => logsRoot || workspacesDir,
    getVerifyDir: () => verifyDir,
    getSharesDir: () => sharesDir,
    getBackupsDir: () => backupsDir,
    getResourcesDir: () => resourcesDir,
    get store() { return store; },
    get db() { return db; },
    get remote() { return remote; },
    broadcast,
    reloadFromStore: () => {
      runCache.clear();
      for (const k of Object.keys(latestQuota)) delete latestQuota[k];
      if (store) Object.assign(latestQuota, store.getLatestQuotas());
      configurePricing({ rootDir: resourcesDir, store });
      remote?.syncFromSettings?.().catch(() => {});
      scheduler?.recoverOnStart?.();
      if (store) broadcast({ type: 'schedules', jobs: store.listScheduledJobs() });
      broadcast({ type: 'reload' });
    },
  };

  return api;
}

module.exports = { createServer };

if (require.main === module) {
  process.on('unhandledRejection', (e) => console.error('unhandledRejection:', e));
  process.on('uncaughtException', (e) => console.error('uncaughtException:', e));
  createServer({ handleSignals: true }).start().catch(() => process.exit(1));
}
