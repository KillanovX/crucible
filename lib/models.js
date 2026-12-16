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

const OPENCODE_VARIANT_RE = /^(.+?)#([a-z0-9._-]+)$/i;

const OPENCODE_PROVIDER_LABELS = {
  opencode: 'OpenCode',
  'opencode-go': 'OpenCode Go',
  anthropic: 'Anthropic',
  openai: 'OpenAI',
  google: 'Google',
  deepseek: 'DeepSeek',
  openrouter: 'OpenRouter',
  xai: 'xAI',
  mistral: 'Mistral',
  groq: 'Groq',
  together: 'Together',
  togetherai: 'Together',
  fireworks: 'Fireworks',
  'fireworks-ai': 'Fireworks',
  bedrock: 'Bedrock',
  'amazon-bedrock': 'Bedrock',
  vertex: 'Vertex',
  'google-vertex': 'Vertex',
  'github-copilot': 'Copilot',
  ollama: 'Ollama',
  'ollama-cloud': 'Ollama Cloud',
  lmstudio: 'LM Studio',
  moonshot: 'Moonshot',
  moonshotai: 'Moonshot',
  zhipu: 'Z.AI',
  zai: 'Z.AI',
  minimax: 'MiniMax',
  nvidia: 'NVIDIA',
  perplexity: 'Perplexity',
  cerebras: 'Cerebras',
  cohere: 'Cohere',
  azure: 'Azure',
};

const MODEL_TOKEN_CASING = {
  deepseek: 'DeepSeek',
  gpt: 'GPT',
  oss: 'OSS',
  glm: 'GLM',
  qwen: 'Qwen',
  kimi: 'Kimi',
  minimax: 'MiniMax',
  mimo: 'MiMo',
  grok: 'Grok',
  llama: 'Llama',
  mistral: 'Mistral',
  codestral: 'Codestral',
  devstral: 'Devstral',
  mixtral: 'Mixtral',
  claude: 'Claude',
  gemini: 'Gemini',
  nemotron: 'Nemotron',
  openrouter: 'OpenRouter',
  opencode: 'OpenCode',
  openai: 'OpenAI',
  xai: 'xAI',
  ai: 'AI',
  r1: 'R1',
  v1: 'V1',
  v2: 'V2',
  v3: 'V3',
  v4: 'V4',
  vl: 'VL',
  moe: 'MoE',
  it: 'IT',
  fp8: 'FP8',
  bf16: 'BF16',
  chat: 'Chat',
  coder: 'Coder',
  codex: 'Codex',
  flash: 'Flash',
  pro: 'Pro',
  lite: 'Lite',
  mini: 'Mini',
  nano: 'Nano',
  turbo: 'Turbo',
  max: 'Max',
  plus: 'Plus',
  ultra: 'Ultra',
  free: 'Free',
  fast: 'Fast',
  thinking: 'Thinking',
  preview: 'Preview',
  instruct: 'Instruct',
  reasoning: 'Reasoning',
  lightning: 'Lightning',
  sonnet: 'Sonnet',
  opus: 'Opus',
  haiku: 'Haiku',
  fable: 'Fable',
  neon: 'Neon',
  carbon: 'Carbon',
  argon: 'Argon',
  hydrogen: 'Hydrogen',
  astra: 'Astra',
  sol: 'Sol',
  luna: 'Luna',
  terra: 'Terra',
  scout: 'Scout',
  maverick: 'Maverick',
  distill: 'Distill',
  exp: 'Exp',
};

function splitOpenCodeVariant(modelId) {
  const id = String(modelId || '').trim();
  const match = id.match(OPENCODE_VARIANT_RE);
  if (!match) return { base: id, effort: '' };
  return { base: match[1].trim(), effort: match[2].trim().toLowerCase() };
}

function formatOpenCodeProviderName(providerSlug) {
  const raw = String(providerSlug || '').trim();
  if (!raw) return '';
  const low = raw.toLowerCase();
  if (OPENCODE_PROVIDER_LABELS[low]) return OPENCODE_PROVIDER_LABELS[low];
  return raw
    .split(/[-_.]+/)
    .filter(Boolean)
    .map((part) => MODEL_TOKEN_CASING[part.toLowerCase()] || (part[0].toUpperCase() + part.slice(1)))
    .join(' ');
}

function formatModelToken(token) {
  const raw = String(token || '').trim();
  if (!raw) return '';
  const low = raw.toLowerCase();
  if (MODEL_TOKEN_CASING[low]) return MODEL_TOKEN_CASING[low];
  // Modelos o1, o3, o4 (mantém o 'o' minúsculo como padrão da OpenAI)
  if (/^o\d+[a-z]?$/i.test(raw)) return low;
  // Versões como v4.1, m2.5, k2.5, k3, r1
  if (/^[vmkr]\d+(?:\.\d+)*$/i.test(raw)) return raw[0].toUpperCase() + raw.slice(1);
  // Nomes colados com versão como qwen3.5, llama3.3, glm4.5
  const brandVer = raw.match(/^([a-z]+)(\d+(?:\.\d+)*)$/i);
  if (brandVer) {
    const head = MODEL_TOKEN_CASING[brandVer[1].toLowerCase()] || (brandVer[1][0].toUpperCase() + brandVer[1].slice(1));
    return `${head} ${brandVer[2]}`;
  }
  // Tamanhos de parâmetros como 70b, 120b, 32b, a3b, 4o
  if (/^\d+(?:\.\d+)?[bm]$/i.test(raw)) return raw.toUpperCase();
  if (/^a\d+(?:\.\d+)?b$/i.test(raw)) return raw.toUpperCase();
  if (/^\d+o$/i.test(raw)) return low;
  // Números puros ou versões numéricas
  if (/^\d+(?:\.\d+)*$/.test(raw)) return raw;
  return raw[0].toUpperCase() + raw.slice(1);
}

// Formata um slug de modelo (ex.: "deepseek-v4.1-flash-free", "claude-sonnet-5-5", "gpt-6-luna")
// para um rótulo legível no padrão do Crucible ("DeepSeek V4.1 Flash Free", "Claude Sonnet 5.5", "GPT-6 Luna").
function formatOpenCodeModelSlug(rawSlug) {
  let slug = String(rawSlug || '').trim();
  if (!slug) return '';
  // Remove sufixo :free/:beta preservando a indicação como token legível.
  let tag = '';
  const colonIdx = slug.indexOf(':');
  if (colonIdx > 0) {
    tag = slug.slice(colonIdx + 1).trim();
    slug = slug.slice(0, colonIdx);
  }
  // Normaliza versões separadas por hífen em modelos Claude (ex.: claude-opus-5-5 -> claude-opus-5.5, claude-3-7-sonnet -> claude-3.7-sonnet)
  if (/^claude-/i.test(slug)) {
    slug = slug.replace(/(^|-)(\d)-(\d)(?=-|$)/g, '$1$2.$3');
  }
  const rawTokens = slug.split(/[-_]+/).filter(Boolean);
  const formatted = [];
  for (let i = 0; i < rawTokens.length; i++) {
    const tok = rawTokens[i];
    const low = tok.toLowerCase();
    // Mantém "GPT-6", "GPT-6.3", "GPT-4o", "GPT-OSS" hifenizados como nos demais providers do Crucible.
    if (low === 'gpt' && i + 1 < rawTokens.length) {
      const next = rawTokens[i + 1];
      if (/^(\d+(?:\.\d+)?o?|oss)$/i.test(next)) {
        formatted.push(`GPT-${formatModelToken(next)}`);
        i++;
        continue;
      }
    }
    formatted.push(formatModelToken(tok));
  }
  if (tag) {
    const cleanTag = formatModelToken(tag);
    if (cleanTag && !formatted.some((x) => x.toLowerCase() === cleanTag.toLowerCase())) {
      formatted.push(cleanTag);
    }
  }
  return formatted.join(' ').replace(/\s+/g, ' ').trim();
}

function looksLikeRawModelId(label, id) {
  const lbl = String(label || '').trim();
  if (!lbl) return true;
  if (lbl === id) return true;
  if (/^[a-z0-9._-]+\/[a-z0-9._:@#/-]+$/i.test(lbl)) return true;
  if (/^[a-z0-9._-]+(?:-[a-z0-9._]+)+$/.test(lbl) && !/\s/.test(lbl)) return true;
  return false;
}

function formatOpenCodeModelLabel(rawId, explicitName = '') {
  const { base } = splitOpenCodeVariant(rawId);
  if (!base) return '';
  const cleanedExplicit = stripEffortFromLabel(explicitName, '');
  if (cleanedExplicit && !looksLikeRawModelId(cleanedExplicit, base)) {
    return cleanedExplicit;
  }
  const slashParts = base.split('/').filter(Boolean);
  const modelSlug = slashParts.length ? slashParts[slashParts.length - 1] : base;
  return formatOpenCodeModelSlug(modelSlug) || base;
}

function extractOpenCodeModelCost(meta) {
  const c = meta?.cost;
  if (!c || typeof c !== 'object') return null;
  const num = (v) => {
    if (v == null || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? n : null;
  };
  const input = num(c.input);
  const output = num(c.output);
  if (input == null || output == null) return null;
  const cacheRead = num(c.cache?.read ?? c.cache_read ?? c.cacheRead);
  const cacheWrite = num(c.cache?.write ?? c.cache_write ?? c.cacheWrite);
  return {
    input,
    output,
    ...(cacheRead != null ? { cacheRead } : {}),
    ...(cacheWrite != null ? { cacheWrite } : {}),
  };
}

// Lê a saída de `opencode models --verbose` (blocos "provider/model\n{ ...json... }"),
// `opencode models` simples (uma linha "provider/model" por modelo) ou JSON de API.
function parseOpenCodeModelsOutput(stdout) {
  const text = String(stdout || '').trim();
  if (!text) return [];
  const out = [];
  const seen = new Set();
  const pushEntry = (id, label = '', efforts = [], cost = null) => {
    const cleanId = String(id || '').trim();
    if (!cleanId || !/^[a-z0-9._-]+\/[a-z0-9._:@#/-]+$/i.test(cleanId) || seen.has(cleanId)) return;
    seen.add(cleanId);
    out.push({
      id: cleanId,
      label: String(label || '').trim(),
      efforts: sortEfforts(efforts),
      ...(cost ? { cost } : {}),
    });
  };

  // Suporta resposta JSON completa (ex.: API v2 do OpenCode).
  if (text.startsWith('{') || text.startsWith('[')) {
    try {
      const parsed = JSON.parse(text);
      const list = Array.isArray(parsed)
        ? parsed
        : (Array.isArray(parsed?.models) ? parsed.models : Array.isArray(parsed?.data) ? parsed.data : null);
      if (list) {
        for (const item of list) {
          if (!item) continue;
          if (typeof item === 'string') { pushEntry(item); continue; }
          const rawId = item.id && item.providerID && !String(item.id).includes('/')
            ? `${item.providerID}/${item.id}`
            : (item.fullId || item.id || '');
          const variants = item.variants && typeof item.variants === 'object' ? Object.keys(item.variants) : [];
          pushEntry(rawId, item.name || item.label || '', variants, extractOpenCodeModelCost(item));
        }
        if (out.length) return out;
      }
    } catch {}
  }

  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    // Formato tabular "provider/model\tNome legível"
    const tabMatch = line.match(/^([a-z0-9._-]+\/[a-z0-9._:@#/-]+)\t+(.+)$/i);
    if (tabMatch) {
      pushEntry(tabMatch[1], tabMatch[2].trim());
      continue;
    }

    // Linha com apenas "provider/model" (possivelmente seguida de bloco JSON no --verbose)
    if (!/^[a-z0-9._-]+\/[a-z0-9._:@#/-]+$/i.test(line)) continue;
    const id = line;
    let label = '';
    let efforts = [];
    let cost = null;

    let j = i + 1;
    while (j < lines.length && !lines[j].trim()) j++;
    if (j < lines.length && lines[j].trim().startsWith('{')) {
      let depth = 0;
      let inStr = false;
      let escaped = false;
      const buf = [];
      let endIdx = -1;
      for (let k = j; k < lines.length; k++) {
        const cur = lines[k];
        buf.push(cur);
        for (let c = 0; c < cur.length; c++) {
          const ch = cur[c];
          if (inStr) {
            if (escaped) escaped = false;
            else if (ch === '\\') escaped = true;
            else if (ch === '"') inStr = false;
          } else {
            if (ch === '"') inStr = true;
            else if (ch === '{') depth++;
            else if (ch === '}') depth--;
          }
        }
        if (depth === 0) { endIdx = k; break; }
      }
      if (endIdx >= j) {
        try {
          const meta = JSON.parse(buf.join('\n'));
          if (typeof meta?.name === 'string') label = meta.name.trim();
          if (meta?.variants && typeof meta.variants === 'object') {
            efforts = Object.keys(meta.variants);
          }
          cost = extractOpenCodeModelCost(meta);
        } catch {}
        i = endIdx;
      }
    }
    pushEntry(id, label, efforts, cost);
  }

  return out;
}

// Normaliza e padroniza os modelos descobertos no OpenCode:
// - Gera rótulos limpos e legíveis ("opencode/deepseek-v4.1-flash-free" -> "DeepSeek V4.1 Flash Free").
// - Agrupa variantes explícitas `#effort` (ex.: openai/gpt-6.1-sol#high) em um único modelo base com `efforts`.
// - Agrupa variantes com sufixo `-effort` no mesmo provedor somente quando há irmãos de esforço (evita alterar modelos como qwen-max).
// - Desambigua rótulos repetidos entre sub-provedores diferentes com "(Provedor)".
function normalizeOpenCodeModels(rawList) {
  const normalizedInput = [];
  for (const item of rawList || []) {
    const rawId = String(typeof item === 'string' ? item : (item?.id || '')).trim();
    if (!rawId) continue;
    const { base, effort: hashEffort } = splitOpenCodeVariant(rawId);
    if (!base) continue;
    normalizedInput.push({
      id: base,
      rawLabel: typeof item === 'string' ? '' : String(item?.label || '').trim(),
      efforts: sortEfforts([
        ...((typeof item === 'object' && Array.isArray(item?.efforts)) ? item.efforts : []),
        ...(hashEffort ? [hashEffort] : []),
      ]),
      explicitEffortInModel: typeof item === 'object' && typeof item?.effortInModel === 'boolean' ? item.effortInModel : null,
    });
  }

  // Detecta grupos com sufixo -effort (ex.: google/gemini-4-neon-low + google/gemini-4-neon-high)
  // apenas quando existem 2+ variantes de esforço para o mesmo id base ou quando o id base também existe.
  const bareIds = new Set(normalizedInput.map((x) => x.id));
  const suffixGroups = new Map();
  for (const item of normalizedInput) {
    const { base, effort } = splitModelEffortSuffix(item.id);
    if (!effort || !base || !base.includes('/')) continue;
    if (!suffixGroups.has(base)) suffixGroups.set(base, new Set());
    suffixGroups.get(base).add(effort);
  }
  const collapsibleBases = new Set();
  for (const [base, effSet] of suffixGroups.entries()) {
    if (effSet.size >= 2 || bareIds.has(base)) collapsibleBases.add(base);
  }

  const byId = new Map();
  const allEfforts = new Set();

  for (const item of normalizedInput) {
    const { base: suffixBase, effort: suffixEffort } = splitModelEffortSuffix(item.id);
    const shouldCollapseSuffix = !!(suffixEffort && suffixBase && collapsibleBases.has(suffixBase));
    const targetId = shouldCollapseSuffix ? suffixBase : item.id;
    const baseLabel = formatOpenCodeModelLabel(targetId, item.rawLabel);

    let entry = byId.get(targetId);
    if (!entry) {
      entry = {
        id: targetId,
        label: baseLabel,
        efforts: [],
        effortInModel: item.explicitEffortInModel === true || shouldCollapseSuffix,
        hasBare: !shouldCollapseSuffix,
      };
      byId.set(targetId, entry);
    } else {
      if (item.rawLabel && !looksLikeRawModelId(item.rawLabel, targetId)) {
        entry.label = stripEffortFromLabel(item.rawLabel, entry.label);
      }
      if (shouldCollapseSuffix) entry.effortInModel = true;
      else entry.hasBare = true;
    }

    const mergedEfforts = sortEfforts([
      ...entry.efforts,
      ...item.efforts,
      ...(shouldCollapseSuffix ? [suffixEffort] : []),
    ]);
    entry.efforts = mergedEfforts;
    for (const ef of mergedEfforts) allEfforts.add(ef);
  }

  const entries = [...byId.values()];
  // Desambigua rótulos idênticos vindos de sub-provedores diferentes (ex.: opencode/ vs deepseek/ vs openrouter/).
  const labelCounts = new Map();
  for (const entry of entries) {
    const key = entry.label.toLowerCase();
    labelCounts.set(key, (labelCounts.get(key) || 0) + 1);
  }

  const models = entries.map((entry) => {
    let label = entry.label;
    if ((labelCounts.get(label.toLowerCase()) || 0) > 1 && entry.id.includes('/')) {
      const provSlug = entry.id.split('/')[0];
      const provName = formatOpenCodeProviderName(provSlug);
      if (provName) label = `${label} (${provName})`;
    }
    return {
      id: entry.id,
      label,
      efforts: entry.efforts,
      ...(entry.effortInModel ? { effortInModel: true, ...(entry.hasBare ? { hasBare: true } : {}) } : {}),
    };
  });

  return { models, efforts: sortEfforts([...allEfforts]) };
}

// Normaliza (model, effort) ao criar instâncias/presets:
// - Se um preset legado do agy vier com "gemini-4-neon-high" e effort "", separa em model="gemini-4-neon" e effort="high".
// - Se um modelo do OpenCode vier com "#variant" (ex.: "openai/gpt-6.1-sol#high"), separa em model + effort.
// - Se o modelo explicitamente não aceita esforço (ex.: Orchestrator), limpa effort.
function normalizeModelEffort(provider, rawModel, rawEffort) {
  let model = String(rawModel || '').trim();
  let effort = String(rawEffort || '').trim().toLowerCase();
  if (!model) return { model, effort };

  const isOpenCodeVariant = model.includes('#') && (provider?.parser === 'opencode-json' || (provider?.effortArgs || []).includes('--variant'));
  if (isOpenCodeVariant) {
    const split = splitOpenCodeVariant(model);
    if (split.effort && split.base) {
      model = split.base;
      effort = effort || split.effort;
    }
  }

  const models = Array.isArray(provider?.models) ? provider.models : [];
  const exact = models.find((m) => m.id === model);
  const usesEffortInModel = !!provider?.effortInModel || exact?.effortInModel === true;
  if (!usesEffortInModel) {
    // Ainda checa se model é um id legado com sufixo cujo modelo base no catálogo usa effortInModel (ex.: OpenCode agrupado).
    const { base, effort: suffix } = splitModelEffortSuffix(model);
    if (suffix && base) {
      const baseModel = models.find((m) => m.id === base && m.effortInModel === true);
      if (baseModel) return { model: baseModel.id, effort: effort || suffix };
    }
    return { model, effort };
  }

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
// Para providers/modelos com effortInModel (agy ou variantes agrupadas), combina base + effort (ex.: gemini-4-neon + high -> gemini-4-neon-high).
function resolveModelForCli(provider, rawModel, rawEffort) {
  let model = String(rawModel || '').trim();
  let effort = String(rawEffort || '').trim().toLowerCase();
  if (!model) return '';

  if (model.includes('#') && (provider?.parser === 'opencode-json' || (provider?.effortArgs || []).includes('--variant'))) {
    const split = splitOpenCodeVariant(model);
    if (split.base) {
      model = split.base;
      effort = effort || split.effort;
    }
  }

  const models = Array.isArray(provider?.models) ? provider.models : [];
  const { base, effort: suffix } = splitModelEffortSuffix(model);
  const found = models.find((m) => m.id === model) || (suffix && base ? models.find((m) => m.id === base) : null);
  const usesEffortInModel = found ? (typeof found.effortInModel === 'boolean' ? found.effortInModel : !!provider?.effortInModel) : !!provider?.effortInModel;

  if (!usesEffortInModel) return model;

  if (found) {
    if (found.effortInModel === false) return found.id;
    const eff = effort || suffix || (!found.hasBare ? defaultEffortOf(found.efforts) : '');
    return eff ? `${found.id}-${eff}` : found.id;
  }

  const eff = effort || suffix;
  return eff && base ? `${base}-${eff}` : model;
}

// Resolve o rótulo legível de um modelo (usado ao criar instâncias e para formatar ids crus do OpenCode).
function resolveModelLabel(provider, providerKey, modelId) {
  const id = String(modelId || '').trim();
  if (!id) return 'default';
  const found = (provider?.models || []).find((m) => m.id === id);
  if (found?.label) return found.label;
  if (providerKey === 'opencode' || provider?.parser === 'opencode-json') {
    return formatOpenCodeModelLabel(id) || id;
  }
  return id;
}

module.exports = {
  EFFORT_ORDER,
  EFFORT_SUFFIX_RE,
  EFFORT_LABEL_RE,
  OPENCODE_VARIANT_RE,
  sortEfforts,
  splitModelEffortSuffix,
  splitOpenCodeVariant,
  stripEffortFromLabel,
  defaultEffortOf,
  collapseSuffixedModels,
  formatOpenCodeProviderName,
  formatOpenCodeModelSlug,
  formatOpenCodeModelLabel,
  parseOpenCodeModelsOutput,
  normalizeOpenCodeModels,
  normalizeModelEffort,
  resolveModelForCli,
  resolveModelLabel,
};
