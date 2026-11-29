// Publicação dos links no Cloudflare Pages, sempre na conta de quem roda o app.
// No modo web usa data/cloudflare.json; no Desktop usa secretStore (DPAPI) e diretório gravável fora do .asar.
// Configuração pela interface (Compartilhar > Link) ou pela linha de comando:
//   node cloudflare-publish.js token <token de API>     salva o token
//   node cloudflare-publish.js account <id da conta>    só se o token enxergar mais de uma conta
//   node cloudflare-publish.js project <nome>           opcional, padrão crucible-shares
//   node cloudflare-publish.js setup                    cria KV, projeto Pages e segredo, e publica
//   node cloudflare-publish.js deploy                   publica a pasta cloudflare/site de novo
//   node cloudflare-publish.js reset                    esquece a conta configurada
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = __dirname;
const API = 'https://api.cloudflare.com/client/v4';
const DEFAULT_PROJECT = 'crucible-shares';
const IS_WIN = process.platform === 'win32';

const state = {
  cfDir: path.join(ROOT, 'cloudflare'),
  workDir: path.join(ROOT, 'cloudflare'),
  siteDir: path.join(ROOT, 'cloudflare', 'site'),
  cfgFile: path.join(ROOT, 'data', 'cloudflare.json'),
  secretStore: null,
};

function configureCloud({ dataDir, cfDir, workDir, secretStore } = {}) {
  if (cfDir) state.cfDir = path.resolve(cfDir);
  if (workDir) {
    state.workDir = path.resolve(workDir);
    state.siteDir = path.join(state.workDir, 'site');
  } else if (dataDir) {
    state.workDir = path.join(path.resolve(dataDir), 'cloudflare-work');
    state.siteDir = path.join(state.workDir, 'site');
  }
  if (dataDir) state.cfgFile = path.join(path.resolve(dataDir), 'cloudflare.json');
  if (secretStore !== undefined) state.secretStore = secretStore;
}

function ensureWorkDir() {
  if (state.workDir === state.cfDir) return;
  fs.mkdirSync(state.workDir, { recursive: true });
  const fnSrc = path.join(state.cfDir, 'functions');
  const fnDst = path.join(state.workDir, 'functions');
  if (fs.existsSync(fnSrc) && !fs.existsSync(fnDst)) fs.cpSync(fnSrc, fnDst, { recursive: true });
  const tomlEx = path.join(state.cfDir, 'wrangler.example.toml');
  const tomlExDst = path.join(state.workDir, 'wrangler.example.toml');
  if (fs.existsSync(tomlEx) && !fs.existsSync(tomlExDst)) fs.copyFileSync(tomlEx, tomlExDst);
}

const readCfg = () => {
  if (state.secretStore) {
    try { return state.secretStore.get('cloudflare') || {}; } catch { return {}; }
  }
  try { return JSON.parse(fs.readFileSync(state.cfgFile, 'utf8')); } catch { return {}; }
};
const writeCfg = (c) => {
  if (state.secretStore) {
    state.secretStore.set('cloudflare', c);
    return;
  }
  fs.mkdirSync(path.dirname(state.cfgFile), { recursive: true });
  fs.writeFileSync(state.cfgFile, JSON.stringify(c, null, 2));
};
const projectOf = (cfg) => cfg.projectName || DEFAULT_PROJECT;

// Regras do Cloudflare Pages: minúsculas, números e hífen, até 58 caracteres, sem hífen nas pontas.
function validProject(name) {
  const n = String(name || '').trim().toLowerCase();
  if (!/^[a-z0-9](?:[a-z0-9-]{0,56}[a-z0-9])?$/.test(n)) throw new Error('Nome do projeto inválido. Use letras minúsculas, números e hífen (até 58 caracteres).');
  return n;
}

async function cf(method, route, body, token = readCfg().apiToken) {
  if (!token) throw new Error('Informe o token de API da Cloudflare.');
  let r;
  try {
    r = await fetch(API + route, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  } catch { throw new Error('Não consegui falar com a API da Cloudflare. Confira a conexão.'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.success === false) {
    const msg = (j.errors || []).map((e) => e.message).join('; ') || `HTTP ${r.status}`;
    throw Object.assign(new Error(`Cloudflare: ${msg}`), { status: r.status, code: (j.errors || [])[0]?.code });
  }
  return j.result;
}

function wrangler(args, { cwd = state.workDir, timeout = 240000 } = {}) {
  ensureWorkDir();
  const cfg = readCfg();
  // Com token de API o wrangler não depende da pasta de login (que ele troca no meio do deploy).
  const env = { ...process.env, NO_COLOR: '1', WRANGLER_SEND_METRICS: 'false', CLOUDFLARE_API_TOKEN: cfg.apiToken || '', CLOUDFLARE_ACCOUNT_ID: cfg.accountId || '' };
  return new Promise((resolve, reject) => {
    // shell:true no Windows porque npx é um .cmd
    execFile('npx', ['--yes', 'wrangler@latest', ...args], { cwd, shell: IS_WIN, windowsHide: true, timeout, maxBuffer: 8 * 1024 * 1024, env },
      (err, stdout, stderr) => (err ? reject(Object.assign(new Error((stderr || stdout || err.message).trim().split('\n').slice(-6).join('\n')), { stdout })) : resolve(stdout)));
  });
}

// O que a interface pode ver. O token nunca sai daqui.
function status() {
  const cfg = readCfg();
  return {
    hasToken: !!cfg.apiToken,
    accountId: cfg.accountId || null,
    accountName: cfg.accountName || null,
    projectName: projectOf(cfg),
    configured: !!(cfg.apiToken && cfg.accountId && cfg.kvId && cfg.adminToken && cfg.baseUrl),
    baseUrl: cfg.baseUrl || null,
  };
}

// Salva token, conta e projeto. Se a conta ou o projeto mudarem, a instância anterior deixa de ser usada.
async function configure({ apiToken, accountId, projectName } = {}) {
  const cfg = readCfg();
  const token = String(apiToken || '').trim() || cfg.apiToken;
  if (!token) throw new Error('Informe o token de API da Cloudflare.');
  const accounts = await cf('GET', '/accounts?per_page=50', null, token);
  if (!accounts?.length) throw new Error('O token não tem acesso a nenhuma conta. Crie o token com as permissões de conta Cloudflare Pages: Edit e Workers KV Storage: Edit.');
  const wanted = String(accountId || '').trim() || (accounts.length === 1 ? accounts[0].id : (cfg.apiToken === token ? cfg.accountId : ''));
  const account = accounts.find((a) => a.id === wanted);
  if (!account) {
    if (wanted) throw new Error('Este token não dá acesso à conta informada.');
    // Guarda o token para que a escolha da conta não precise dele de novo.
    if (cfg.apiToken !== token) writeCfg({ ...cfg, apiToken: token });
    throw Object.assign(new Error('O token dá acesso a mais de uma conta. Escolha qual vai guardar os links.'), { status: 409, accounts: accounts.map((a) => ({ id: a.id, name: a.name })) });
  }
  const project = validProject(projectName || projectOf(cfg));
  // Configurações antigas não tinham accountId: preencher agora não é troca de instância.
  const changed = (!!cfg.accountId && cfg.accountId !== account.id) || projectOf(cfg) !== project;
  const next = { ...cfg, apiToken: token, accountId: account.id, accountName: account.name, projectName: project };
  if (changed) { // outra instância: reaproveita o KV se ela já foi usada antes; o endereço é lido de novo no setup
    delete next.baseUrl;
    next.kvId = (cfg.kvIds || {})[`${account.id}/${project}`];
    if (!next.kvId) delete next.kvId;
  }
  writeCfg(next);
  return status();
}

async function ensureKv(cfg) {
  const a = `/accounts/${cfg.accountId}/storage/kv/namespaces`;
  if (cfg.kvId) { try { await cf('GET', `${a}/${cfg.kvId}`); return cfg.kvId; } catch (e) { if (e.status !== 404) throw e; } }
  const title = `${projectOf(cfg)}-reviews`;
  const list = await cf('GET', `${a}?per_page=100`);
  const found = (list || []).find((n) => n.title === title);
  return found ? found.id : (await cf('POST', a, { title })).id;
}

async function ensureProject(cfg) {
  const a = `/accounts/${cfg.accountId}/pages/projects`;
  try { return await cf('GET', `${a}/${projectOf(cfg)}`); }
  catch (e) { if (e.status !== 404) throw e; }
  return cf('POST', a, { name: projectOf(cfg), production_branch: 'main' });
}

async function setup() {
  const cfg = readCfg();
  if (!cfg.apiToken || !cfg.accountId) throw new Error('Informe o token de API e a conta da Cloudflare antes.');
  cfg.kvId = await ensureKv(cfg);
  // Lembra o KV de cada conta/projeto: reconectar a mesma instância não pode perder a validade dos links antigos.
  cfg.kvIds = { ...cfg.kvIds, [`${cfg.accountId}/${projectOf(cfg)}`]: cfg.kvId };
  cfg.adminToken ||= crypto.randomBytes(24).toString('hex');
  const proj = await ensureProject(cfg);
  // O endereço vem da Cloudflare: se o nome já existir em outra conta, o subdomínio ganha um sufixo.
  if (proj.subdomain) cfg.baseUrl = `https://${proj.subdomain}`;
  writeCfg(cfg);
  // O segredo vale a partir do próximo deploy, então vai antes dele.
  await cf('PATCH', `/accounts/${cfg.accountId}/pages/projects/${projectOf(cfg)}`, {
    deployment_configs: { production: { env_vars: { ADMIN_TOKEN: { type: 'secret_text', value: cfg.adminToken } } } },
  });
  writeToml(cfg);
  fs.mkdirSync(state.siteDir, { recursive: true });
  if (!fs.existsSync(path.join(state.siteDir, 'index.html'))) fs.writeFileSync(path.join(state.siteDir, 'index.html'), '<!doctype html><meta charset="utf-8"><title>Crucible</title>');
  return deploy();
}

function writeToml(cfg) {
  ensureWorkDir();
  const src = fs.readFileSync(path.join(state.cfDir, 'wrangler.example.toml'), 'utf8');
  fs.writeFileSync(path.join(state.workDir, 'wrangler.toml'), src.replace(/^name = "[^"]*"/m, `name = "${projectOf(cfg)}"`).replace(/^id = "[^"]*"/m, `id = "${cfg.kvId}"`));
}

async function deploy() {
  const cfg = readCfg();
  if (!cfg.apiToken || !cfg.accountId || !cfg.kvId) throw new Error('Cloudflare ainda não configurada.');
  writeToml(cfg);
  const out = await wrangler(['pages', 'deploy', state.siteDir, '--project-name', projectOf(cfg), '--branch', 'main', '--commit-dirty=true']);
  if (!cfg.baseUrl) {
    const proj = await cf('GET', `/accounts/${cfg.accountId}/pages/projects/${projectOf(cfg)}`);
    if (!proj?.subdomain) throw new Error('Publiquei, mas não consegui ler o endereço do projeto na Cloudflare.\n' + out.slice(-300));
    cfg.baseUrl = `https://${proj.subdomain}`;
    writeCfg(cfg);
  }
  return { url: cfg.baseUrl };
}

// Validade e revogação (valem na hora, pois a função da Cloudflare consulta o KV a cada acesso).
// baseUrl permite revogar links criados numa instância anterior, que usa o mesmo token de dono.
async function setMeta(id, meta, baseUrl) {
  const cfg = readCfg();
  const base = baseUrl || cfg.baseUrl;
  if (!base || !cfg.adminToken) throw new Error('Cloudflare ainda não configurada.');
  const r = await fetch(`${base}/api/share?token=${cfg.adminToken}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, ...meta }) });
  if (!r.ok) throw new Error(`A Cloudflare respondeu ${r.status} ao atualizar o link.`);
}

// Votos de um link com votação (só o dono lê a contagem completa, com o token de dono).
async function getVotes(id, baseUrl) {
  const cfg = readCfg();
  const base = baseUrl || cfg.baseUrl;
  if (!base || !cfg.adminToken) throw new Error('Cloudflare ainda não configurada.');
  const r = await fetch(`${base}/api/vote?id=${id}&token=${cfg.adminToken}`);
  if (!r.ok) throw new Error(`A Cloudflare respondeu ${r.status} ao ler os votos. Links criados antes da votação existir não têm votos.`);
  return r.json();
}

// Desconecta a conta. Ficam o token de dono (para revogar links já publicados) e os KVs usados antes.
function reset() {
  const { adminToken, kvIds } = readCfg();
  writeCfg({ ...(adminToken && { adminToken }), ...(kvIds && { kvIds }) });
  fs.rmSync(path.join(state.workDir, 'wrangler.toml'), { force: true });
  return status();
}

module.exports = { status, configure, configureCloud, setup, deploy, setMeta, getVotes, reset, readCfg };
Object.defineProperty(module.exports, 'SITE_DIR', { get: () => state.siteDir, enumerable: true });

if (require.main === module) {
  const [cmd, arg = ''] = process.argv.slice(2);
  const run = {
    token: () => configure({ apiToken: arg }),
    account: () => configure({ accountId: arg }),
    project: () => configure({ projectName: arg }),
    setup, deploy, reset, status,
  }[cmd || 'status'];
  if (!run) { console.error('Comandos: token, account, project, setup, deploy, reset, status'); process.exit(1); }
  Promise.resolve().then(run).then((r) => console.log(r)).catch((e) => {
    console.error(e.message);
    if (e.accounts) for (const a of e.accounts) console.error(`  ${a.id}  ${a.name}`);
    process.exit(1);
  });
}
