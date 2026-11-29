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
let pricingSyncPromise = null;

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
  return {
    ...local,
    models: { ...(remotePricing.models || {}), ...(local.models || {}) },
    sync: { syncedAt: remotePricing.syncedAt || null, source: remotePricing.source || 'openrouter', count: Object.keys(remotePricing.models || {}).length },
  };
}

function priceFor(pricing, modelId, when = new Date()) {
  if (!modelId) return null;
  const m = pricing.models || {};
  // "anthropic/claude-sonnet-5-5" (OpenCode) usa o preço do id sem o prefixo do provedor.
  const bare = modelId.replace(/^[^/]+\//, '');
  const base = bare.replace(/-(minimal|low|medium|high|xhigh|max)$/, '');
  const entry = m[modelId] !== undefined ? m[modelId] : m[bare] !== undefined ? m[bare] : m[base] ?? null;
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

module.exports = { loadPricing, priceFor, estimateCost, refreshRemotePricing, configurePricing };
