// Repositório SQLite do Crucible: encapsula runs, instâncias, suítes, pastas, shares, cotas, preços e preferências.
// Mantém o mesmo formato de objetos JSON usado pela API REST e pelo frontend.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const FOLDER_ID = /^[a-f0-9]{8}$/;
const FOLDER_NAME_MAX = 60;
const FOLDERS_MAX = 200;
const ITEM_TYPES = new Set(['run', 'suite']);
const SAFE_ID = /^[A-Za-z0-9._-]+$/;
const validId = (s) => typeof s === 'string' && SAFE_ID.test(s) && s !== '.' && s !== '..';
const itemIdOk = (s) => validId(s) && s.length <= 128;

const ACTIVE = new Set(['queued', 'running']);

const folderError = (status, error) => Object.assign(new Error(error), { status });

const parseJson = (s, fallback = null) => {
  if (s == null || s === '') return fallback;
  try { return JSON.parse(s); } catch { return fallback; }
};

function dirBytes(dir) {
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

const INSTANCE_EXTRA_OMIT = new Set([
  'id', 'group', 'rep', 'repTotal', 'provider', 'providerLabel', 'model', 'modelLabel',
  'effort', 'mode', 'billing', 'isolation', 'isolationVerified', 'status', 'score', 'notes',
  'durationMs', 'apiDurationMs', 'turns', 'tokensIn', 'tokensOut', 'costUsd', 'costEstimate',
  'startedAt', 'endedAt',
]);

function rowToInstance(r) {
  const extra = parseJson(r.extra_json, {}) || {};
  const inst = {
    ...extra,
    id: r.id,
    group: r.grp,
    rep: r.rep,
    repTotal: r.rep_total,
    provider: r.provider,
    providerLabel: r.provider_label,
    model: r.model,
    modelLabel: r.model_label,
    effort: r.effort,
    mode: r.mode,
    isolationVerified: !!r.isolation_verified,
    status: r.status,
  };
  if (r.billing != null) inst.billing = r.billing;
  if (r.isolation != null) inst.isolation = r.isolation;
  if (r.score != null) inst.score = r.score;
  if (r.notes) inst.notes = r.notes;
  if (r.duration_ms != null) inst.durationMs = r.duration_ms;
  if (r.api_duration_ms != null) inst.apiDurationMs = r.api_duration_ms;
  if (r.turns != null) inst.turns = r.turns;
  if (r.tokens_in || extra._hasTokIn) inst.tokensIn = r.tokens_in;
  if (r.tokens_out || extra._hasTokOut) inst.tokensOut = r.tokens_out;
  delete inst._hasTokIn;
  delete inst._hasTokOut;
  if (r.cost_usd != null) inst.costUsd = r.cost_usd;
  if (r.cost_estimate != null) inst.costEstimate = r.cost_estimate;
  if (r.started_at != null) inst.startedAt = r.started_at;
  if (r.finished_at != null) inst.endedAt = r.finished_at;
  return inst;
}

function rowToShare(s) {
  const obj = {
    id: s.id,
    blind: !!s.blind,
    voting: !!s.voting,
    includeLogs: !!s.include_logs,
    createdAt: s.created_at,
    folder: s.folder || null,
    file: s.file || null,
    url: s.url || null,
    expiresAt: s.expires_at || null,
    mapping: parseJson(s.mapping_json, {}),
  };
  if (s.revoked) obj.revoked = true;
  if (s.revoked_at) obj.revokedAt = s.revoked_at;
  return obj;
}

function rowToRun(r, instances = [], shares = []) {
  const run = {
    id: r.id,
    prompt: r.prompt,
    rules: r.rules ?? '',
    settings: parseJson(r.settings_json, {}),
    createdAt: r.created_at,
    instances,
    quota: parseJson(r.quota_json, {}),
  };
  if (r.suite_id) run.suiteId = r.suite_id;
  if (r.name) run.name = r.name;
  if (r.prompt_id) run.promptId = r.prompt_id;
  const promptRef = parseJson(r.prompt_ref_json, null);
  if (promptRef) run.promptRef = promptRef;
  const followUps = parseJson(r.follow_ups_json, []);
  if (Array.isArray(followUps) && followUps.length) run.followUps = followUps;
  const agyQuota = parseJson(r.agy_quota_json, null);
  if (agyQuota) run.agyQuota = agyQuota;
  const probe = parseJson(r.probe_json, null);
  if (probe) run.probe = probe;
  if (r.held) run.held = true;
  if (r.finished_at) run.finishedAt = r.finished_at;
  if (r.workspace_purged) { run.workspacePurged = true; run.workspaceBytes = 0; }
  else if (r.workspace_bytes) run.workspaceBytes = r.workspace_bytes;
  if (shares.length) run.shares = shares;
  return run;
}

function rowToSuite(s) {
  const out = {
    id: s.id,
    name: s.name,
    createdAt: s.created_at,
    promptIds: parseJson(s.prompt_ids_json, []),
    runIds: [], // preenchido por runs.suite_id ou extra? Vamos manter runIds ordenados por created_at/id via query ou extra
    instances: parseJson(s.instances_template_json, []),
    settings: parseJson(s.settings_json, {}),
  };
  if (s.rules) out.rules = s.rules;
  if (s.cancelled_at) out.cancelledAt = s.cancelled_at;
  return out;
}

function createStore({ db }) {
  // ---------------- APP SETTINGS ----------------
  function getSetting(key, fallback = undefined) {
    const row = db.get('SELECT value_json FROM app_settings WHERE key = ?', key);
    if (!row) return fallback;
    const v = parseJson(row.value_json, undefined);
    return v === undefined ? fallback : v;
  }

  function setSetting(key, value) {
    if (typeof key !== 'string' || !key || key.length > 120) throw new Error('Chave de configuração inválida');
    const now = new Date().toISOString();
    if (value === undefined || value === null) {
      db.run('DELETE FROM app_settings WHERE key = ?', key);
      return null;
    }
    db.run(
      `INSERT INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
      key, JSON.stringify(value), now
    );
    return value;
  }

  function getAllSettings() {
    const rows = db.all('SELECT key, value_json FROM app_settings');
    const out = {};
    for (const r of rows) {
      const v = parseJson(r.value_json, undefined);
      if (v !== undefined) out[r.key] = v;
    }
    return out;
  }

  function patchSettings(patch) {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return getAllSettings();
    db.transaction(() => {
      for (const [k, v] of Object.entries(patch)) {
        if (typeof k !== 'string' || !k || k.length > 120) continue;
        setSetting(k, v);
      }
    });
    return getAllSettings();
  }

  // ---------------- RUNS & INSTANCES ----------------
  function saveRun(run) {
    if (!validId(run?.id)) throw new Error('id de benchmark inválido');
    db.transaction(() => {
      let suiteId = run.suiteId || null;
      if (suiteId && !db.get('SELECT 1 FROM suites WHERE id = ?', suiteId)) {
        // Garante integridade referencial se saveRun for chamado com suiteId sintético em testes.
        suiteId = null;
      }
      db.run(
        `INSERT INTO runs (
          id, suite_id, name, prompt, prompt_id, prompt_ref_json, follow_ups_json,
          rules, settings_json, quota_json, agy_quota_json, probe_json,
          held, workspace_purged, workspace_bytes, created_at, finished_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          suite_id = excluded.suite_id,
          name = excluded.name,
          prompt = excluded.prompt,
          prompt_id = excluded.prompt_id,
          prompt_ref_json = excluded.prompt_ref_json,
          follow_ups_json = excluded.follow_ups_json,
          rules = excluded.rules,
          settings_json = excluded.settings_json,
          quota_json = excluded.quota_json,
          agy_quota_json = excluded.agy_quota_json,
          probe_json = excluded.probe_json,
          held = excluded.held,
          workspace_purged = excluded.workspace_purged,
          workspace_bytes = excluded.workspace_bytes,
          created_at = excluded.created_at,
          finished_at = excluded.finished_at`,
        run.id,
        suiteId,
        run.name || null,
        String(run.prompt ?? ''),
        run.promptId || run.promptRef?.id || null,
        run.promptRef ? JSON.stringify(run.promptRef) : null,
        JSON.stringify(Array.isArray(run.followUps) ? run.followUps : []),
        String(run.rules ?? ''),
        JSON.stringify(run.settings || {}),
        JSON.stringify(run.quota || {}),
        run.agyQuota ? JSON.stringify(run.agyQuota) : null,
        run.probe ? JSON.stringify(run.probe) : null,
        run.held ? 1 : 0,
        run.workspacePurged ? 1 : 0,
        Number(run.workspaceBytes) || 0,
        run.createdAt || new Date().toISOString(),
        run.finishedAt || null
      );

      db.run('DELETE FROM instances WHERE run_id = ?', run.id);
      const insInst = db.prepare(
        `INSERT INTO instances (
          run_id, id, position, grp, rep, rep_total, provider, provider_label, model, model_label,
          effort, mode, billing, isolation, isolation_verified, status, score, notes,
          duration_ms, api_duration_ms, turns, tokens_in, tokens_out,
          cache_read, cache_write_5m, cache_write_1h, thinking_tokens,
          cost_usd, cost_estimate, started_at, finished_at, extra_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      const list = Array.isArray(run.instances) ? run.instances : [];
      list.forEach((inst, idx) => {
        const extra = {};
        for (const [k, v] of Object.entries(inst)) {
          if (!INSTANCE_EXTRA_OMIT.has(k) && v !== undefined) extra[k] = v;
        }
        if (inst.tokensIn != null) extra._hasTokIn = true;
        if (inst.tokensOut != null) extra._hasTokOut = true;
        const u = inst.usage || {};
        insInst.run(
          run.id,
          inst.id,
          idx,
          inst.group || inst.id,
          Number(inst.rep) || 1,
          Number(inst.repTotal) || 1,
          inst.provider || '',
          inst.providerLabel || inst.provider || '',
          inst.model || '',
          inst.modelLabel || inst.model || 'default',
          inst.effort || '',
          inst.mode || 'pure',
          inst.billing || null,
          inst.isolation || null,
          inst.isolationVerified ? 1 : 0,
          inst.status || 'queued',
          inst.score != null ? Number(inst.score) : null,
          String(inst.notes || ''),
          inst.durationMs != null ? Math.round(Number(inst.durationMs)) : null,
          inst.apiDurationMs != null ? Math.round(Number(inst.apiDurationMs)) : null,
          inst.turns != null ? Math.round(Number(inst.turns)) : null,
          Number(inst.tokensIn) || 0,
          Number(inst.tokensOut) || 0,
          Number(u.cacheRead) || 0,
          Number(u.cacheWrite5m) || 0,
          Number(u.cacheWrite1h) || 0,
          Number(u.thinking) || 0,
          inst.costUsd != null ? Number(inst.costUsd) : null,
          inst.costEstimate != null ? Number(inst.costEstimate) : null,
          inst.startedAt || null,
          inst.endedAt || null,
          JSON.stringify(extra)
        );
      });

      if (Array.isArray(run.shares)) {
        db.run('DELETE FROM shares WHERE run_id = ?', run.id);
        const insSh = db.prepare(
          `INSERT INTO shares (id, run_id, blind, voting, include_logs, url, folder, file, expires_at, revoked, revoked_at, mapping_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        );
        for (const s of run.shares) {
          if (!s?.id) continue;
          insSh.run(
            s.id,
            run.id,
            s.blind ? 1 : 0,
            s.voting ? 1 : 0,
            s.includeLogs ? 1 : 0,
            s.url || null,
            s.folder || null,
            s.file || null,
            s.expiresAt || null,
            s.revoked ? 1 : 0,
            s.revokedAt || null,
            s.mapping ? JSON.stringify(s.mapping) : null,
            s.createdAt || new Date().toISOString()
          );
        }
      }
    });
    return run;
  }

  function getRun(runId) {
    if (!validId(runId)) return null;
    const r = db.get('SELECT * FROM runs WHERE id = ?', runId);
    if (!r) return null;
    const insts = db.all('SELECT * FROM instances WHERE run_id = ? ORDER BY position ASC', runId).map(rowToInstance);
    const shares = db.all('SELECT * FROM shares WHERE run_id = ? ORDER BY created_at ASC', runId).map(rowToShare);
    return rowToRun(r, insts, shares);
  }

  function listRuns() {
    const runs = db.all('SELECT * FROM runs ORDER BY created_at DESC');
    if (!runs.length) return [];
    const instMap = new Map();
    for (const row of db.all('SELECT * FROM instances ORDER BY position ASC')) {
      let arr = instMap.get(row.run_id);
      if (!arr) { arr = []; instMap.set(row.run_id, arr); }
      arr.push(rowToInstance(row));
    }
    const shareMap = new Map();
    for (const row of db.all('SELECT * FROM shares ORDER BY created_at ASC')) {
      let arr = shareMap.get(row.run_id);
      if (!arr) { arr = []; shareMap.set(row.run_id, arr); }
      arr.push(rowToShare(row));
    }
    return runs.map((r) => rowToRun(r, instMap.get(r.id) || [], shareMap.get(r.id) || []));
  }

  function hasRun(runId) {
    return validId(runId) && !!db.get('SELECT 1 FROM runs WHERE id = ?', runId);
  }

  function deleteRun(runId) {
    if (!validId(runId)) return false;
    let deleted = false;
    db.transaction(() => {
      db.run("DELETE FROM folder_items WHERE item_type = 'run' AND item_id = ?", runId);
      const info = db.run('DELETE FROM runs WHERE id = ?', runId);
      deleted = (info?.changes || 0) > 0;
    });
    return deleted;
  }

  function markWorkspacePurged(runId) {
    if (!validId(runId)) return false;
    const info = db.run('UPDATE runs SET workspace_purged = 1, workspace_bytes = 0 WHERE id = ?', runId);
    return (info?.changes || 0) > 0;
  }

  function updateWorkspaceBytes(runId, bytes) {
    if (!validId(runId)) return;
    db.run('UPDATE runs SET workspace_bytes = ? WHERE id = ?', Math.max(0, Math.round(Number(bytes) || 0)), runId);
  }

  function recoverInterruptedRuns() {
    const now = new Date().toISOString();
    const changedRuns = [];
    db.transaction(() => {
      const affected = db.all("SELECT DISTINCT run_id FROM instances WHERE status IN ('queued', 'running')");
      for (const { run_id } of affected) changedRuns.push(run_id);
      db.run("UPDATE instances SET status = 'interrupted' WHERE status IN ('queued', 'running')");
      // Verificações em andamento: precisa atualizar extra_json.verify
      const runningVerify = db.all("SELECT run_id, id, extra_json FROM instances WHERE extra_json LIKE '%\"running\"%'");
      const upd = db.prepare('UPDATE instances SET extra_json = ? WHERE run_id = ? AND id = ?');
      for (const row of runningVerify) {
        const extra = parseJson(row.extra_json, {});
        if (extra?.verify?.status === 'running') {
          extra.verify = {
            status: 'error',
            at: now,
            error: 'Verificação interrompida: o servidor reiniciou. Use Verificar de novo.',
          };
          upd.run(JSON.stringify(extra), row.run_id, row.id);
          if (!changedRuns.includes(row.run_id)) changedRuns.push(row.run_id);
        }
      }
    });
    return changedRuns;
  }

  // ---------------- SUITES ----------------
  function saveSuite(suite) {
    if (!validId(suite?.id)) throw new Error('id de suíte inválido');
    const tpl = {
      instances: suite.instances || [],
      runIds: Array.isArray(suite.runIds) ? suite.runIds : [],
    };
    db.transaction(() => {
      db.run(
        `INSERT INTO suites (id, name, prompt_ids_json, rules, settings_json, instances_template_json, created_at, cancelled_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           prompt_ids_json = excluded.prompt_ids_json,
           rules = excluded.rules,
           settings_json = excluded.settings_json,
           instances_template_json = excluded.instances_template_json,
           created_at = excluded.created_at,
           cancelled_at = excluded.cancelled_at`,
        suite.id,
        String(suite.name || ''),
        JSON.stringify(Array.isArray(suite.promptIds) ? suite.promptIds : []),
        String(suite.rules || ''),
        JSON.stringify(suite.settings || {}),
        JSON.stringify(tpl),
        suite.createdAt || new Date().toISOString(),
        suite.cancelledAt || null
      );
      if (Array.isArray(suite.runIds) && suite.runIds.length) {
        const updRun = db.prepare('UPDATE runs SET suite_id = ? WHERE id = ?');
        for (const rid of suite.runIds) {
          if (validId(rid)) updRun.run(suite.id, rid);
        }
      }
    });
    return suite;
  }

  function hydrateSuite(row) {
    if (!row) return null;
    const rawTpl = parseJson(row.instances_template_json, []);
    const instances = Array.isArray(rawTpl) ? rawTpl : (rawTpl?.instances || []);
    let runIds = !Array.isArray(rawTpl) && Array.isArray(rawTpl?.runIds) ? rawTpl.runIds : null;
    if (!runIds || !runIds.length) {
      runIds = db.all('SELECT id FROM runs WHERE suite_id = ? ORDER BY created_at ASC', row.id).map((r) => r.id);
    }
    const out = rowToSuite(row);
    out.instances = instances;
    out.runIds = runIds;
    return out;
  }

  function getSuite(id) {
    if (!validId(id)) return null;
    return hydrateSuite(db.get('SELECT * FROM suites WHERE id = ?', id));
  }

  function hasSuite(id) {
    return validId(id) && !!db.get('SELECT 1 FROM suites WHERE id = ?', id);
  }

  function listSuites() {
    return db.all('SELECT * FROM suites ORDER BY created_at DESC').map(hydrateSuite);
  }

  function deleteSuite(id) {
    if (!validId(id)) return false;
    let deleted = false;
    db.transaction(() => {
      db.run("DELETE FROM folder_items WHERE item_type = 'suite' AND item_id = ?", id);
      const info = db.run('DELETE FROM suites WHERE id = ?', id);
      deleted = (info?.changes || 0) > 0;
    });
    return deleted;
  }

  // ---------------- FOLDERS ----------------
  function cleanFolderName(v, exceptId = null) {
    if (typeof v !== 'string') throw folderError(400, 'Informe o nome da pasta.');
    if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(v)) {
      throw folderError(400, 'O nome da pasta tem caracteres de controle. Use só texto.');
    }
    const name = v.replace(/\s+/g, ' ').trim();
    if (!name) throw folderError(400, 'Informe o nome da pasta.');
    if (name.length > FOLDER_NAME_MAX) throw folderError(400, `O nome da pasta pode ter até ${FOLDER_NAME_MAX} caracteres.`);
    const dup = db.get('SELECT id FROM folders WHERE lower(name) = lower(?) AND id != ?', name, exceptId || '');
    if (dup) throw folderError(409, `Já existe uma pasta chamada ${name}.`);
    return name;
  }

  function listFolders(itemExistsFn = null) {
    const folders = db.all('SELECT * FROM folders ORDER BY position ASC, created_at ASC');
    const items = db.all('SELECT * FROM folder_items ORDER BY position ASC, added_at ASC');
    const byFolder = new Map();
    for (const it of items) {
      if (itemExistsFn && !itemExistsFn(it.item_type, it.item_id)) continue;
      let arr = byFolder.get(it.folder_id);
      if (!arr) { arr = []; byFolder.set(it.folder_id, arr); }
      arr.push({ type: it.item_type, id: it.item_id });
    }
    return folders.map((f) => ({
      id: f.id,
      name: f.name,
      order: f.position,
      createdAt: f.created_at,
      items: byFolder.get(f.id) || [],
    }));
  }

  function getFolder(id, itemExistsFn = null) {
    if (!FOLDER_ID.test(String(id || ''))) return null;
    return listFolders(itemExistsFn).find((f) => f.id === id) || null;
  }

  function createFolder(rawName, fixedId = null, createdAt = null) {
    const count = db.get('SELECT COUNT(*) AS n FROM folders')?.n || 0;
    if (count >= FOLDERS_MAX) throw folderError(409, `Limite de ${FOLDERS_MAX} pastas atingido. Exclua uma antes de criar outra.`);
    const name = cleanFolderName(rawName);
    let id = fixedId && FOLDER_ID.test(fixedId) ? fixedId : null;
    if (!id) {
      do id = crypto.randomBytes(4).toString('hex');
      while (db.get('SELECT 1 FROM folders WHERE id = ?', id));
    }
    const maxPos = db.get('SELECT COALESCE(MAX(position), -1) AS m FROM folders')?.m ?? -1;
    const order = maxPos + 1;
    const ts = createdAt || new Date().toISOString();
    db.run('INSERT INTO folders (id, name, position, created_at) VALUES (?, ?, ?, ?)', id, name, order, ts);
    return { id, name, order, createdAt: ts, items: [] };
  }

  function renameFolder(id, rawName) {
    if (!FOLDER_ID.test(String(id || ''))) throw folderError(400, 'Id de pasta inválido.');
    if (!db.get('SELECT 1 FROM folders WHERE id = ?', id)) throw folderError(404, 'Pasta não encontrada');
    const name = cleanFolderName(rawName, id);
    db.run('UPDATE folders SET name = ? WHERE id = ?', name, id);
    return { id, name };
  }

  function deleteFolder(id) {
    if (!FOLDER_ID.test(String(id || ''))) throw folderError(400, 'Id de pasta inválido.');
    if (!db.get('SELECT 1 FROM folders WHERE id = ?', id)) throw folderError(404, 'Pasta não encontrada');
    const released = db.get('SELECT COUNT(*) AS n FROM folder_items WHERE folder_id = ?', id)?.n || 0;
    db.run('DELETE FROM folders WHERE id = ?', id);
    return { ok: true, released };
  }

  function moveFolderItem(type, id, folderId) {
    if (!ITEM_TYPES.has(type)) throw folderError(400, 'Tipo de item inválido: use run ou suite.');
    if (!itemIdOk(id)) throw folderError(400, 'Id de item inválido.');
    const target = folderId == null || folderId === '' ? null : folderId;
    if (target !== null && (typeof target !== 'string' || !FOLDER_ID.test(target))) throw folderError(400, 'Id de pasta inválido.');
    if (target && !db.get('SELECT 1 FROM folders WHERE id = ?', target)) throw folderError(404, 'Pasta não encontrada');
    db.transaction(() => {
      db.run('DELETE FROM folder_items WHERE item_type = ? AND item_id = ?', type, id);
      if (target) {
        const nextPos = (db.get('SELECT COALESCE(MAX(position), -1) AS m FROM folder_items WHERE folder_id = ?', target)?.m ?? -1) + 1;
        db.run(
          'INSERT INTO folder_items (folder_id, item_type, item_id, position, added_at) VALUES (?, ?, ?, ?, ?)',
          target, type, id, nextPos, new Date().toISOString()
        );
      }
    });
    return { ok: true, folderId: target };
  }

  function removeFromFolders(type, id) {
    const info = db.run('DELETE FROM folder_items WHERE item_type = ? AND item_id = ?', type, id);
    return (info?.changes || 0) > 0;
  }

  // ---------------- QUOTA ----------------
  function appendQuota(provider, entry) {
    const source = entry.manual ? 'manual' : entry.startup ? 'startup' : entry.poll ? 'poll' : entry.phase || 'instance';
    const capturedAt = entry.at || new Date().toISOString();
    db.run(
      'INSERT INTO quota_log (provider, captured_at, source, run_id, instance_id, payload_json) VALUES (?, ?, ?, ?, ?, ?)',
      provider,
      capturedAt,
      source,
      entry.runId || null,
      entry.instanceId || null,
      JSON.stringify(entry)
    );
    return entry;
  }

  function getLatestQuotas() {
    const rows = db.all(
      `SELECT q.provider, q.payload_json
       FROM quota_log q
       INNER JOIN (
         SELECT provider, MAX(id) AS max_id
         FROM quota_log
         GROUP BY provider
       ) latest ON q.id = latest.max_id`
    );
    const out = {};
    for (const r of rows) {
      const p = parseJson(r.payload_json, null);
      if (p) out[r.provider] = p;
    }
    return out;
  }

  function listQuotaLog(limit = 500) {
    const rows = db.all('SELECT payload_json FROM quota_log ORDER BY id DESC LIMIT ?', Math.max(1, Number(limit) || 500));
    return rows.map((r) => parseJson(r.payload_json, null)).filter(Boolean).reverse();
  }

  // ---------------- PRICING CACHE ----------------
  function getPricingCache(key = 'openrouter') {
    const row = db.get('SELECT payload_json FROM pricing_cache WHERE key = ?', key);
    return row ? parseJson(row.payload_json, null) : null;
  }

  function setPricingCache(payload, key = 'openrouter') {
    const syncedAt = payload?.syncedAt || new Date().toISOString();
    db.run(
      `INSERT INTO pricing_cache (key, synced_at, payload_json) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET synced_at = excluded.synced_at, payload_json = excluded.payload_json`,
      key, syncedAt, JSON.stringify(payload)
    );
  }

  // ---------------- REMOTE DEVICES ----------------
  function rowToRemoteDevice(r) {
    if (!r) return null;
    return {
      id: r.id,
      name: r.name,
      model: r.model || '',
      platform: r.platform || 'android',
      tokenHash: r.token_hash,
      relayTokenHash: r.relay_token_hash,
      e2eKeyB64: r.e2e_key_b64,
      createdAt: r.created_at,
      lastSeenAt: r.last_seen_at || null,
      lastTransport: r.last_transport || null,
      revokedAt: r.revoked_at || null,
    };
  }

  function listRemoteDevices({ includeRevoked = false } = {}) {
    const sql = includeRevoked
      ? 'SELECT * FROM remote_devices ORDER BY created_at DESC'
      : 'SELECT * FROM remote_devices WHERE revoked_at IS NULL ORDER BY created_at DESC';
    return db.all(sql).map(rowToRemoteDevice);
  }

  function getRemoteDevice(id) {
    if (!id) return null;
    return rowToRemoteDevice(db.get('SELECT * FROM remote_devices WHERE id = ?', String(id)));
  }

  function getRemoteDeviceByTokenHash(tokenHash) {
    if (!tokenHash) return null;
    return rowToRemoteDevice(db.get('SELECT * FROM remote_devices WHERE token_hash = ? AND revoked_at IS NULL', String(tokenHash)));
  }

  function saveRemoteDevice(dev) {
    const now = dev.createdAt || new Date().toISOString();
    db.run(
      `INSERT INTO remote_devices (
        id, name, model, platform, token_hash, relay_token_hash, e2e_key_b64,
        created_at, last_seen_at, last_transport, revoked_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        name = excluded.name,
        model = excluded.model,
        platform = excluded.platform,
        token_hash = excluded.token_hash,
        relay_token_hash = excluded.relay_token_hash,
        e2e_key_b64 = excluded.e2e_key_b64,
        last_seen_at = excluded.last_seen_at,
        last_transport = excluded.last_transport,
        revoked_at = excluded.revoked_at`,
      dev.id,
      String(dev.name || 'Dispositivo').slice(0, 80),
      String(dev.model || '').slice(0, 80),
      String(dev.platform || 'android').slice(0, 24),
      dev.tokenHash,
      dev.relayTokenHash,
      dev.e2eKeyB64,
      now,
      dev.lastSeenAt || now,
      dev.lastTransport || null,
      dev.revokedAt || null
    );
    return getRemoteDevice(dev.id);
  }

  function touchRemoteDevice(id, transport) {
    const now = new Date().toISOString();
    db.run(
      'UPDATE remote_devices SET last_seen_at = ?, last_transport = COALESCE(?, last_transport) WHERE id = ? AND revoked_at IS NULL',
      now, transport || null, String(id)
    );
  }

  function revokeRemoteDevice(id) {
    const now = new Date().toISOString();
    const res = db.run('UPDATE remote_devices SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL', now, String(id));
    return res.changes > 0;
  }

  function deleteRemoteDevice(id) {
    const res = db.run('DELETE FROM remote_devices WHERE id = ?', String(id));
    return res.changes > 0;
  }

  // ---------------- STORAGE STATS ----------------
  function getStorageStats({ dataDir, workspacesDir, logsDir, sharesDir } = {}) {
    const dbFile = db.path;
    let dbBytes = 0;
    for (const ext of ['', '-wal', '-shm']) {
      try { dbBytes += fs.statSync(dbFile + ext).size; } catch {}
    }
    const workspacesBytes = dirBytes(workspacesDir);
    const logsBytes = dirBytes(logsDir);
    const sharesBytes = dirBytes(sharesDir);
    const counts = db.get(
      'SELECT COUNT(*) AS total, SUM(CASE WHEN workspace_purged = 1 THEN 1 ELSE 0 END) AS purged FROM runs'
    ) || { total: 0, purged: 0 };
    const runsTotal = Number(counts.total) || 0;
    const runsPurged = Number(counts.purged) || 0;
    return {
      dataDir: dataDir || path.dirname(dbFile),
      dbPath: dbFile,
      dbBytes,
      workspacesBytes,
      logsBytes,
      sharesBytes,
      totalBytes: dbBytes + workspacesBytes + logsBytes + sharesBytes,
      runsTotal,
      runsPurged,
      runsWithWorkspace: Math.max(0, runsTotal - runsPurged),
    };
  }

  return {
    db,
    getSetting,
    setSetting,
    getAllSettings,
    patchSettings,
    saveRun,
    getRun,
    listRuns,
    hasRun,
    deleteRun,
    markWorkspacePurged,
    updateWorkspaceBytes,
    recoverInterruptedRuns,
    saveSuite,
    getSuite,
    hasSuite,
    listSuites,
    deleteSuite,
    listFolders,
    getFolder,
    createFolder,
    renameFolder,
    deleteFolder,
    moveFolderItem,
    removeFromFolders,
    appendQuota,
    getLatestQuotas,
    listQuotaLog,
    getPricingCache,
    setPricingCache,
    listRemoteDevices,
    getRemoteDevice,
    getRemoteDeviceByTokenHash,
    saveRemoteDevice,
    touchRemoteDevice,
    revokeRemoteDevice,
    deleteRemoteDevice,
    getStorageStats,
  };
}

module.exports = {
  createStore,
  FOLDER_ID,
  FOLDER_NAME_MAX,
  FOLDERS_MAX,
  validId,
  itemIdOk,
};
