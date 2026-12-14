// Repositório SQLite do Crucible: encapsula runs, instâncias, suítes, pastas, shares, cotas, preços e preferências.
// Mantém o mesmo formato de objetos JSON usado pela API REST e pelo frontend.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { normalizeGuardrailsConfig, configKeyOf, promptKeyOf } = require('./guardrails');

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
      db.run("DELETE FROM item_tags WHERE item_type = 'run' AND item_id = ?", runId);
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
      db.run("DELETE FROM item_tags WHERE item_type = 'suite' AND item_id = ?", id);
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

  // ---------------- TAGS ----------------
  const TAG_NAME_MAX = 32;
  const TAGS_PER_ITEM_MAX = 10;

  function cleanTagName(v) {
    if (typeof v !== 'string') throw folderError(400, 'Informe o nome da etiqueta.');
    if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(v)) {
      throw folderError(400, 'A etiqueta tem caracteres de controle inválidos.');
    }
    const name = v.replace(/\s+/g, ' ').trim();
    if (!name) throw folderError(400, 'Informe o nome da etiqueta.');
    if (name.length > TAG_NAME_MAX) throw folderError(400, `A etiqueta pode ter até ${TAG_NAME_MAX} caracteres.`);
    return name;
  }

  function listTags(itemExistsFn = null) {
    const rows = db.all('SELECT * FROM tags ORDER BY lower(name) ASC, created_at ASC');
    const links = db.all('SELECT tag_id, item_type, item_id FROM item_tags');
    const counts = new Map();
    for (const l of links) {
      if (itemExistsFn && !itemExistsFn(l.item_type, l.item_id)) continue;
      counts.set(l.tag_id, (counts.get(l.tag_id) || 0) + 1);
    }
    return rows.map((t) => ({ id: t.id, name: t.name, count: counts.get(t.id) || 0, createdAt: t.created_at }));
  }

  function createTag(rawName) {
    const name = cleanTagName(rawName);
    const existing = db.get('SELECT * FROM tags WHERE lower(name) = lower(?)', name);
    if (existing) {
      const count = db.get('SELECT COUNT(*) AS n FROM item_tags WHERE tag_id = ?', existing.id)?.n || 0;
      return { id: existing.id, name: existing.name, count, createdAt: existing.created_at, existing: true };
    }
    let id;
    do id = crypto.randomBytes(4).toString('hex');
    while (db.get('SELECT 1 FROM tags WHERE id = ?', id));
    const now = new Date().toISOString();
    db.run('INSERT INTO tags (id, name, created_at) VALUES (?, ?, ?)', id, name, now);
    return { id, name, count: 0, createdAt: now };
  }

  function deleteTag(tagId) {
    if (!FOLDER_ID.test(String(tagId || ''))) throw folderError(400, 'Id de etiqueta inválido.');
    if (!db.get('SELECT 1 FROM tags WHERE id = ?', tagId)) throw folderError(404, 'Etiqueta não encontrada.');
    db.run('DELETE FROM tags WHERE id = ?', tagId);
    return { ok: true };
  }

  function getItemTags(type, itemId) {
    if (!ITEM_TYPES.has(type) || !itemIdOk(itemId)) return [];
    return db.all(
      'SELECT t.name FROM item_tags it JOIN tags t ON t.id = it.tag_id WHERE it.item_type = ? AND it.item_id = ? ORDER BY lower(t.name) ASC',
      type, itemId
    ).map((r) => r.name);
  }

  function getTagsMap(type) {
    const map = new Map();
    if (!ITEM_TYPES.has(type)) return map;
    const rows = db.all(
      'SELECT it.item_id, t.name FROM item_tags it JOIN tags t ON t.id = it.tag_id WHERE it.item_type = ? ORDER BY lower(t.name) ASC',
      type
    );
    for (const r of rows) {
      let arr = map.get(r.item_id);
      if (!arr) { arr = []; map.set(r.item_id, arr); }
      arr.push(r.name);
    }
    return map;
  }

  function setItemTags(type, itemId, rawList) {
    if (!ITEM_TYPES.has(type)) throw folderError(400, 'Tipo de item inválido.');
    if (!itemIdOk(itemId)) throw folderError(400, 'Id de item inválido.');
    if (!Array.isArray(rawList)) throw folderError(400, 'Envie uma lista de etiquetas.');
    const seen = new Set();
    const cleaned = [];
    for (const raw of rawList) {
      if (!String(raw || '').trim()) continue;
      const n = cleanTagName(String(raw));
      const low = n.toLowerCase();
      if (seen.has(low)) continue;
      seen.add(low);
      cleaned.push(n);
      if (cleaned.length > TAGS_PER_ITEM_MAX) throw folderError(400, `Cada item aceita no máximo ${TAGS_PER_ITEM_MAX} etiquetas.`);
    }
    const now = new Date().toISOString();
    const finalNames = [];
    db.transaction(() => {
      db.run('DELETE FROM item_tags WHERE item_type = ? AND item_id = ?', type, itemId);
      for (const name of cleaned) {
        const tag = createTag(name);
        db.run('INSERT OR IGNORE INTO item_tags (tag_id, item_type, item_id, added_at) VALUES (?, ?, ?, ?)', tag.id, type, itemId, now);
        finalNames.push(tag.name);
      }
    });
    return finalNames.sort((a, b) => a.localeCompare(b, 'pt-BR', { sensitivity: 'base' }));
  }

  // ---------------- PRESETS (BANCADAS DE MODELOS) ----------------
  const PRESET_SAFE_SETTINGS = ['permissions', 'timeoutMin', 'repeats', 'schedule', 'maxParallel', 'measureQuota'];

  function cleanPresetName(v, exceptId = null) {
    if (typeof v !== 'string') throw folderError(400, 'Informe o nome da bancada.');
    if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(v)) {
      throw folderError(400, 'O nome da bancada tem caracteres de controle inválidos.');
    }
    const name = v.replace(/\s+/g, ' ').trim();
    if (!name) throw folderError(400, 'Informe o nome da bancada.');
    if (name.length > 60) throw folderError(400, 'O nome da bancada pode ter até 60 caracteres.');
    const dup = db.get('SELECT id FROM presets WHERE lower(name) = lower(?) AND id != ?', name, exceptId || '');
    if (dup) throw folderError(409, `Já existe uma bancada chamada ${name}.`);
    return name;
  }

  function sanitizePresetInstances(list) {
    if (!Array.isArray(list) || !list.length) throw folderError(400, 'Adicione ao menos uma instância na bancada.');
    if (list.length > 20) throw folderError(400, 'Uma bancada aceita até 20 instâncias.');
    return list.map((i) => ({
      provider: String(i?.provider || '').trim(),
      model: String(i?.model || '').trim(),
      effort: String(i?.effort || '').trim(),
      mode: ['pure', 'skills', 'full'].includes(i?.mode) ? i.mode : 'pure',
      skills: Array.isArray(i?.skills) ? i.skills.map((s) => String(s)).filter(Boolean) : [],
      plugins: Array.isArray(i?.plugins) ? i.plugins.map((p) => String(p)).filter(Boolean) : [],
      options: i?.options && typeof i.options === 'object' && !Array.isArray(i.options) ? i.options : {},
      ...(i?.variantLabel ? { variantLabel: String(i.variantLabel).slice(0, 60) } : {}),
    })).filter((i) => i.provider);
  }

  function sanitizePresetSettings(s) {
    if (!s || typeof s !== 'object' || Array.isArray(s)) return {};
    const out = {};
    for (const k of PRESET_SAFE_SETTINGS) if (k in s) out[k] = s[k];
    return out;
  }

  function rowToPreset(r) {
    if (!r) return null;
    return {
      id: r.id,
      name: r.name,
      description: r.description || '',
      instances: parseJson(r.instances_json, []),
      settings: parseJson(r.settings_json, {}),
      rules: r.rules ?? null,
      tags: parseJson(r.tags_json, []),
      isDefault: !!r.is_default,
      position: Number(r.position) || 0,
      usageCount: Number(r.usage_count) || 0,
      lastUsedAt: r.last_used_at || null,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    };
  }

  function listPresets() {
    return db.all('SELECT * FROM presets ORDER BY position ASC, usage_count DESC, created_at ASC').map(rowToPreset);
  }

  function getPreset(id) {
    if (!validId(id)) return null;
    return rowToPreset(db.get('SELECT * FROM presets WHERE id = ?', id));
  }

  function savePreset(spec, fixedId = null) {
    const existing = fixedId ? getPreset(fixedId) : null;
    if (fixedId && !existing) throw folderError(404, 'Bancada não encontrada.');
    const id = existing ? existing.id : (`pst-${crypto.randomBytes(4).toString('hex')}`);
    const name = 'name' in spec ? cleanPresetName(spec.name, id) : (existing ? existing.name : cleanPresetName(spec.name, id));
    const instances = 'instances' in spec ? sanitizePresetInstances(spec.instances) : (existing ? existing.instances : sanitizePresetInstances(spec.instances));
    if (!instances.length) throw folderError(400, 'Adicione ao menos uma instância válida.');
    const description = 'description' in spec ? String(spec.description || '').trim().slice(0, 200) : (existing?.description || '');
    const settings = 'settings' in spec ? sanitizePresetSettings(spec.settings) : (existing?.settings || {});
    const rules = 'rules' in spec ? (spec.rules == null ? null : String(spec.rules).slice(0, 50000)) : (existing?.rules ?? null);
    const tags = 'tags' in spec ? (Array.isArray(spec.tags) ? spec.tags.map((t) => cleanTagName(String(t))).slice(0, TAGS_PER_ITEM_MAX) : []) : (existing?.tags || []);
    const isDefault = 'isDefault' in spec ? !!spec.isDefault : !!existing?.isDefault;
    const now = new Date().toISOString();

    db.transaction(() => {
      if (isDefault) db.run('UPDATE presets SET is_default = 0 WHERE id != ?', id);
      if (existing) {
        db.run(
          `UPDATE presets SET name = ?, description = ?, instances_json = ?, settings_json = ?, rules = ?, tags_json = ?, is_default = ?, updated_at = ?
           WHERE id = ?`,
          name, description, JSON.stringify(instances), JSON.stringify(settings), rules, JSON.stringify(tags), isDefault ? 1 : 0, now, id
        );
      } else {
        const maxPos = db.get('SELECT COALESCE(MAX(position), -1) AS m FROM presets')?.m ?? -1;
        db.run(
          `INSERT INTO presets (id, name, description, instances_json, settings_json, rules, tags_json, is_default, position, usage_count, last_used_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, ?, ?)`,
          id, name, description, JSON.stringify(instances), JSON.stringify(settings), rules, JSON.stringify(tags), isDefault ? 1 : 0, maxPos + 1, now, now
        );
      }
    });
    return getPreset(id);
  }

  function deletePreset(id) {
    if (!validId(id)) return false;
    const res = db.run('DELETE FROM presets WHERE id = ?', id);
    return (res?.changes || 0) > 0;
  }

  function reorderPresets(ids) {
    if (!Array.isArray(ids)) throw folderError(400, 'Lista de ids inválida.');
    db.transaction(() => {
      const upd = db.prepare('UPDATE presets SET position = ? WHERE id = ?');
      ids.forEach((id, idx) => { if (validId(id)) upd.run(idx, id); });
    });
    return listPresets();
  }

  function recordPresetUsage(id) {
    if (!validId(id)) return null;
    const now = new Date().toISOString();
    db.run('UPDATE presets SET usage_count = usage_count + 1, last_used_at = ? WHERE id = ?', now, id);
    return getPreset(id);
  }

  // ---------------- PROMPTS PRÓPRIOS (custom_prompts) ----------------
  const CUSTOM_TYPES = new Set(['web', 'backend', 'data', 'calc', 'image', 'video', 'repo', 'sql']);
  function rowToCustomPrompt(r) {
    if (!r) return null;
    return {
      id: r.id,
      title: r.title,
      category: r.category || 'Personalizado',
      type: CUSTOM_TYPES.has(r.type) ? r.type : 'web',
      difficulty: r.difficulty || 'média',
      body: r.body || '',
      prompt: r.body || '',
      followUps: parseJson(r.follow_ups_json, []),
      checklist: parseJson(r.checklist_json, []),
      verifierKind: ['none', 'command', 'script'].includes(r.verifier_kind) ? r.verifier_kind : 'none',
      verifierConfig: parseJson(r.verifier_config_json, { steps: [] }),
      verifierScript: r.verifier_script || '',
      requires: parseJson(r.requires_json, []),
      tags: parseJson(r.tags_json, []),
      source: 'custom',
      editable: true,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    };
  }

  function listCustomPrompts() {
    return db.all('SELECT * FROM custom_prompts ORDER BY updated_at DESC, created_at DESC').map(rowToCustomPrompt);
  }

  function getCustomPrompt(id) {
    if (!validId(id)) return null;
    return rowToCustomPrompt(db.get('SELECT * FROM custom_prompts WHERE id = ?', id));
  }

  function nextCustomPromptId(title) {
    const base = 'custom-' + (String(title || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 36) || 'prompt');
    let candidate = base;
    for (let n = 2; db.get('SELECT 1 FROM custom_prompts WHERE id = ?', candidate); n++) {
      candidate = `${base}-${n}`;
    }
    return candidate;
  }

  function saveCustomPrompt(spec, fixedId = null) {
    if (!spec || typeof spec !== 'object' || Array.isArray(spec)) throw folderError(400, 'Dados do prompt inválidos.');
    const existing = fixedId ? getCustomPrompt(fixedId) : null;
    if (fixedId && !existing) throw folderError(404, 'Prompt personalizado não encontrado.');

    const title = ('title' in spec ? String(spec.title || '') : (existing?.title || '')).replace(/\s+/g, ' ').trim().slice(0, 100);
    if (!title) throw folderError(400, 'Informe o título do prompt.');
    const body = ('body' in spec ? String(spec.body ?? '') : ('prompt' in spec ? String(spec.prompt ?? '') : (existing?.body || ''))).trim().slice(0, 100000);
    if (!body) throw folderError(400, 'O texto do prompt não pode ficar vazio.');

    const category = ('category' in spec ? String(spec.category || 'Personalizado') : (existing?.category || 'Personalizado')).replace(/\s+/g, ' ').trim().slice(0, 40) || 'Personalizado';
    const rawType = 'type' in spec ? spec.type : existing?.type;
    const type = CUSTOM_TYPES.has(rawType) ? rawType : 'web';
    const difficulty = ('difficulty' in spec ? String(spec.difficulty || 'média') : (existing?.difficulty || 'média')).replace(/\s+/g, ' ').trim().slice(0, 24) || 'média';
    const followUps = 'followUps' in spec
      ? (Array.isArray(spec.followUps) ? spec.followUps : []).map((t) => String(t || '').trim().slice(0, 20000)).filter(Boolean).slice(0, 5)
      : (existing?.followUps || []);
    const checklist = 'checklist' in spec
      ? (Array.isArray(spec.checklist) ? spec.checklist : []).map((t) => String(t || '').trim().slice(0, 240)).filter(Boolean).slice(0, 40)
      : (existing?.checklist || []);
    const vkRaw = 'verifierKind' in spec ? spec.verifierKind : (existing?.verifierKind || 'none');
    const verifierKind = ['none', 'command', 'script'].includes(vkRaw) ? vkRaw : 'none';
    const verifierConfig = 'verifierConfig' in spec && spec.verifierConfig && typeof spec.verifierConfig === 'object'
      ? spec.verifierConfig
      : (existing?.verifierConfig || { steps: [] });
    const verifierScript = 'verifierScript' in spec
      ? String(spec.verifierScript || '').slice(0, 100000)
      : (existing?.verifierScript || '');
    const requires = 'requires' in spec
      ? (Array.isArray(spec.requires) ? spec.requires : []).map((r) => String(r || '').trim().slice(0, 32)).filter((r) => /^[a-z0-9._-]+$/i.test(r)).slice(0, 10)
      : (existing?.requires || []);
    const tags = 'tags' in spec
      ? (Array.isArray(spec.tags) ? spec.tags : []).map((t) => cleanTagName(String(t))).slice(0, TAGS_PER_ITEM_MAX)
      : (existing?.tags || []);

    const id = existing ? existing.id : nextCustomPromptId(title);
    const now = new Date().toISOString();
    if (existing) {
      db.run(
        `UPDATE custom_prompts
         SET title = ?, category = ?, type = ?, difficulty = ?, body = ?, follow_ups_json = ?, checklist_json = ?,
             verifier_kind = ?, verifier_config_json = ?, verifier_script = ?, requires_json = ?, tags_json = ?, updated_at = ?
         WHERE id = ?`,
        title, category, type, difficulty, body, JSON.stringify(followUps), JSON.stringify(checklist),
        verifierKind, JSON.stringify(verifierConfig), verifierScript, JSON.stringify(requires), JSON.stringify(tags), now, id
      );
    } else {
      db.run(
        `INSERT INTO custom_prompts (id, title, category, type, difficulty, body, follow_ups_json, checklist_json,
           verifier_kind, verifier_config_json, verifier_script, requires_json, tags_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        id, title, category, type, difficulty, body, JSON.stringify(followUps), JSON.stringify(checklist),
        verifierKind, JSON.stringify(verifierConfig), verifierScript, JSON.stringify(requires), JSON.stringify(tags), now, now
      );
    }
    return getCustomPrompt(id);
  }

  function deleteCustomPrompt(id) {
    if (!validId(id)) return false;
    const res = db.run('DELETE FROM custom_prompts WHERE id = ?', id);
    return (res?.changes || 0) > 0;
  }

  // ---------------- GUARDRAILS, ALERTAS E BASELINES ----------------
  function getGuardrailsConfig() {
    return normalizeGuardrailsConfig(getSetting('guardrails.config', null));
  }

  function setGuardrailsConfig(raw) {
    const clean = normalizeGuardrailsConfig(raw);
    return setSetting('guardrails.config', clean);
  }

  function rowToAlert(r) {
    if (!r) return null;
    return {
      id: r.id,
      runId: r.run_id || null,
      suiteId: r.suite_id || null,
      instanceId: r.instance_id || null,
      kind: r.kind,
      severity: r.severity,
      metric: r.metric || null,
      message: r.message,
      payload: parseJson(r.payload_json, {}),
      acknowledged: !!r.acknowledged,
      createdAt: r.created_at,
    };
  }

  function insertAlert({ runId = null, suiteId = null, instanceId = null, kind, severity = 'warning', metric = null, message, payload = {} }) {
    if (runId && suiteId == null) {
      const exists = db.get('SELECT 1 FROM runs WHERE id = ?', runId);
      if (!exists) runId = null;
    }
    const existing = db.get(
      `SELECT * FROM alerts_log
       WHERE COALESCE(run_id, '') = ? AND COALESCE(suite_id, '') = ? AND COALESCE(instance_id, '') = ?
         AND kind = ? AND COALESCE(metric, '') = ? AND acknowledged = 0
       LIMIT 1`,
      runId || '', suiteId || '', instanceId || '', kind, metric || ''
    );
    if (existing) return { alert: rowToAlert(existing), duplicate: true };
    const id = `alt-${crypto.randomBytes(5).toString('hex')}`;
    const now = new Date().toISOString();
    db.run(
      `INSERT INTO alerts_log (id, run_id, suite_id, instance_id, kind, severity, metric, message, payload_json, acknowledged, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`,
      id, runId || null, suiteId || null, instanceId || null, kind, severity === 'danger' ? 'danger' : 'warning',
      metric || null, String(message || '').slice(0, 500), JSON.stringify(payload || {}), now
    );
    return { alert: rowToAlert(db.get('SELECT * FROM alerts_log WHERE id = ?', id)), duplicate: false };
  }

  function listAlerts({ runId = null, unackedOnly = false, limit = 100 } = {}) {
    const cond = [];
    const params = [];
    if (runId) { cond.push('run_id = ?'); params.push(runId); }
    if (unackedOnly) cond.push('acknowledged = 0');
    const where = cond.length ? `WHERE ${cond.join(' AND ')}` : '';
    const cap = Math.max(1, Math.min(500, Math.round(Number(limit) || 100)));
    return db.all(`SELECT * FROM alerts_log ${where} ORDER BY created_at DESC LIMIT ?`, ...params, cap).map(rowToAlert);
  }

  function ackAlert(id) {
    if (!validId(id)) return null;
    db.run('UPDATE alerts_log SET acknowledged = 1 WHERE id = ?', id);
    return rowToAlert(db.get('SELECT * FROM alerts_log WHERE id = ?', id));
  }

  function rowToBaseline(r) {
    if (!r) return null;
    return {
      id: r.id,
      promptKey: r.prompt_key,
      configKey: r.config_key,
      runId: r.run_id,
      instanceId: r.instance_id,
      metrics: parseJson(r.metrics_json, {}),
      createdAt: r.created_at,
    };
  }

  function upsertBaseline({ promptKey, configKey, runId, instanceId, metrics }) {
    const id = `bsl-${crypto.randomBytes(5).toString('hex')}`;
    const now = new Date().toISOString();
    db.run(
      `INSERT INTO baselines (id, prompt_key, config_key, run_id, instance_id, metrics_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(prompt_key, config_key) DO UPDATE SET
         run_id = excluded.run_id,
         instance_id = excluded.instance_id,
         metrics_json = excluded.metrics_json,
         created_at = excluded.created_at`,
      id, String(promptKey), String(configKey), runId, instanceId, JSON.stringify(metrics || {}), now
    );
    return rowToBaseline(db.get('SELECT * FROM baselines WHERE prompt_key = ? AND config_key = ?', String(promptKey), String(configKey)));
  }

  function listBaselines({ promptKey = null } = {}) {
    if (promptKey) return db.all('SELECT * FROM baselines WHERE prompt_key = ? ORDER BY created_at DESC', String(promptKey)).map(rowToBaseline);
    return db.all('SELECT * FROM baselines ORDER BY created_at DESC').map(rowToBaseline);
  }

  function deleteBaseline(id) {
    if (!validId(id)) return false;
    return (db.run('DELETE FROM baselines WHERE id = ?', id)?.changes || 0) > 0;
  }

  // ---------------- ARENA PAIRWISE ----------------
  function rowToPairwiseVote(r) {
    if (!r) return null;
    return {
      id: r.id,
      runId: r.run_id,
      instA: r.inst_a,
      instB: r.inst_b,
      winner: r.winner,
      blind: !!r.blind,
      notes: r.notes || '',
      source: r.source || 'local',
      createdAt: r.created_at,
    };
  }

  function savePairwiseVote({ runId, instA, instB, winner, blind = true, notes = '', source = 'local' }) {
    if (!validId(runId) || !validId(instA) || !validId(instB) || instA === instB) {
      throw folderError(400, 'Instâncias inválidas para comparação.');
    }
    if (!['a', 'b', 'tie', 'both_bad'].includes(winner)) throw folderError(400, 'Veredito inválido.');
    const id = `vote-${crypto.randomBytes(5).toString('hex')}`;
    const now = new Date().toISOString();
    db.run(
      `INSERT INTO pairwise_votes (id, run_id, inst_a, inst_b, winner, blind, notes, source, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id, runId, instA, instB, winner, blind ? 1 : 0, String(notes || '').slice(0, 500), String(source || 'local').slice(0, 30), now
    );
    return rowToPairwiseVote(db.get('SELECT * FROM pairwise_votes WHERE id = ?', id));
  }

  function deletePairwiseVote(runId, voteId) {
    if (!validId(runId) || !validId(voteId)) return false;
    return (db.run('DELETE FROM pairwise_votes WHERE run_id = ? AND id = ?', runId, voteId)?.changes || 0) > 0;
  }

  function listRunPairwiseVotes(runId) {
    if (!validId(runId)) return [];
    return db.all('SELECT * FROM pairwise_votes WHERE run_id = ? ORDER BY created_at ASC', runId).map(rowToPairwiseVote);
  }

  function listAllPairwiseVotes(filters = {}) {
    const rows = db.all(
      `SELECT pv.*, r.prompt AS r_prompt, r.prompt_id AS r_prompt_id, r.prompt_ref_json AS r_prompt_ref_json, r.created_at AS r_created_at,
              ia.provider AS a_provider, ia.provider_label AS a_provider_label, ia.model AS a_model, ia.model_label AS a_model_label, ia.effort AS a_effort, ia.mode AS a_mode, ia.extra_json AS a_extra_json,
              ib.provider AS b_provider, ib.provider_label AS b_provider_label, ib.model AS b_model, ib.model_label AS b_model_label, ib.effort AS b_effort, ib.mode AS b_mode, ib.extra_json AS b_extra_json
       FROM pairwise_votes pv
       JOIN runs r ON r.id = pv.run_id
       JOIN instances ia ON ia.run_id = pv.run_id AND ia.id = pv.inst_a
       JOIN instances ib ON ib.run_id = pv.run_id AND ib.id = pv.inst_b
       ORDER BY pv.created_at ASC`
    );
    const tagsMap = getTagsMap('run');
    const cutoffMs = filters.period ? (Date.now() - Number(filters.period) * 86400000) : null;
    const out = [];

    for (const r of rows) {
      const pRef = parseJson(r.r_prompt_ref_json, null);
      const runTags = tagsMap.get(r.run_id) || [];
      if (filters.tag && !runTags.some((tg) => tg.toLowerCase() === String(filters.tag).toLowerCase())) continue;
      if (filters.prompt && promptKeyOf({ promptRef: pRef, prompt: r.r_prompt }) !== filters.prompt && r.r_prompt_id !== filters.prompt) continue;
      if (filters.category && (pRef?.type || 'livre') !== filters.category) continue;
      if (cutoffMs && Date.parse(r.r_created_at) < cutoffMs) continue;

      const extraA = parseJson(r.a_extra_json, {});
      const extraB = parseJson(r.b_extra_json, {});
      const aInst = { provider: r.a_provider, providerLabel: r.a_provider_label, model: r.a_model, modelLabel: r.a_model_label, effort: r.a_effort, mode: r.a_mode, skills: extraA.skills || [] };
      const bInst = { provider: r.b_provider, providerLabel: r.b_provider_label, model: r.b_model, modelLabel: r.b_model_label, effort: r.b_effort, mode: r.b_mode, skills: extraB.skills || [] };
      if (filters.provider && aInst.provider !== filters.provider && bInst.provider !== filters.provider) continue;

      out.push({
        vote: rowToPairwiseVote(r),
        aKey: configKeyOf(aInst),
        bKey: configKeyOf(bInst),
        aInst,
        bInst,
      });
    }
    return out;
  }

  function normalizeScheduleKind(v) {
    const s = String(v || '').trim();
    if (s === 'nightly_window' || s === 'window') return 'window';
    if (s === 'on_quota_reset' || s === 'at_time') return s;
    throw folderError(400, 'Tipo de agendamento inválido.');
  }

  function normalizeMissedPolicy(v) {
    const s = String(v || 'pause').trim();
    if (s === 'run_on_boot' || s === 'run_now') return 'run_now';
    if (s === 'skip' || s === 'pause') return s;
    throw folderError(400, 'Política para atraso inválida.');
  }

  function rowToScheduledJob(r) {
    if (!r) return null;
    const scheduleKind = r.schedule_kind === 'nightly_window' ? 'window' : r.schedule_kind;
    const missedPolicy = r.missed_policy === 'run_on_boot' ? 'run_now' : (r.missed_policy || 'pause');
    return {
      id: r.id,
      title: r.title || '',
      kind: r.kind,
      payload: parseJson(r.payload_json, {}),
      scheduleKind,
      scheduledAt: r.scheduled_at || null,
      windowStart: r.window_start || null,
      windowEnd: r.window_end || null,
      quotaPolicy: parseJson(r.quota_policy_json, {}),
      missedPolicy,
      status: r.status,
      nextCheckAt: r.next_check_at || null,
      resultRunId: r.result_run_id || null,
      resultSuiteId: r.result_suite_id || null,
      lastError: r.last_error || '',
      createdAt: r.created_at,
      startedAt: r.started_at || null,
      finishedAt: r.finished_at || null,
    };
  }

  function createScheduledJob({
    title = '',
    kind,
    payload,
    scheduleKind,
    scheduledAt = null,
    windowStart = null,
    windowEnd = null,
    quotaPolicy = {},
    missedPolicy = 'pause',
    status = 'pending',
    nextCheckAt = null,
  } = {}) {
    if (!['run', 'suite'].includes(kind)) throw folderError(400, 'Tipo de execução agendada inválido.');
    const normKind = normalizeScheduleKind(scheduleKind);
    const normMissed = normalizeMissedPolicy(missedPolicy);
    if (!['pending', 'waiting_quota', 'waiting_window', 'running', 'paused', 'done', 'cancelled', 'failed'].includes(status)) {
      throw folderError(400, 'Status de agendamento inválido.');
    }
    const id = `sched-${crypto.randomBytes(5).toString('hex')}`;
    const createdAt = new Date().toISOString();
    db.run(
      `INSERT INTO scheduled_jobs (
         id, title, kind, payload_json, schedule_kind, scheduled_at, window_start, window_end,
         quota_policy_json, missed_policy, status, next_check_at, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      String(title || '').trim().slice(0, 140),
      kind,
      JSON.stringify(payload || {}),
      normKind,
      scheduledAt ? String(scheduledAt) : null,
      windowStart ? String(windowStart) : null,
      windowEnd ? String(windowEnd) : null,
      JSON.stringify(quotaPolicy || {}),
      normMissed,
      status,
      nextCheckAt ? String(nextCheckAt) : null,
      createdAt
    );
    return rowToScheduledJob(db.get('SELECT * FROM scheduled_jobs WHERE id = ?', id));
  }

  function getScheduledJob(id) {
    if (!validId(id)) return null;
    return rowToScheduledJob(db.get('SELECT * FROM scheduled_jobs WHERE id = ?', id));
  }

  function listScheduledJobs() {
    return db.all('SELECT * FROM scheduled_jobs ORDER BY created_at DESC').map(rowToScheduledJob);
  }

  function updateScheduledJob(id, patch = {}) {
    if (!validId(id)) return null;
    const existing = db.get('SELECT * FROM scheduled_jobs WHERE id = ?', id);
    if (!existing) return null;
    const colMap = {
      title: 'title',
      status: 'status',
      scheduledAt: 'scheduled_at',
      windowStart: 'window_start',
      windowEnd: 'window_end',
      nextCheckAt: 'next_check_at',
      resultRunId: 'result_run_id',
      resultSuiteId: 'result_suite_id',
      lastError: 'last_error',
      startedAt: 'started_at',
      finishedAt: 'finished_at',
    };
    const sets = [];
    const params = [];
    for (const [key, col] of Object.entries(colMap)) {
      if (!Object.prototype.hasOwnProperty.call(patch, key)) continue;
      let val = patch[key];
      if (key === 'lastError' || key === 'title') val = String(val || '');
      sets.push(`${col} = ?`);
      params.push(val);
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'quotaPolicy')) {
      sets.push('quota_policy_json = ?');
      params.push(JSON.stringify(patch.quotaPolicy || {}));
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'payload')) {
      sets.push('payload_json = ?');
      params.push(JSON.stringify(patch.payload || {}));
    }
    if (sets.length) {
      params.push(id);
      db.run(`UPDATE scheduled_jobs SET ${sets.join(', ')} WHERE id = ?`, ...params);
    }
    return getScheduledJob(id);
  }

  function deleteScheduledJob(id) {
    if (!validId(id)) return false;
    return (db.run('DELETE FROM scheduled_jobs WHERE id = ?', id)?.changes || 0) > 0;
  }

  function listAuthorizedGitRepos() {
    const raw = getSetting('git.repos', []);
    return Array.isArray(raw) ? raw.filter((r) => r && typeof r.id === 'string' && typeof r.path === 'string') : [];
  }

  function getAuthorizedGitRepo(id) {
    if (!validId(id)) return null;
    return listAuthorizedGitRepos().find((r) => r.id === id) || null;
  }

  function saveAuthorizedGitRepo({ id, name, path: repoPath, defaultBranch = '', lastHeadSha = '' } = {}) {
    const p = String(repoPath || '').trim();
    if (!p) throw folderError(400, 'Caminho do repositório inválido.');
    const list = listAuthorizedGitRepos();
    const existing = list.find((r) => (id && r.id === id) || r.path === p);
    const now = new Date().toISOString();
    const entry = {
      id: existing?.id || (id && validId(id) ? id : `repo-${crypto.randomBytes(5).toString('hex')}`),
      name: String(name || p.split(/[\\/]/).filter(Boolean).pop() || 'Repositório').trim().slice(0, 80),
      path: p,
      defaultBranch: String(defaultBranch || existing?.defaultBranch || ''),
      lastHeadSha: String(lastHeadSha || existing?.lastHeadSha || ''),
      addedAt: existing?.addedAt || now,
      updatedAt: now,
    };
    const next = existing ? list.map((r) => (r.id === existing.id ? entry : r)) : [entry, ...list];
    setSetting('git.repos', next);
    return entry;
  }

  function deleteAuthorizedGitRepo(id) {
    if (!validId(id)) return false;
    const list = listAuthorizedGitRepos();
    const next = list.filter((r) => r.id !== id);
    if (next.length === list.length) return false;
    setSetting('git.repos', next);
    return true;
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
    listTags,
    createTag,
    deleteTag,
    getItemTags,
    getTagsMap,
    setItemTags,
    listPresets,
    getPreset,
    savePreset,
    deletePreset,
    reorderPresets,
    recordPresetUsage,
    listCustomPrompts,
    getCustomPrompt,
    saveCustomPrompt,
    deleteCustomPrompt,
    getGuardrailsConfig,
    setGuardrailsConfig,
    insertAlert,
    listAlerts,
    ackAlert,
    upsertBaseline,
    listBaselines,
    deleteBaseline,
    savePairwiseVote,
    deletePairwiseVote,
    listRunPairwiseVotes,
    listAllPairwiseVotes,
    createScheduledJob,
    getScheduledJob,
    listScheduledJobs,
    updateScheduledJob,
    deleteScheduledJob,
    listAuthorizedGitRepos,
    getAuthorizedGitRepo,
    saveAuthorizedGitRepo,
    deleteAuthorizedGitRepo,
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
