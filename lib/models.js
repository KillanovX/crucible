// Normalização e resolução de modelos/esforços por provider.
// No Antigravity (agy), os modelos suportam esforço como sufixo do id (ex.: gemini-4-neon-high),
// mas na interface mostramos apenas o modelo base (Gemini 4 Neon) e o seletor de esforço ao lado,
// seguindo a mesma lógica do Claude Code e do Codex CLI.

const EFFORT_ORDER = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'];
const EFFORT_SUFFIX_RE = /-(minimal|low|medium|high|xhigh|max|ultra)$/i;
const EFFORT_LABEL_RE = /\s*\((minimal|low|medium|high|xhigh|extra\s*high|extra|max|ultra)\)\s*$/i;

function sortEfforts(list) {
  return [...new Set((list || []).map((e) => String(e || '').trim().toLowerCase()).filter(Boolean))].sort((a, b) => {
    const ia = EFFORT_ORDER.indexOf(a);
    const ib = EFFORT_ORDER.indexOf(b);
    if (ia >= 0 && ib >= 0) return ia - ib;
    if (ia >= 0) return -1;
    if (ib >= 0) return 1;
    return a.localeCompare(b);
  });
}

function splitModelEffortSuffix(modelId) {
  const id = String(modelId || '').trim();
  const match = id.match(EFFORT_SUFFIX_RE);
  if (!match) return { base: id, effort: '' };
  return { base: id.slice(0, -match[0].length), effort: match[1].toLowerCase() };
}

function stripEffortFromLabel(label, fallback = '') {
  const cleaned = String(label || '').replace(EFFORT_LABEL_RE, '').trim();
  return cleaned || String(fallback || '').trim();
}

function defaultEffortOf(efforts) {
  const list = Array.isArray(efforts) ? efforts : [];
  for (const preferred of ['medium', 'high', 'low']) {
    if (list.includes(preferred)) return preferred;
  }
  return list[0] || '';
}

// Agrupa modelos retornados por `agy models` (ex.: gemini-4-neon-xhigh, gemini-4-neon-high...)
// em uma única entrada base (gemini-4-neon / "Gemini 4 Neon") com a lista de esforços suportados.
function collapseSuffixedModels(rawList) {
  const byId = new Map();
  const allEfforts = new Set();

  for (const item of rawList || []) {
    const id = String(item?.id || '').trim();
    if (!id) continue;
    const rawLabel = String(item?.label || id).trim();

    // Preserva entradas já normalizadas (idempotência).
    if (Array.isArray(item?.efforts) || typeof item?.effortInModel === 'boolean') {
      const efforts = sortEfforts(item.efforts || []);
      for (const ef of efforts) allEfforts.add(ef);
      const effortInModel = typeof item.effortInModel === 'boolean' ? item.effortInModel : efforts.length > 0;
      const existing = byId.get(id);
      if (!existing) {
        byId.set(id, {
          id,
          label: rawLabel,
          efforts,
          effortInModel,
          hasBare: item.hasBare === true || !effortInModel,
        });
      } else {
        existing.efforts = sortEfforts([...existing.efforts, ...efforts]);
        existing.effortInModel = existing.effortInModel || effortInModel;
        if (item.hasBare === true) existing.hasBare = true;
      }
      continue;
    }

    const { base, effort } = splitModelEffortSuffix(id);
    if (effort && base) {
      const baseLabel = stripEffortFromLabel(rawLabel, base);
      let entry = byId.get(base);
      if (!entry) {
        entry = { id: base, label: baseLabel, efforts: [], effortInModel: true, hasBare: false };
        byId.set(base, entry);
      } else {
        entry.effortInModel = true;
        if (!entry.label || entry.label === entry.id) entry.label = baseLabel;
      }
      if (!entry.efforts.includes(effort)) entry.efforts.push(effort);
      allEfforts.add(effort);
    } else {
      let entry = byId.get(id);
      if (!entry) {
        entry = { id, label: rawLabel, efforts: [], effortInModel: false, hasBare: true };
        byId.set(id, entry);
      } else {
        entry.hasBare = true;
        if (rawLabel) entry.label = rawLabel;
      }
    }
  }

  const models = [...byId.values()].map((entry) => {
    const efforts = sortEfforts(entry.efforts);
    if (entry.effortInModel) {
      return {
        id: entry.id,
        label: entry.label,
        efforts,
        effortInModel: true,
        ...(entry.hasBare ? { hasBare: true } : {}),
      };
    }
    return {
      id: entry.id,
      label: entry.label,
      efforts: [],
      effortInModel: false,
    };
  });

  return { models, efforts: sortEfforts([...allEfforts]) };
}

// Normaliza (model, effort) ao criar instâncias/presets:
// - Se um preset legado vier com "gemini-4-neon-high" e effort "", separa em model="gemini-4-neon" e effort="high".
// - Se o modelo explicitamente não aceita esforço (ex.: Orchestrator), limpa effort.
function normalizeModelEffort(provider, rawModel, rawEffort) {
  const model = String(rawModel || '').trim();
  const effort = String(rawEffort || '').trim().toLowerCase();
  if (!provider?.effortInModel || !model) return { model, effort };

  const models = Array.isArray(provider.models) ? provider.models : [];
  const exact = models.find((m) => m.id === model);
  if (exact) {
    return { model: exact.id, effort: exact.effortInModel === false ? '' : effort };
  }

  const { base, effort: suffix } = splitModelEffortSuffix(model);
  if (suffix && base) {
    const baseModel = models.find((m) => m.id === base && m.effortInModel !== false);
    if (baseModel) {
      return { model: baseModel.id, effort: effort || suffix };
    }
    if (effort) return { model: base, effort };
  }

  return { model, effort };
}

// Resolve o id final do modelo a ser passado na linha de comando do CLI.
// Para providers com effortInModel (agy), combina base + effort (ex.: gemini-4-neon + high -> gemini-4-neon-high).
function resolveModelForCli(provider, rawModel, rawEffort) {
  const model = String(rawModel || '').trim();
  const effort = String(rawEffort || '').trim().toLowerCase();
  if (!model) return '';
  if (!provider?.effortInModel) return model;

  const models = Array.isArray(provider.models) ? provider.models : [];
  const { base, effort: suffix } = splitModelEffortSuffix(model);
  const found = models.find((m) => m.id === model) || (suffix && base ? models.find((m) => m.id === base) : null);

  if (found) {
    if (found.effortInModel === false) return found.id;
    const eff = effort || suffix || (!found.hasBare ? defaultEffortOf(found.efforts) : '');
    return eff ? `${found.id}-${eff}` : found.id;
  }

  const eff = effort || suffix;
  return eff && base ? `${base}-${eff}` : model;
}

module.exports = {
  EFFORT_ORDER,
  EFFORT_SUFFIX_RE,
  EFFORT_LABEL_RE,
  sortEfforts,
  splitModelEffortSuffix,
  stripEffortFromLabel,
  defaultEffortOf,
  collapseSuffixedModels,
  normalizeModelEffort,
  resolveModelForCli,
};
