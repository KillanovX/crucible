// Importador manual, somente-leitura e idempotente de dados do formato legado (runs/, suites/, data/) para SQLite + dataDir.
const fs = require('fs');
const path = require('path');
const { validId, itemIdOk, FOLDER_ID, FOLDER_NAME_MAX } = require('./store');

function safeReadJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

function dirSize(dir) {
  if (!dir || !fs.existsSync(dir)) return 0;
  let total = 0;
  const walk = (d) => {
    let entries;
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.isFile()) { try { total += fs.statSync(full).size; } catch {} }
    }
  };
  walk(dir);
  return total;
}

function copyDirFiltered(src, dst, skipTopNames = null) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dst, { recursive: true });
  fs.cpSync(src, dst, {
    recursive: true,
    force: false,
    errorOnExist: false,
    filter: (s) => {
      if (!skipTopNames) return true;
      const rel = path.relative(src, s);
      if (!rel) return true;
      const top = rel.split(path.sep)[0];
      return !skipTopNames.has(top);
    },
  });
}

function migrateLegacyDir({
  sourceDir,
  store,
  dataDir,
  workspacesDir,
  logsDir = null,
  verifyDir,
  secretStore = null,
  isDesktop = false,
}) {
  const srcRoot = path.resolve(String(sourceDir || ''));
  if (!srcRoot || !fs.existsSync(srcRoot) || !fs.statSync(srcRoot).isDirectory()) {
    throw Object.assign(new Error('Pasta de origem não encontrada.'), { status: 400 });
  }
  if (path.resolve(dataDir) === srcRoot) {
    throw Object.assign(new Error('Escolha uma pasta diferente da pasta de dados ativa.'), { status: 400 });
  }

  const imported = { runs: 0, suites: 0, folders: 0, quotaEntries: 0, pricingEntries: 0, cloudflare: false };
  const skipped = { runs: 0, suites: 0, folders: 0, quotaEntries: 0 };
  const errors = [];

  // Suporta apontar para a raiz antiga (que contém runs/, suites/, data/) ou diretamente para uma subpasta runs/ ou data/.
  const legacyRunsDir = fs.existsSync(path.join(srcRoot, 'runs')) ? path.join(srcRoot, 'runs') : srcRoot;
  const legacySuitesDir = path.join(srcRoot, 'suites');
  const legacyDataDir = fs.existsSync(path.join(srcRoot, 'data')) ? path.join(srcRoot, 'data') : srcRoot;

  // 1. Suítes primeiro (runs referenciam suite_id)
  if (fs.existsSync(legacySuitesDir)) {
    let files = [];
    try { files = fs.readdirSync(legacySuitesDir).filter((f) => f.endsWith('.json')); } catch {}
    for (const f of files) {
      const id = f.slice(0, -5);
      if (!validId(id)) continue;
      if (store.hasSuite(id)) { skipped.suites++; continue; }
      const s = safeReadJson(path.join(legacySuitesDir, f));
      if (!s || s.id !== id) { errors.push(`suíte inválida: ${f}`); continue; }
      try {
        store.saveSuite(s);
        imported.suites++;
      } catch (e) { errors.push(`suíte ${id}: ${e.message}`); }
    }
  }

  // 2. Benchmarks (runs/*/run.json)
  if (fs.existsSync(legacyRunsDir)) {
    let entries = [];
    try { entries = fs.readdirSync(legacyRunsDir, { withFileTypes: true }); } catch {}
    for (const ent of entries) {
      if (!ent.isDirectory() || !validId(ent.name)) continue;
      const runId = ent.name;
      const srcRunDir = path.join(legacyRunsDir, runId);
      const rf = path.join(srcRunDir, 'run.json');
      if (!fs.existsSync(rf)) continue;
      if (store.hasRun(runId)) { skipped.runs++; continue; }
      const r = safeReadJson(rf);
      if (!r || r.id !== runId) { errors.push(`run inválido: ${runId}`); continue; }

      try {
        const dstRunWs = path.join(workspacesDir, runId);
        const dstRunLogs = logsDir ? path.join(logsDir, runId) : path.join(dstRunWs, 'logs');
        if (!r.workspacePurged) {
          copyDirFiltered(srcRunDir, dstRunWs, new Set(['run.json', 'logs']));
          const srcLogs = path.join(srcRunDir, 'logs');
          if (fs.existsSync(srcLogs)) copyDirFiltered(srcLogs, dstRunLogs);
          r.workspaceBytes = dirSize(dstRunWs) + (logsDir ? dirSize(dstRunLogs) : 0);
        }
        store.saveRun(r);
        imported.runs++;
      } catch (e) {
        errors.push(`run ${runId}: ${e.message}`);
      }
    }
  }

  // 3. Pastas (data/folders.json)
  const foldersFile = path.join(legacyDataDir, 'folders.json');
  if (fs.existsSync(foldersFile)) {
    const raw = safeReadJson(foldersFile);
    const list = Array.isArray(raw?.folders) ? [...raw.folders].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)) : [];
    const existingFolders = store.listFolders();
    const byName = new Map(existingFolders.map((f) => [f.name.toLowerCase(), f]));
    const byId = new Map(existingFolders.map((f) => [f.id, f]));

    for (const f of list) {
      if (!f || typeof f.name !== 'string') continue;
      const cleanName = f.name.replace(/\s+/g, ' ').trim().slice(0, FOLDER_NAME_MAX);
      if (!cleanName) continue;
      let targetFolder = (FOLDER_ID.test(String(f.id || '')) && byId.get(f.id)) || byName.get(cleanName.toLowerCase()) || null;
      if (targetFolder) {
        skipped.folders++;
      } else {
        try {
          targetFolder = store.createFolder(cleanName, FOLDER_ID.test(String(f.id || '')) ? f.id : null, f.createdAt || null);
          byName.set(targetFolder.name.toLowerCase(), targetFolder);
          byId.set(targetFolder.id, targetFolder);
          imported.folders++;
        } catch (e) {
          errors.push(`pasta ${cleanName}: ${e.message}`);
          continue;
        }
      }
      for (const it of Array.isArray(f.items) ? f.items : []) {
        if (!it || (it.type !== 'run' && it.type !== 'suite') || !itemIdOk(it.id)) continue;
        const exists = it.type === 'run' ? store.hasRun(it.id) : store.hasSuite(it.id);
        if (!exists) continue;
        const alreadyAssigned = store.db.get('SELECT 1 FROM folder_items WHERE item_type = ? AND item_id = ?', it.type, it.id);
        if (alreadyAssigned) continue;
        try { store.moveFolderItem(it.type, it.id, targetFolder.id); } catch {}
      }
    }
  }

  // 4. Histórico de cotas (data/quota-log.jsonl) — dedup por (provider, captured_at)
  const quotaFile = path.join(legacyDataDir, 'quota-log.jsonl');
  if (fs.existsSync(quotaFile)) {
    const existingKeys = new Set(
      store.db.all('SELECT provider, captured_at FROM quota_log').map((r) => `${r.provider}\0${r.captured_at}`)
    );
    try {
      const lines = fs.readFileSync(quotaFile, 'utf8').split(/\r?\n/).filter(Boolean);
      store.db.transaction(() => {
        for (const line of lines) {
          let q;
          try { q = JSON.parse(line); } catch { continue; }
          if (!q?.provider) continue;
          const at = q.at || '';
          const k = `${q.provider}\0${at}`;
          if (at && existingKeys.has(k)) { skipped.quotaEntries++; continue; }
          if (at) existingKeys.add(k);
          store.appendQuota(q.provider, q);
          imported.quotaEntries++;
        }
      });
    } catch (e) { errors.push(`quota-log: ${e.message}`); }
  }

  // 5. Cache de preços (data/pricing-sync.json)
  const pricingFile = path.join(legacyDataDir, 'pricing-sync.json');
  if (fs.existsSync(pricingFile) && !store.getPricingCache()) {
    const pc = safeReadJson(pricingFile);
    if (pc?.models) {
      store.setPricingCache(pc);
      imported.pricingEntries = Object.keys(pc.models).length;
    }
  }

  // 6. Verificadores congelados (data/verify/<runId>)
  const srcVerifyDir = path.join(legacyDataDir, 'verify');
  if (verifyDir && fs.existsSync(srcVerifyDir)) {
    let ids = [];
    try { ids = fs.readdirSync(srcVerifyDir, { withFileTypes: true }); } catch {}
    for (const ent of ids) {
      if (!ent.isDirectory() || !validId(ent.name)) continue;
      const dst = path.join(verifyDir, ent.name);
      if (!fs.existsSync(dst)) copyDirFiltered(path.join(srcVerifyDir, ent.name), dst);
    }
  }

  // 7. Configuração da Cloudflare (data/cloudflare.json)
  const srcCfFile = path.join(legacyDataDir, 'cloudflare.json');
  const dstCfFile = path.join(dataDir, 'cloudflare.json');
  if (fs.existsSync(srcCfFile)) {
    const cfg = safeReadJson(srcCfFile);
    if (cfg && typeof cfg === 'object') {
      if (isDesktop && secretStore?.isAvailable?.()) {
        if (!secretStore.get('cloudflare')) {
          try {
            secretStore.set('cloudflare', cfg);
            imported.cloudflare = true;
          } catch (e) { errors.push(`cloudflare: ${e.message}`); }
        }
      } else if (!fs.existsSync(dstCfFile)) {
        fs.mkdirSync(dataDir, { recursive: true });
        fs.writeFileSync(dstCfFile, JSON.stringify(cfg, null, 2));
        imported.cloudflare = true;
      }
    }
  }

  return { imported, skipped, errors };
}

module.exports = { migrateLegacyDir };
