// Publicação no Cloudflare Pages. Usado pelo servidor e também pela linha de comando:
//   node cloudflare-publish.js setup     (uma vez: cria KV, token do dono e projeto Pages)
//   node cloudflare-publish.js deploy    (publica a pasta cloudflare/site)
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = __dirname;
const CF_DIR = path.join(ROOT, 'cloudflare');
const SITE_DIR = path.join(CF_DIR, 'site');
const CFG = path.join(ROOT, 'data', 'cloudflare.json');
const PROJECT = 'modelmark-shares';
const IS_WIN = process.platform === 'win32';

const readCfg = () => { try { return JSON.parse(fs.readFileSync(CFG, 'utf8')); } catch { return {}; } };
const writeCfg = (c) => { fs.mkdirSync(path.dirname(CFG), { recursive: true }); fs.writeFileSync(CFG, JSON.stringify(c, null, 2)); };

function wrangler(args, { input, cwd = CF_DIR, timeout = 240000 } = {}) {
  const cfg = readCfg();
  // Com token de API o wrangler não depende da pasta de login (que ele troca no meio do deploy).
  const tokenEnv = cfg.apiToken ? { CLOUDFLARE_API_TOKEN: cfg.apiToken, ...(cfg.accountId ? { CLOUDFLARE_ACCOUNT_ID: cfg.accountId } : {}) } : {};
  return new Promise((resolve, reject) => {
    // shell:true no Windows porque npx é um .cmd
    const child = execFile('npx', ['--yes', 'wrangler@latest', ...args], { cwd, shell: IS_WIN, windowsHide: true, timeout, maxBuffer: 8 * 1024 * 1024, env: { ...process.env, NO_COLOR: '1', WRANGLER_SEND_METRICS: 'false', ...tokenEnv } },
      (err, stdout, stderr) => (err ? reject(Object.assign(new Error((stderr || stdout || err.message).trim().split('\n').slice(-6).join('\n')), { stdout })) : resolve(stdout)));
    if (input != null) child.stdin.end(input);
  });
}

async function status() {
  const cfg = readCfg();
  let loggedIn = false;
  try { loggedIn = /logged in|associated with|account name/i.test(await wrangler(['whoami'], { timeout: 60000 })); } catch {}
  return { loggedIn, configured: !!(cfg.kvId && cfg.adminToken && cfg.baseUrl), baseUrl: cfg.baseUrl || null };
}

async function setup() {
  const st = await status();
  if (!st.loggedIn) throw new Error('Faça login na Cloudflare antes: npx wrangler login');
  const cfg = readCfg();
  if (!cfg.kvId) {
    let out;
    try { out = await wrangler(['kv', 'namespace', 'create', 'MM_REVIEWS']); }
    catch (e) { out = e.stdout || ''; if (!/id/i.test(out)) throw e; }
    const id = (out.match(/"?id"?\s*[:=]\s*"([a-f0-9]{32})"/i) || out.match(/\b([a-f0-9]{32})\b/) || [])[1];
    if (!id) throw new Error('Não consegui ler o id do KV na resposta do wrangler:\n' + out.slice(-300));
    cfg.kvId = id;
  }
  const toml = path.join(CF_DIR, 'wrangler.toml');
  if (!fs.existsSync(toml)) fs.copyFileSync(path.join(CF_DIR, 'wrangler.example.toml'), toml);
  fs.writeFileSync(toml, fs.readFileSync(toml, 'utf8').replace(/id = "[^"]*"/, `id = "${cfg.kvId}"`));
  cfg.adminToken ||= crypto.randomBytes(24).toString('hex');
  writeCfg(cfg);
  fs.mkdirSync(SITE_DIR, { recursive: true });
  if (!fs.existsSync(path.join(SITE_DIR, 'index.html'))) fs.writeFileSync(path.join(SITE_DIR, 'index.html'), '<!doctype html><meta charset="utf-8"><title>ModelMark</title>');
  try { await wrangler(['pages', 'project', 'create', PROJECT, '--production-branch', 'main']); } catch (e) { if (!/already exists|8000002/i.test(e.message)) throw e; }
  const out = await deploy();
  // O segredo precisa existir depois do projeto, e o deploy seguinte já o enxerga.
  await wrangler(['pages', 'secret', 'put', 'ADMIN_TOKEN', '--project-name', PROJECT], { input: cfg.adminToken });
  return out;
}

async function deploy() {
  const out = await wrangler(['pages', 'deploy', SITE_DIR, '--project-name', PROJECT, '--branch', 'main', '--commit-dirty=true']);
  const url = (out.match(/https:\/\/[a-z0-9-]+\.pages\.dev/g) || []).filter((u) => !/^https:\/\/[a-f0-9]{8}\./.test(u)).pop() || `https://${PROJECT}.pages.dev`;
  const cfg = readCfg(); cfg.baseUrl = url; writeCfg(cfg);
  return { url };
}

// Validade e revogação (valem na hora, pois a função da Cloudflare consulta o KV a cada acesso).
async function setMeta(id, meta) {
  const cfg = readCfg();
  if (!cfg.baseUrl || !cfg.adminToken) throw new Error('Cloudflare ainda não configurada.');
  const r = await fetch(`${cfg.baseUrl}/api/share?token=${cfg.adminToken}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, ...meta }) });
  if (!r.ok) throw new Error(`A Cloudflare respondeu ${r.status} ao atualizar o link.`);
}

module.exports = { status, setup, deploy, setMeta, readCfg, SITE_DIR };
if (require.main === module) {
  const cmd = process.argv[2];
  if (cmd === 'account') { // node cloudflare-publish.js account <id da conta Cloudflare>
    writeCfg({ ...readCfg(), accountId: (process.argv[3] || '').trim() }); console.log('Conta salva em data/cloudflare.json'); process.exit(0);
  }
  if (cmd === 'token') { // node cloudflare-publish.js token <token>
    const t = (process.argv[3] || '').trim();
    if (t.length < 20) { console.error('Uso: node cloudflare-publish.js token <token de API>'); process.exit(1); }
    writeCfg({ ...readCfg(), apiToken: t }); console.log('Token salvo em data/cloudflare.json'); process.exit(0);
  }
  (cmd === 'setup' ? setup() : cmd === 'deploy' ? deploy() : status())
    .then((r) => console.log(r)).catch((e) => { console.error(e.message); process.exit(1); });
}
