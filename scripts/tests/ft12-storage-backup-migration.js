// FT-12: limpeza de workspace preservando métricas, estatísticas de disco, backup (.db e .zip), restore e importação legada idempotente.
const { cleanup, makeCopy, makeRun, checker, sleep, fs, path } = require('./_helper');
const os = require('os');
const { createServer } = require('../../server');
const { openDb } = require('../../lib/db');
const { createStore } = require('../../lib/store');

(async () => {
  const t = checker('FT-12: purge-workspace, storage stats, backup/restore e migração legada');
  const app = makeCopy();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'crucible-ft12-data-'));
  const legacyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'crucible-ft12-legacy-'));
  const bkpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'crucible-ft12-bkp-'));

  process.env.CRUCIBLE_STARTUP_QUOTA = '0';

  // Provider fake para testar bloqueio 409 durante execução ativa
  const pf = path.join(app, 'providers.json');
  const prov = JSON.parse(fs.readFileSync(pf, 'utf8'));
  const fakeScript = path.join(app, 'fake-sleep.js');
  fs.writeFileSync(fakeScript, 'process.stdin.resume(); setTimeout(() => process.exit(0), 60000);');
  prov.fake = { label: 'Fake', command: process.execPath, shell: false, promptVia: 'stdin', args: [fakeScript], models: [], efforts: [] };
  fs.writeFileSync(pf, JSON.stringify(prov));

  // Cria uma run pronta diretamente no dataDir antes de subir (não usamos seed automático porque isDesktop=true)
  // Vamos iniciar o servidor com isDesktop: true para garantir que NÃO haja seed automático e testar tudo via API + migração manual!
  const srv = createServer({ rootDir: app, resourcesDir: app, dataDir, port: 0, previewPort: 0, isDesktop: true });
  await srv.start();
  const baseUrl = `http://127.0.0.1:${srv.getPort()}`;

  const req = async (method, urlPath, body) => {
    const r = await fetch(`${baseUrl}${urlPath}`, {
      method,
      headers: {
        Origin: baseUrl,
        'Content-Type': 'application/json',
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await r.text();
    let data = text;
    try { data = JSON.parse(text); } catch {}
    return { status: r.status, data };
  };

  try {
    // Seed manual controlado de 1 run concluída com arquivos em workspaces/ e logs/
    const runId = '2026-11-28_1000-purge-test';
    const wsInstDir = path.join(srv.getWorkspacesDir(), runId, 'c1');
    const logRunDir = path.join(srv.getLogsDir(), runId);
    fs.mkdirSync(wsInstDir, { recursive: true });
    fs.mkdirSync(logRunDir, { recursive: true });
    fs.writeFileSync(path.join(wsInstDir, 'index.html'), '<h1>Ola Crucible</h1>'.repeat(50));
    fs.writeFileSync(path.join(logRunDir, 'c1.log'), 'linha de log\n'.repeat(30));

    srv.store.saveRun({
      id: runId,
      name: 'Run para Purge',
      prompt: 'Crie uma pagina de teste',
      rules: '',
      settings: { permissions: 'full', timeoutMin: 10, schedule: 'parallel' },
      createdAt: '2026-11-28T10:00:00.000Z',
      finishedAt: '2026-11-28T10:01:00.000Z',
      workspaceBytes: 1500,
      instances: [{
        id: 'c1',
        group: 'g1',
        rep: 1,
        repTotal: 1,
        provider: 'claude',
        providerLabel: 'Claude Code',
        model: 'claude-sonnet-4-6',
        modelLabel: 'Claude Sonnet 4.6',
        effort: 'medium',
        mode: 'pure',
        status: 'done',
        durationMs: 12000,
        tokensIn: 1000,
        tokensOut: 500,
        costUsd: 0.1234,
        score: 9.5,
        notes: 'Muito bom',
        outputs: [{ path: 'index.html', kind: 'html', size: 1000 }],
        entry: 'index.html',
      }],
    });
    srv.reloadFromStore();

    // 1. Storage stats inicial
    let r = await req('GET', '/api/storage');
    t.ok('GET /api/storage retorna tamanhos e contagens', r.status === 200 && r.data.sizes?.db > 0 && r.data.sizes?.workspaces > 0 && r.data.counts?.runs === 1, JSON.stringify(r.data));

    // 2. Purge workspace preservando métricas/custos/notas
    r = await req('POST', `/api/runs/${runId}/purge-workspace`, {});
    t.ok('POST /api/runs/:id/purge-workspace retorna 200 e workspacePurged=true', r.status === 200 && r.data.workspacePurged === true, JSON.stringify(r.data));
    t.ok('pasta workspaces/<runId> e logs/<runId> foram removidas do disco', !fs.existsSync(path.join(srv.getWorkspacesDir(), runId)) && !fs.existsSync(logRunDir));

    const runAfter = await req('GET', `/api/runs/${runId}`);
    t.ok('GET /api/runs/:id mantém metricas, custo e nota apos purge', runAfter.status === 200 && runAfter.data.workspacePurged === true && runAfter.data.instances[0].costUsd === 0.1234 && runAfter.data.instances[0].score === 9.5 && runAfter.data.instances[0].notes === 'Muito bom');

    const histAfter = await req('GET', '/api/history');
    t.ok('GET /api/history preserva custo, tokens e nota apos purge', histAfter.status === 200 && histAfter.data.rows.some((x) => x.runId === runId && x.costUsd === 0.1234 && x.score === 9.5));

    const shareBlocked = await req('POST', `/api/runs/${runId}/share`, { blind: true });
    t.ok('compartilhar benchmark com workspace limpo retorna 409', shareBlocked.status === 409, `status ${shareBlocked.status}`);

    // 3. Bloqueio 409 durante execução ativa
    const activeRun = await req('POST', '/api/runs', { prompt: 'rodando', instances: [{ provider: 'fake', mode: 'pure' }], settings: { measureQuota: false } });
    t.ok('cria run ativa fake para testar bloqueio 409', activeRun.status === 200 && !!activeRun.data?.id);
    if (activeRun.data?.id) {
      await sleep(250);
      const p409 = await req('POST', `/api/runs/${activeRun.data.id}/purge-workspace`, {});
      t.ok('purge durante execucao ativa é bloqueado com 409', p409.status === 409, `status ${p409.status}`);
      const r409 = await req('POST', '/api/storage/restore', { sourcePath: path.join(bkpDir, 'none.db') });
      t.ok('restore durante execucao ativa é bloqueado com 409', r409.status === 409, `status ${r409.status}`);
      const instId = activeRun.data.instances[0].id;
      await req('POST', `/api/runs/${activeRun.data.id}/${instId}/cancel`, {});
      for (let i = 0; i < 40 && srv.hasActiveRuns(); i++) await sleep(100);
      await req('DELETE', `/api/runs/${activeRun.data.id}`);
    }

    // 4. Backup (.db e .zip) + alteração + Restore + Pre-restore snapshot
    const folderCreated = await req('POST', '/api/folders', { name: 'Antes Backup' });
    t.ok('cria pasta Antes Backup antes do snapshot', folderCreated.status === 200);

    const dbBkpPath = path.join(bkpDir, 'snap.db');
    const zipBkpPath = path.join(bkpDir, 'snap.zip');
    const bkpDbRes = await req('POST', '/api/storage/backup', { destPath: dbBkpPath, includeWorkspaces: false });
    t.ok('POST /api/storage/backup (.db) gera snapshot consistente', bkpDbRes.status === 200 && fs.existsSync(dbBkpPath) && bkpDbRes.data.bytes > 0, JSON.stringify(bkpDbRes.data));

    const bkpZipRes = await req('POST', '/api/storage/backup', { destPath: zipBkpPath, includeWorkspaces: true });
    t.ok('POST /api/storage/backup (.zip) gera pacote com workspaces', bkpZipRes.status === 200 && fs.existsSync(zipBkpPath) && bkpZipRes.data.bytes > 0, JSON.stringify(bkpZipRes.data));

    // Modifica estado apos o backup
    await req('POST', '/api/folders', { name: 'Depois Backup' });
    await req('DELETE', `/api/runs/${runId}`);
    const afterDelete = await req('GET', `/api/runs/${runId}`);
    t.ok('run excluída apos backup não existe mais no banco ativo', afterDelete.status === 404);

    // Arquivo inválido retorna 400
    const badPath = path.join(bkpDir, 'corrompido.db');
    fs.writeFileSync(badPath, 'nao sou sqlite');
    const badRestore = await req('POST', '/api/storage/restore', { sourcePath: badPath });
    t.ok('restore de arquivo invalido retorna 400', badRestore.status === 400, `status ${badRestore.status}`);

    // Restore válido do .zip (ou .db)
    const okRestore = await req('POST', '/api/storage/restore', { sourcePath: zipBkpPath });
    t.ok('POST /api/storage/restore (.zip) restaura com sucesso e gera pre-restore snapshot', okRestore.status === 200 && fs.existsSync(okRestore.data.preRestoreBackup), JSON.stringify(okRestore.data));

    const restoredRun = await req('GET', `/api/runs/${runId}`);
    const restoredFolders = await req('GET', '/api/folders');
    t.ok('dados restaurados voltam ao estado exato do backup', restoredRun.status === 200 && restoredFolders.data.folders.some((f) => f.name === 'Antes Backup') && !restoredFolders.data.folders.some((f) => f.name === 'Depois Backup'));

    // 5. Importador legado somente leitura e idempotente
    makeRun(legacyDir, 'legacy-run-1', { name: 'Legado 1', createdAt: '2026-10-01T10:00:00.000Z' });
    fs.mkdirSync(path.join(legacyDir, 'runs', 'legacy-run-1', 'c1'), { recursive: true });
    fs.writeFileSync(path.join(legacyDir, 'runs', 'legacy-run-1', 'c1', 'out.html'), '<p>Legado</p>');
    fs.mkdirSync(path.join(legacyDir, 'runs', 'legacy-run-1', 'logs'), { recursive: true });
    fs.writeFileSync(path.join(legacyDir, 'runs', 'legacy-run-1', 'logs', 'c1.log'), 'log legado');
    fs.mkdirSync(path.join(legacyDir, 'suites'), { recursive: true });
    fs.writeFileSync(path.join(legacyDir, 'suites', 'legacy-suite-1.json'), JSON.stringify({ id: 'legacy-suite-1', name: 'Suite Legada', createdAt: '2026-10-01T09:00:00.000Z', promptIds: ['p1'], runIds: ['legacy-run-1'], instances: [], settings: {} }));
    fs.mkdirSync(path.join(legacyDir, 'data', 'verify', 'legacy-run-1'), { recursive: true });
    fs.writeFileSync(path.join(legacyDir, 'data', 'verify', 'legacy-run-1', 'verify.js'), '// verify');
    fs.writeFileSync(path.join(legacyDir, 'data', 'folders.json'), JSON.stringify({
      folders: [{ id: 'aabbccdd', name: 'Pasta Legada', order: 0, createdAt: '2026-10-01T10:00:00.000Z', items: [{ type: 'run', id: 'legacy-run-1' }] }],
    }));
    fs.writeFileSync(path.join(legacyDir, 'data', 'quota-log.jsonl'), [
      JSON.stringify({ provider: 'claude', at: '2026-10-01T10:00:00.000Z', windows: {} }),
      JSON.stringify({ provider: 'codex', at: '2026-10-01T10:05:00.000Z', windows: {} }),
    ].join('\n') + '\n');
    const legacyBeforeHash = fs.readFileSync(path.join(legacyDir, 'runs', 'legacy-run-1', 'run.json'), 'utf8');

    const mig1 = await req('POST', '/api/storage/migrate-legacy', { sourceDir: legacyDir });
    t.ok('1a importacao legada importa run, suite, pasta e cotas', mig1.status === 200 && mig1.data.imported?.runs === 1 && mig1.data.imported?.suites === 1 && mig1.data.imported?.folders === 1 && mig1.data.imported?.quotaEntries === 2, JSON.stringify(mig1.data));
    t.ok('arquivos gerados e verify do legado foram copiados para o dataDir ativo', fs.existsSync(path.join(srv.getWorkspacesDir(), 'legacy-run-1', 'c1', 'out.html')) && fs.existsSync(path.join(srv.getVerifyDir(), 'legacy-run-1', 'verify.js')));
    t.ok('pasta de origem legada não foi modificada (somente leitura)', fs.readFileSync(path.join(legacyDir, 'runs', 'legacy-run-1', 'run.json'), 'utf8') === legacyBeforeHash);

    const mig2 = await req('POST', '/api/storage/migrate-legacy', { sourceDir: legacyDir });
    t.ok('2a importacao legada é 100% idempotente (0 duplicados)', mig2.status === 200 && mig2.data.imported?.runs === 0 && mig2.data.imported?.suites === 0 && mig2.data.imported?.folders === 0 && mig2.data.imported?.quotaEntries === 0 && mig2.data.skipped?.runs === 1, JSON.stringify(mig2.data));

    const checkDb = openDb(path.join(dataDir, 'crucible.db'));
    const qCount = checkDb.get('SELECT COUNT(*) AS n FROM quota_log')?.n;
    checkDb.close();
    t.ok('quota_log não duplicou após 2a importação', qCount === 2, `qCount=${qCount}`);
  } finally {
    await srv.close();
    await cleanup(app);
    fs.rmSync(dataDir, { recursive: true, force: true });
    fs.rmSync(legacyDir, { recursive: true, force: true });
    fs.rmSync(bkpDir, { recursive: true, force: true });
    t.end();
  }
})();
