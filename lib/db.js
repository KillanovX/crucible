// Camada de banco SQLite (node:sqlite nativo no Node 22+/Electron 35+).
// Mantém WAL mode, migrações versionadas por PRAGMA user_version, backup consistente (VACUUM INTO) e checagem de integridade.
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const CURRENT_VERSION = 6;
const REQUIRED_TABLES = ['app_settings', 'suites', 'runs', 'instances', 'folders', 'folder_items', 'shares', 'quota_log', 'pricing_cache'];

const MIGRATIONS = {
  1: `
    CREATE TABLE IF NOT EXISTS app_settings (
      key         TEXT PRIMARY KEY,
      value_json  TEXT NOT NULL,
      updated_at  TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS suites (
      id                      TEXT PRIMARY KEY,
      name                    TEXT NOT NULL,
      prompt_ids_json         TEXT NOT NULL,
      rules                   TEXT NOT NULL DEFAULT '',
      settings_json           TEXT NOT NULL,
      instances_template_json TEXT NOT NULL,
      created_at              TEXT NOT NULL,
      cancelled_at            TEXT
    );

    CREATE TABLE IF NOT EXISTS runs (
      id                TEXT PRIMARY KEY,
      suite_id          TEXT REFERENCES suites(id) ON DELETE SET NULL,
      name              TEXT,
      prompt            TEXT NOT NULL,
      prompt_id         TEXT,
      prompt_ref_json   TEXT,
      follow_ups_json   TEXT NOT NULL DEFAULT '[]',
      rules             TEXT NOT NULL DEFAULT '',
      settings_json     TEXT NOT NULL,
      quota_json        TEXT NOT NULL DEFAULT '{}',
      agy_quota_json    TEXT,
      probe_json        TEXT,
      held              INTEGER NOT NULL DEFAULT 0,
      workspace_purged  INTEGER NOT NULL DEFAULT 0,
      workspace_bytes   INTEGER NOT NULL DEFAULT 0,
      created_at        TEXT NOT NULL,
      finished_at       TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_runs_created_at ON runs(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_runs_suite_id   ON runs(suite_id);

    CREATE TABLE IF NOT EXISTS instances (
      run_id             TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
      id                 TEXT NOT NULL,
      position           INTEGER NOT NULL,
      grp                TEXT NOT NULL,
      rep                INTEGER NOT NULL DEFAULT 1,
      rep_total          INTEGER NOT NULL DEFAULT 1,
      provider           TEXT NOT NULL,
      provider_label     TEXT NOT NULL,
      model              TEXT NOT NULL,
      model_label        TEXT NOT NULL,
      effort             TEXT NOT NULL DEFAULT '',
      mode               TEXT NOT NULL DEFAULT 'pure',
      billing            TEXT,
      isolation          TEXT,
      isolation_verified INTEGER NOT NULL DEFAULT 0,
      status             TEXT NOT NULL,
      score              REAL,
      notes              TEXT NOT NULL DEFAULT '',
      duration_ms        INTEGER,
      api_duration_ms    INTEGER,
      turns              INTEGER,
      tokens_in          INTEGER NOT NULL DEFAULT 0,
      tokens_out         INTEGER NOT NULL DEFAULT 0,
      cache_read         INTEGER NOT NULL DEFAULT 0,
      cache_write_5m     INTEGER NOT NULL DEFAULT 0,
      cache_write_1h     INTEGER NOT NULL DEFAULT 0,
      thinking_tokens    INTEGER NOT NULL DEFAULT 0,
      cost_usd           REAL,
      cost_estimate      REAL,
      started_at         TEXT,
      finished_at        TEXT,
      extra_json         TEXT NOT NULL DEFAULT '{}',
      PRIMARY KEY (run_id, id)
    );
    CREATE INDEX IF NOT EXISTS idx_instances_provider_model ON instances(provider, model);
    CREATE INDEX IF NOT EXISTS idx_instances_status         ON instances(status);

    CREATE TABLE IF NOT EXISTS folders (
      id          TEXT PRIMARY KEY,
      name        TEXT NOT NULL UNIQUE COLLATE NOCASE,
      position    INTEGER NOT NULL DEFAULT 0,
      created_at  TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS folder_items (
      folder_id   TEXT NOT NULL REFERENCES folders(id) ON DELETE CASCADE,
      item_type   TEXT NOT NULL CHECK(item_type IN ('run', 'suite')),
      item_id     TEXT NOT NULL,
      position    INTEGER NOT NULL DEFAULT 0,
      added_at    TEXT NOT NULL,
      PRIMARY KEY (item_type, item_id)
    );
    CREATE INDEX IF NOT EXISTS idx_folder_items_folder ON folder_items(folder_id);

    CREATE TABLE IF NOT EXISTS shares (
      id           TEXT PRIMARY KEY,
      run_id       TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
      blind        INTEGER NOT NULL DEFAULT 0,
      voting       INTEGER NOT NULL DEFAULT 0,
      include_logs INTEGER NOT NULL DEFAULT 0,
      url          TEXT,
      folder       TEXT,
      file         TEXT,
      expires_at   TEXT,
      revoked      INTEGER NOT NULL DEFAULT 0,
      revoked_at   TEXT,
      mapping_json TEXT,
      created_at   TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_shares_run_id ON shares(run_id);

    CREATE TABLE IF NOT EXISTS quota_log (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      provider     TEXT NOT NULL,
      captured_at  TEXT NOT NULL,
      source       TEXT NOT NULL DEFAULT 'auto',
      run_id       TEXT,
      instance_id  TEXT,
      payload_json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_quota_log_provider_at ON quota_log(provider, captured_at DESC);

    CREATE TABLE IF NOT EXISTS pricing_cache (
      key          TEXT PRIMARY KEY,
      synced_at    TEXT NOT NULL,
      payload_json TEXT NOT NULL
    );
  `,
  2: `
    CREATE TABLE IF NOT EXISTS remote_devices (
      id                TEXT PRIMARY KEY,
      name              TEXT NOT NULL,
      model             TEXT NOT NULL DEFAULT '',
      platform          TEXT NOT NULL DEFAULT 'android',
      token_hash        TEXT NOT NULL,
      relay_token_hash  TEXT NOT NULL,
      e2e_key_b64       TEXT NOT NULL,
      created_at        TEXT NOT NULL,
      last_seen_at      TEXT,
      last_transport    TEXT,
      revoked_at        TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_remote_devices_token_hash ON remote_devices(token_hash);
  `,
  3: `
    CREATE TABLE IF NOT EXISTS tags (
      id          TEXT PRIMARY KEY,
      name        TEXT NOT NULL UNIQUE COLLATE NOCASE,
      created_at  TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS item_tags (
      tag_id      TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
      item_type   TEXT NOT NULL CHECK(item_type IN ('run', 'suite')),
      item_id     TEXT NOT NULL,
      added_at    TEXT NOT NULL,
      PRIMARY KEY (tag_id, item_type, item_id)
    );
    CREATE INDEX IF NOT EXISTS idx_item_tags_item ON item_tags(item_type, item_id);
    CREATE INDEX IF NOT EXISTS idx_item_tags_tag  ON item_tags(tag_id);

    CREATE TABLE IF NOT EXISTS presets (
      id              TEXT PRIMARY KEY,
      name            TEXT NOT NULL UNIQUE COLLATE NOCASE,
      description     TEXT NOT NULL DEFAULT '',
      instances_json  TEXT NOT NULL,
      settings_json   TEXT NOT NULL DEFAULT '{}',
      rules           TEXT,
      tags_json       TEXT NOT NULL DEFAULT '[]',
      is_default      INTEGER NOT NULL DEFAULT 0,
      position        INTEGER NOT NULL DEFAULT 0,
      usage_count     INTEGER NOT NULL DEFAULT 0,
      last_used_at    TEXT,
      created_at      TEXT NOT NULL,
      updated_at      TEXT NOT NULL
    );
  `,
  4: `
    CREATE TABLE IF NOT EXISTS custom_prompts (
      id                    TEXT PRIMARY KEY,
      title                 TEXT NOT NULL,
      category              TEXT NOT NULL DEFAULT 'Personalizado',
      type                  TEXT NOT NULL DEFAULT 'web',
      difficulty            TEXT NOT NULL DEFAULT 'média',
      body                  TEXT NOT NULL,
      follow_ups_json       TEXT NOT NULL DEFAULT '[]',
      checklist_json        TEXT NOT NULL DEFAULT '[]',
      verifier_kind         TEXT NOT NULL DEFAULT 'none' CHECK(verifier_kind IN ('none', 'command', 'script')),
      verifier_config_json  TEXT NOT NULL DEFAULT '{}',
      verifier_script       TEXT NOT NULL DEFAULT '',
      requires_json         TEXT NOT NULL DEFAULT '[]',
      tags_json             TEXT NOT NULL DEFAULT '[]',
      created_at            TEXT NOT NULL,
      updated_at            TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_custom_prompts_updated ON custom_prompts(updated_at DESC);
  `,
  5: `
    CREATE TABLE IF NOT EXISTS alerts_log (
      id            TEXT PRIMARY KEY,
      run_id        TEXT REFERENCES runs(id) ON DELETE CASCADE,
      suite_id      TEXT REFERENCES suites(id) ON DELETE CASCADE,
      instance_id   TEXT,
      kind          TEXT NOT NULL CHECK(kind IN ('budget_warn', 'budget_limit', 'quota_limit', 'regression')),
      severity      TEXT NOT NULL CHECK(severity IN ('warning', 'danger')),
      metric        TEXT,
      message       TEXT NOT NULL,
      payload_json  TEXT NOT NULL DEFAULT '{}',
      acknowledged  INTEGER NOT NULL DEFAULT 0,
      created_at    TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_alerts_run     ON alerts_log(run_id);
    CREATE INDEX IF NOT EXISTS idx_alerts_created ON alerts_log(created_at DESC);

    CREATE TABLE IF NOT EXISTS baselines (
      id            TEXT PRIMARY KEY,
      prompt_key    TEXT NOT NULL,
      config_key    TEXT NOT NULL,
      run_id        TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
      instance_id   TEXT NOT NULL,
      metrics_json  TEXT NOT NULL,
      created_at    TEXT NOT NULL,
      UNIQUE(prompt_key, config_key)
    );

    CREATE TABLE IF NOT EXISTS pairwise_votes (
      id          TEXT PRIMARY KEY,
      run_id      TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
      inst_a      TEXT NOT NULL,
      inst_b      TEXT NOT NULL,
      winner      TEXT NOT NULL CHECK(winner IN ('a', 'b', 'tie', 'both_bad')),
      blind       INTEGER NOT NULL DEFAULT 1,
      notes       TEXT NOT NULL DEFAULT '',
      source      TEXT NOT NULL DEFAULT 'local',
      created_at  TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_pairwise_run  ON pairwise_votes(run_id);
    CREATE INDEX IF NOT EXISTS idx_pairwise_pair ON pairwise_votes(run_id, inst_a, inst_b);
  `,
  6: `
    CREATE TABLE IF NOT EXISTS scheduled_jobs (
      id                TEXT PRIMARY KEY,
      title             TEXT NOT NULL DEFAULT '',
      kind              TEXT NOT NULL CHECK(kind IN ('run', 'suite')),
      payload_json      TEXT NOT NULL,
      schedule_kind     TEXT NOT NULL CHECK(schedule_kind IN ('on_quota_reset', 'at_time', 'window', 'nightly_window')),
      scheduled_at      TEXT,
      window_start      TEXT,
      window_end        TEXT,
      quota_policy_json TEXT NOT NULL DEFAULT '{}',
      missed_policy     TEXT NOT NULL DEFAULT 'run_now' CHECK(missed_policy IN ('run_now', 'run_on_boot', 'skip', 'pause')),
      status            TEXT NOT NULL CHECK(status IN ('pending', 'waiting_quota', 'waiting_window', 'running', 'paused', 'done', 'cancelled', 'failed')),
      next_check_at     TEXT,
      result_run_id     TEXT,
      result_suite_id   TEXT,
      last_error        TEXT NOT NULL DEFAULT '',
      created_at        TEXT NOT NULL,
      started_at        TEXT,
      finished_at       TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_sched_status ON scheduled_jobs(status);
    CREATE INDEX IF NOT EXISTS idx_sched_next   ON scheduled_jobs(next_check_at);
  `,
};

function sqlLiteral(s) {
  return `'${String(s).replace(/'/g, "''")}'`;
}

function integrityCheck(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return { ok: false, error: 'Arquivo de backup não encontrado.' };
  let raw;
  try {
    raw = new DatabaseSync(filePath, { readOnly: true });
    const row = raw.prepare('PRAGMA integrity_check').get();
    const res = row?.integrity_check;
    if (res !== 'ok') return { ok: false, error: `Integridade inválida: ${res || 'falha'}` };
    const tables = new Set(raw.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((r) => r.name));
    const missing = REQUIRED_TABLES.filter((t) => !tables.has(t));
    if (missing.length) return { ok: false, error: `Backup incompatível (tabelas ausentes: ${missing.join(', ')})` };
    const uv = raw.prepare('PRAGMA user_version').get()?.user_version ?? 0;
    if (uv < 1) return { ok: false, error: 'Versão de schema do backup inválida.' };
    return { ok: true, userVersion: uv };
  } catch (e) {
    return { ok: false, error: e.message };
  } finally {
    try { raw?.close(); } catch {}
  }
}

function openDb(dbPath) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const raw = new DatabaseSync(dbPath);
  raw.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');

  let txDepth = 0;
  let closed = false;

  const transaction = (fn) => {
    if (txDepth > 0) return fn();
    txDepth++;
    raw.exec('BEGIN IMMEDIATE');
    try {
      const out = fn();
      raw.exec('COMMIT');
      return out;
    } catch (e) {
      try { raw.exec('ROLLBACK'); } catch {}
      throw e;
    } finally {
      txDepth--;
    }
  };

  const versionRow = raw.prepare('PRAGMA user_version').get();
  let cur = Number(versionRow?.user_version || 0);
  if (cur < CURRENT_VERSION) {
    transaction(() => {
      for (let v = cur + 1; v <= CURRENT_VERSION; v++) {
        if (MIGRATIONS[v]) raw.exec(MIGRATIONS[v]);
      }
      raw.exec(`PRAGMA user_version = ${CURRENT_VERSION}`);
    });
  }

  return {
    path: dbPath,
    raw,
    exec: (sql) => raw.exec(sql),
    prepare: (sql) => raw.prepare(sql),
    run: (sql, ...params) => raw.prepare(sql).run(...params),
    get: (sql, ...params) => raw.prepare(sql).get(...params),
    all: (sql, ...params) => raw.prepare(sql).all(...params),
    transaction,
    checkpoint() {
      if (closed) return;
      try { raw.exec('PRAGMA wal_checkpoint(TRUNCATE)'); } catch {}
    },
    backupTo(destPath) {
      fs.mkdirSync(path.dirname(destPath), { recursive: true });
      fs.rmSync(destPath, { force: true });
      raw.exec(`VACUUM INTO ${sqlLiteral(path.resolve(destPath))}`);
    },
    close() {
      if (closed) return;
      closed = true;
      try { raw.exec('PRAGMA wal_checkpoint(TRUNCATE)'); } catch {}
      raw.close();
    },
  };
}

module.exports = { openDb, integrityCheck, CURRENT_VERSION, REQUIRED_TABLES };
