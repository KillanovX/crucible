// Preços por 1M tokens (pricing.json), com vigência por data e estimativa de custo a partir do uso.
const path = require('path');
const { readJson } = require('./util');
const ROOT = path.resolve(__dirname, '..');

function loadPricing() { try { return readJson(path.join(ROOT, 'pricing.json')); } catch { return { models: {} }; } }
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

module.exports = { loadPricing, priceFor, estimateCost };
