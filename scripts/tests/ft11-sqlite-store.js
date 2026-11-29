// FT-11: camada de persistência SQLite (lib/db.js e lib/store.js) — migrações, CRUD, constraints, purge-workspace e backup/integridade.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { openDb, integrityCheck, CURRENT_VERSION } = require('../../lib/db');
const { createStore } = require('../../lib/store');
const { checker } = require('./_helper');

const t = checker('FT-11: camada SQLite (lib/db.js e lib/store.js)');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'crucible-ft11-'));
const dbPath = path.join(tmp, 'crucible.db');
const bakPath = path.join(tmp, 'backup.db');

let db;
try {
  // 1. Abertura, WAL e user_version = 1
  db = openDb(dbPath);
  const uv = db.get('PRAGMA user_version')?.user_version;
  const jm = db.get('PRAGMA journal_mode')?.journal_mode;
  const fk = db.get('PRAGMA foreign_keys')?.foreign_keys;
  t.ok('migração inicial aplica PRAGMA user_version = 1', uv === CURRENT_VERSION, `user_version=${uv}`);
  t.ok('journal_mode = wal e foreign_keys = 1', jm === 'wal' && fk === 1, `jm=${jm} fk=${fk}`);

  const store = createStore({ db });

  // 2. App settings
  store.setSetting('ui.theme', 'dark');
  store.patchSettings({ 'ui.livePreviews': false, 'ui.lastForm': { prompt: 'oi', repeats: 2 } });
  const allCfg = store.getAllSettings();
  t.ok('app_settings persiste tema e objetos JSON', allCfg['ui.theme'] === 'dark' && allCfg['ui.livePreviews'] === false && allCfg['ui.lastForm']?.repeats === 2, JSON.stringify(allCfg));
  store.setSetting('ui.theme', null);
  t.ok('setSetting(null) remove chave', store.getSetting('ui.theme', 'def') === 'def');

  // 3. Suite + Runs + Instances + Shares (round-trip)
  const suiteObj = {
    id: 'suite-1',
    name: 'Minha Suíte',
    createdAt: '2026-11-28T10:00:00.000Z',
    promptIds: ['01-pricing-card', '02-landing-page'],
    rules: '# regras',
    settings: { permissions: 'full', timeoutMin: 20, schedule: 'parallel' },
    instances: [{ provider: 'claude', model: 'claude-sonnet-5-5', effort: 'high', mode: 'pure', skills: [] }],
    runIds: ['run-1'],
  };
  store.saveSuite(suiteObj);

  const runObj = {
    id: 'run-1',
    suiteId: 'suite-1',
    name: 'Landing Café',
    prompt: 'Crie uma landing page',
    promptId: '02-landing-page',
    promptRef: { id: '02-landing-page', title: 'Landing page', category: 'Web', type: 'web', checklist: ['a', 'b'] },
    followUps: ['Agora deixe responsivo'],
    rules: '# regras',
    settings: { permissions: 'full', timeoutMin: 20, schedule: 'parallel', repeats: 1 },
    createdAt: '2026-11-28T10:05:00.000Z',
    finishedAt: '2026-11-28T10:07:00.000Z',
    quota: { start: { at: '2026-11-28T10:05:00.000Z' } },
    agyQuota: { start: { pools: {} }, end: null },
    probe: { at: '2026-11-28T10:07:01.000Z', costUsd: 0.012 },
    workspaceBytes: 4096,
    instances: [
      {
        id: 'claude--sonnet--pure',
        group: 'claude--sonnet--pure',
        slot: 0,
        rep: 1,
        repTotal: 1,
        provider: 'claude',
        providerLabel: 'Claude Code',
        model: 'claude-sonnet-5-5',
        modelLabel: 'Sonnet 5.5',
        effort: 'high',
        mode: 'pure',
        skills: [],
        plugins: [],
        options: { fast: true },
        isolation: 'strict',
        isolationVerified: true,
        leaks: [],
        status: 'done',
        score: 9.5,
        notes: 'Muito bom',
        durationMs: 12000,
        apiDurationMs: 9000,
        turns: 2,
        tokensIn: 1200,
        tokensOut: 800,
        usage: { input: 1200, cacheRead: 300, cacheWrite5m: 100, cacheWrite1h: 0, output: 800, thinking: 50 },
        costUsd: 0.045,
        costEstimate: 0.04,
        startedAt: '2026-11-28T10:05:01.000Z',
        endedAt: '2026-11-28T10:05:13.000Z',
        outputs: [{ kind: 'html', path: 'index.html' }],
        verify: { status: 'done', passed: 2, total: 2, checks: [] },
      },
      {
        id: 'codex--gpt--pure',
        group: 'codex--gpt--pure',
        slot: 1,
        rep: 1,
        repTotal: 1,
        provider: 'codex',
        providerLabel: 'Codex CLI',
        model: 'gpt-5-codex',
        modelLabel: 'GPT-5 Codex',
        effort: 'medium',
        mode: 'pure',
        skills: [],
        status: 'running',
      },
    ],
    shares: [
      { id: 'sh01', blind: false, voting: false, includeLogs: true, folder: 'f1', file: 'f1.zip', createdAt: '2026-11-28T10:08:00.000Z', mapping: { x: 'claude--sonnet--pure' } },
    ],
  };
  store.saveRun(runObj);

  const loaded = store.getRun('run-1');
  t.ok('getRun faz round-trip completo de run, instâncias e shares',
    loaded?.id === 'run-1'
    && loaded.suiteId === 'suite-1'
    && loaded.followUps?.[0] === 'Agora deixe responsivo'
    && loaded.instances.length === 2
    && loaded.instances[0].score === 9.5
    && loaded.instances[0].usage?.cacheRead === 300
    && loaded.instances[0].options?.fast === true
    && loaded.shares?.length === 1
    && loaded.shares[0].mapping?.x === 'claude--sonnet--pure',
    JSON.stringify({ insts: loaded?.instances?.length, score: loaded?.instances?.[0]?.score })
  );

  // 4. recoverInterruptedRuns
  const rec = store.recoverInterruptedRuns();
  const afterRec = store.getRun('run-1');
  t.ok('recoverInterruptedRuns marca instância running como interrupted', rec.includes('run-1') && afterRec.instances[1].status === 'interrupted');

  // 5. markWorkspacePurged preserva métricas/custos/notas
  store.markWorkspacePurged('run-1');
  const purged = store.getRun('run-1');
  t.ok('markWorkspacePurged marca flag e preserva custo/nota/tokens',
    purged.workspacePurged === true
    && purged.workspaceBytes === 0
    && purged.instances[0].costUsd === 0.045
    && purged.instances[0].score === 9.5
    && purged.instances[0].notes === 'Muito bom'
  );

  // 6. Pastas e constraints
  const f1 = store.createFolder('Clientes');
  const f2 = store.createFolder('Testes');
  let dupErr = null;
  try { store.createFolder('clientes'); } catch (e) { dupErr = e; }
  t.ok('pasta duplicada case-insensitive rejeitada com 409', dupErr?.status === 409);

  store.moveFolderItem('run', 'run-1', f1.id);
  store.moveFolderItem('run', 'run-1', f2.id); // deve sair de f1 e ir para f2
  const flist = store.listFolders((type, id) => (type === 'run' ? store.hasRun(id) : store.hasSuite(id)));
  t.ok('item pertence a no máximo uma pasta',
    flist.find((f) => f.id === f1.id).items.length === 0
    && flist.find((f) => f.id === f2.id).items.length === 1
  );
  store.deleteFolder(f2.id);
  t.ok('excluir pasta preserva o benchmark no banco', store.hasRun('run-1') && store.listFolders().length === 1);

  // 7. Quota log e pricing cache
  store.appendQuota('claude', { at: '2026-11-28T10:00:00.000Z', status: 'allowed', startup: true });
  store.appendQuota('claude', { at: '2026-11-28T10:10:00.000Z', status: 'rejected', poll: true });
  store.appendQuota('codex', { at: '2026-11-28T10:05:00.000Z', planType: 'plus' });
  const latestQ = store.getLatestQuotas();
  t.ok('getLatestQuotas retorna última entrada por provider', latestQ.claude?.status === 'rejected' && latestQ.codex?.planType === 'plus');

  store.setPricingCache({ syncedAt: '2026-11-28T10:00:00.000Z', source: 'openrouter', models: { 'x': { input: 1, output: 2 } } });
  t.ok('pricing_cache persiste e restaura JSON', store.getPricingCache()?.models?.x?.input === 1);

  // 8. Backup via VACUUM INTO + integrityCheck
  db.backupTo(bakPath);
  const ic = integrityCheck(bakPath);
  t.ok('backupTo (VACUUM INTO) passa no integrityCheck', ic.ok === true && ic.userVersion === CURRENT_VERSION, JSON.stringify(ic));

  // Arquivo inválido deve falhar no integrityCheck
  const badFile = path.join(tmp, 'bad.db');
  fs.writeFileSync(badFile, 'not a sqlite file');
  t.ok('integrityCheck rejeita arquivo inválido', integrityCheck(badFile).ok === false);

  // 9. deleteRun cascades instances/shares and cleans folder_items
  store.moveFolderItem('run', 'run-1', f1.id);
  store.deleteRun('run-1');
  const remInst = db.get('SELECT COUNT(*) AS n FROM instances WHERE run_id = ?', 'run-1')?.n;
  const remShare = db.get('SELECT COUNT(*) AS n FROM shares WHERE run_id = ?', 'run-1')?.n;
  const remFi = db.get("SELECT COUNT(*) AS n FROM folder_items WHERE item_type = 'run' AND item_id = ?", 'run-1')?.n;
  t.ok('deleteRun limpa instances, shares e folder_items em cascata', remInst === 0 && remShare === 0 && remFi === 0);

  db.close();
} catch (e) {
  t.ok('execução sem exceção', false, e && e.stack ? e.stack : String(e));
} finally {
  try { db?.close(); } catch {}
  fs.rmSync(tmp, { recursive: true, force: true });
}
t.end();
