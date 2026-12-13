// Deploy do Crucible Relay (Cloudflare Workers + Durable Object SQLite) na conta Cloudflare de cada usuário.
// Reaproveita a mesma arquitetura BYO-Cloudflare de cloudflare-publish.js: nunca fixa conta, projeto ou URL.
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const API = 'https://api.cloudflare.com/client/v4';
const DEFAULT_WORKER = 'crucible-relay';
const IS_WIN = process.platform === 'win32';

const state = {
  relaySrcDir: path.join(ROOT, 'cloudflare', 'relay'),
  workDir: path.join(ROOT, 'cloudflare', 'relay'),
  cfgFile: path.join(ROOT, 'data', 'cloudflare-relay.json'),
  secretStore: null,
  fallbackCloudRead: null,
};

function configureRelayCloud({ dataDir, relaySrcDir, workDir, secretStore, fallbackCloudRead } = {}) {
  if (relaySrcDir) state.relaySrcDir = path.resolve(relaySrcDir);
  if (workDir) {
    state.workDir = path.resolve(workDir);
  } else if (dataDir) {
    state.workDir = path.join(path.resolve(dataDir), 'cloudflare-relay-work');
  }
  if (dataDir) state.cfgFile = path.join(path.resolve(dataDir), 'cloudflare-relay.json');
  if (secretStore !== undefined) state.secretStore = secretStore;
  if (fallbackCloudRead !== undefined) state.fallbackCloudRead = fallbackCloudRead;
}

function readCfg() {
  if (state.secretStore) {
    try { return state.secretStore.get('cloudflare_relay') || {}; } catch { return {}; }
  }
  try { return JSON.parse(fs.readFileSync(state.cfgFile, 'utf8')); } catch { return {}; }
}

function writeCfg(c) {
  if (state.secretStore) {
    state.secretStore.set('cloudflare_relay', c);
    return;
  }
  fs.mkdirSync(path.dirname(state.cfgFile), { recursive: true });
  fs.writeFileSync(state.cfgFile, JSON.stringify(c, null, 2));
}

function validWorkerName(name) {
  const n = String(name || '').trim().toLowerCase();
  if (!/^[a-z0-9](?:[a-z0-9-]{0,56}[a-z0-9])?$/.test(n)) {
    throw new Error('Nome do Worker inválido. Use letras minúsculas, números e hífen (até 58 caracteres).');
  }
  return n;
}

function resolveEffectiveToken(explicitToken) {
  const t = String(explicitToken || '').trim();
  if (t) return t;
  const own = readCfg().apiToken;
  if (own) return own;
  if (typeof state.fallbackCloudRead === 'function') {
    const shared = state.fallbackCloudRead();
    if (shared?.apiToken) return shared.apiToken;
  }
  return '';
}

async function cf(method, route, body, token) {
  if (!token) throw new Error('Informe o token de API da Cloudflare com permissão Workers Scripts: Edit.');
  let r;
  try {
    r = await fetch(API + route, {
      method,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error('Não foi possível falar com a API da Cloudflare. Confira a conexão.');
  }
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.success === false) {
    const msg = (j.errors || []).map((e) => e.message).join('; ') || `HTTP ${r.status}`;
    throw Object.assign(new Error(`Cloudflare: ${msg}`), { status: r.status });
  }
  return j.result;
}

function ensureWorkDir() {
  if (state.workDir === state.relaySrcDir) return;
  fs.mkdirSync(state.workDir, { recursive: true });
  const srcDir = path.join(state.relaySrcDir, 'src');
  const dstDir = path.join(state.workDir, 'src');
  if (fs.existsSync(srcDir)) fs.cpSync(srcDir, dstDir, { recursive: true, force: true });
  const ex = path.join(state.relaySrcDir, 'wrangler.example.toml');
  if (fs.existsSync(ex)) fs.copyFileSync(ex, path.join(state.workDir, 'wrangler.example.toml'));
}

function writeToml(workerName) {
  ensureWorkDir();
  const src = fs.readFileSync(path.join(state.relaySrcDir, 'wrangler.example.toml'), 'utf8');
  fs.writeFileSync(
    path.join(state.workDir, 'wrangler.toml'),
    src.replace(/^name = "[^"]*"/m, `name = "${workerName}"`)
  );
}

function wrangler(args, { apiToken, accountId, cwd = state.workDir, timeout = 240000 } = {}) {
  const env = {
    ...process.env,
    NO_COLOR: '1',
    WRANGLER_SEND_METRICS: 'false',
    CLOUDFLARE_API_TOKEN: apiToken || '',
    CLOUDFLARE_ACCOUNT_ID: accountId || '',
  };
  return new Promise((resolve, reject) => {
    execFile(
      'npx',
      ['--yes', 'wrangler@latest', ...args],
      { cwd, shell: IS_WIN, windowsHide: true, timeout, maxBuffer: 8 * 1024 * 1024, env },
      (err, stdout, stderr) => {
        if (err) {
          const tail = (stderr || stdout || err.message).trim().split('\n').slice(-8).join('\n');
          return reject(Object.assign(new Error(tail), { stdout, stderr }));
        }
        resolve(stdout);
      }
    );
  });
}

function status() {
  const cfg = readCfg();
  const fallback = typeof state.fallbackCloudRead === 'function' ? (state.fallbackCloudRead() || {}) : {};
  return {
    hasToken: !!(cfg.apiToken || fallback.apiToken),
    accountId: cfg.accountId || fallback.accountId || null,
    accountName: cfg.accountName || fallback.accountName || null,
    workerName: cfg.workerName || DEFAULT_WORKER,
    deployed: !!(cfg.relayUrl && cfg.accountId),
    relayUrl: cfg.relayUrl || null,
    deployedAt: cfg.deployedAt || null,
  };
}

async function deployRelay({ apiToken, accountId, workerName } = {}) {
  const cfg = readCfg();
  const token = resolveEffectiveToken(apiToken);
  if (!token) {
    throw new Error('Informe um token da Cloudflare com a permissão Workers Scripts: Edit.');
  }

  const accounts = await cf('GET', '/accounts?per_page=50', null, token);
  if (!accounts?.length) {
    throw new Error('O token não tem acesso a nenhuma conta Cloudflare. Inclua a permissão Workers Scripts: Edit.');
  }

  const fallback = typeof state.fallbackCloudRead === 'function' ? (state.fallbackCloudRead() || {}) : {};
  const wanted = String(accountId || '').trim()
    || (accounts.length === 1 ? accounts[0].id : (cfg.accountId || fallback.accountId || ''));
  const account = accounts.find((a) => a.id === wanted);
  if (!account) {
    if (wanted) throw new Error('Este token não dá acesso à conta informada.');
    if (token !== cfg.apiToken) writeCfg({ ...cfg, apiToken: token });
    throw Object.assign(new Error('O token acessa mais de uma conta. Escolha em qual conta publicar o relay.'), {
      status: 409,
      accounts: accounts.map((a) => ({ id: a.id, name: a.name })),
    });
  }

  const name = validWorkerName(workerName || cfg.workerName || DEFAULT_WORKER);
  writeToml(name);
  const out = await wrangler(['deploy'], { apiToken: token, accountId: account.id });

  // Descobre o subdomínio workers.dev da conta via API ou saída do wrangler.
  let relayUrl = null;
  try {
    const sub = await cf('GET', `/accounts/${account.id}/workers/subdomain`, null, token);
    if (sub?.subdomain) relayUrl = `https://${name}.${sub.subdomain}.workers.dev`;
  } catch {}

  if (!relayUrl) {
    const m = String(out || '').match(/https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev/i);
    if (m) relayUrl = m[0];
  }
  if (!relayUrl) {
    throw new Error('O Worker foi publicado, mas não foi possível descobrir o endereço workers.dev.');
  }

  const next = {
    ...cfg,
    apiToken: token,
    accountId: account.id,
    accountName: account.name,
    workerName: name,
    relayUrl,
    deployedAt: new Date().toISOString(),
  };
  writeCfg(next);
  return status();
}

function reset() {
  writeCfg({});
  try { fs.rmSync(path.join(state.workDir, 'wrangler.toml'), { force: true }); } catch {}
  return status();
}

module.exports = {
  configureRelayCloud,
  status,
  deployRelay,
  reset,
  DEFAULT_WORKER,
};
