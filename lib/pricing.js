// Preços por 1M tokens: pricing.json (com vigência por data) por cima dos preços sincronizados do OpenRouter, e estimativa de custo.
const fs = require('fs');
const path = require('path');
const { readJson } = require('./util');

const DEFAULT_ROOT = path.resolve(__dirname, '..');
const PRICING_TTL_MS = 24 * 60 * 60 * 1000;

let cfg = {
  rootDir: DEFAULT_ROOT,
  store: null,
  cacheFile: path.join(DEFAULT_ROOT, 'data', 'pricing-sync.json'),
};

let remotePricing = loadInitialCache();
let providerPricing = {};
let pricingSyncPromise = null;

const FREE_MODEL_RE = /(?:^|[-/:])free(?:$|:|#)/i;

function loadInitialCache() {
  if (cfg.store) {
    try {
      const c = cfg.store.getPricingCache();
      if (c && typeof c === 'object') return c;
    } catch {}
  }
  try { return readJson(cfg.cacheFile); } catch {}
  return { syncedAt: null, source: 'openrouter', models: {} };
}

function configurePricing({ rootDir, store, cacheFile } = {}) {
  cfg = {
    rootDir: rootDir ? path.resolve(rootDir) : cfg.rootDir,
    store: store !== undefined ? store : cfg.store,
    cacheFile: cacheFile ? path.resolve(cacheFile) : (rootDir ? path.join(path.resolve(rootDir), 'data', 'pricing-sync.json') : cfg.cacheFile),
  };
  remotePricing = loadInitialCache();
  providerPricing = {};
}

function setProviderPricing(provider, entries) {
  if (!provider) return;
  const models = {};
  for (const item of entries || []) {
    const id = String(item?.id || '').trim();
    const c = item?.cost;
    if (!id || !c || typeof c !== 'object') continue;
    const input = Number(c.input);
    const output = Number(c.output);
    if (!Number.isFinite(input) || !Number.isFinite(output) || input < 0 || output < 0) continue;
    // Provedores por assinatura/OAuth no OpenCode costumam declarar custo 0/0; só registra 0/0 se o modelo for explicitamente free.
    if (input === 0 && output === 0 && !FREE_MODEL_RE.test(id)) continue;
    const cacheRead = c.cacheRead != null && Number.isFinite(Number(c.cacheRead)) && Number(c.cacheRead) >= 0 ? Number(c.cacheRead) : null;
    const cacheWrite = c.cacheWrite != null && Number.isFinite(Number(c.cacheWrite)) && Number(c.cacheWrite) >= 0 ? Number(c.cacheWrite) : null;
    const entry = {
      input,
      output,
      ...(cacheRead != null ? { cacheRead } : {}),
      ...(cacheWrite != null ? { cacheWrite } : {}),
      _fonte: `catálogo do CLI (${provider})`,
    };
    const cleanId = id.replace(/#[a-z0-9._-]+$/i, '');
    models[cleanId] = entry;
    const bare = cleanId.replace(/^[^/]+\//, '');
    if (bare && bare !== cleanId && !models[bare]) models[bare] = entry;
  }
  providerPricing[provider] = models;
}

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
    if (cfg.store) {
      cfg.store.setPricingCache(next);
    } else {
      fs.mkdirSync(path.dirname(cfg.cacheFile), { recursive: true });
      const tmp = `${cfg.cacheFile}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(next));
      fs.renameSync(tmp, cfg.cacheFile);
    }
    remotePricing = next;
    return { ok: true, cached: false, syncedAt: next.syncedAt, count: Object.keys(models).length };
  })();
  try { return await pricingSyncPromise; } finally { pricingSyncPromise = null; }
}

function loadPricing() {
  let local = { models: {} };
  try { local = readJson(path.join(cfg.rootDir, 'pricing.json')); } catch {}
  const merged = { ...(remotePricing.models || {}) };
  for (const provModels of Object.values(providerPricing)) {
    for (const [k, v] of Object.entries(provModels || {})) {
      if (v != null && (k.includes('/') || !(k in merged))) merged[k] = v;
    }
  }
  for (const [k, v] of Object.entries(local.models || {})) {
    if (v != null || !(k in merged)) merged[k] = v;
  }
  return {
    ...local,
    models: merged,
    sync: { syncedAt: remotePricing.syncedAt || null, source: remotePricing.source || 'openrouter', count: Object.keys(remotePricing.models || {}).length },
  };
}

function modelPricingCandidates(modelId) {
  const raw = String(modelId || '').trim();
  if (!raw) return [];
  const out = [];
  const add = (s) => {
    const v = String(s || '').trim();
    if (v && !out.includes(v)) out.push(v);
  };
  const noHash = raw.replace(/#[a-z0-9._-]+$/i, '');
  const noFirstPrefix = noHash.replace(/^[^/]+\//, '');
  const leaf = noHash.includes('/') ? noHash.split('/').pop() : noHash;

  const expand = (s) => {
    if (!s) return;
    add(s);
    const noVer = s.replace(/@[0-9a-z._-]+$/i, '').replace(/-\d{8}$/, '');
    add(noVer);
    const noEffort = noVer.replace(/-(minimal|low|medium|high|xhigh|max)$/i, '');
    add(noEffort);
    add(noEffort.replace(/\./g, '-'));
    add(noEffort.replace(/(\d)-(\d)/g, '$1.$2'));
  };

  add(raw);
  expand(noHash);
  expand(noFirstPrefix);
  expand(leaf);
  for (const c of [...out]) add(c.toLowerCase());
  return out;
}

function priceFor(pricing, modelId, when = new Date()) {
  if (!modelId) return null;
  const m = pricing.models || {};
  let entry = null;
  for (const key of modelPricingCandidates(modelId)) {
    if (m[key] != null) { entry = m[key]; break; }
  }
  if (!entry) {
    if (FREE_MODEL_RE.test(String(modelId))) return { input: 0, output: 0, cacheRead: 0, _fonte: 'modelo gratuito' };
    return null;
  }
  if (!Array.isArray(entry.changes)) return entry;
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
  const cw5 = p.cacheWrite ?? (p.input * m5);
  return ((u.input || 0) * p.input + (u.cacheRead || 0) * cr + (u.cacheWrite5m || 0) * cw5 + (u.cacheWrite1h || 0) * p.input * m1 + ((u.output || 0) + (u.thinking || 0)) * p.output) / 1e6;
}

module.exports = { loadPricing, priceFor, estimateCost, refreshRemotePricing, configurePricing, setProviderPricing };
