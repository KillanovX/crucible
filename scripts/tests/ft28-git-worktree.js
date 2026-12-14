// FT-28: Benchmarks em repositório Git real via `git worktree` (isolamento, preservação do repo original,
// captura de .patch/gitResult, verifyCmd, criação de branch segura, limpeza zero-órfãos e bloqueio remoto).
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { decodePairingUri, decryptJson } = require('../../lib/remote-crypto');
const { createServer } = require('../../server');
const { addFakeProvider, checker, cleanup, makeCopy, waitFor } = require('./_helper');

function git(cwd, args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', shell: false }).trim();
}

function httpJson(baseUrl, method, reqPath, { headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(reqPath, baseUrl);
    const data = body !== undefined ? JSON.stringify(body) : null;
    const h = { origin: baseUrl, ...headers };
    if (data !== null) {
      h['content-type'] = 'application/json';
      h['content-length'] = Buffer.byteLength(data);
    }
    const req = http.request({ hostname: u.hostname, port: u.port, path: u.pathname + u.search, method, headers: h }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = JSON.parse(text); } catch {}
        resolve({ status: res.statusCode, data: json, raw: text });
      });
    });
    req.on('error', reject);
    if (data !== null) req.write(data);
    req.end();
  });
}

(async () => {
  const t = checker('FT-28: benchmarks em repositório Git via git worktree');
  const app = makeCopy();
  addFakeProvider(app);
  const repoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'crucible-ft28-repo-'));
  let srv = null;

  try {
    git(repoDir, ['init']);
    git(repoDir, ['config', 'user.name', 'Test User']);
    git(repoDir, ['config', 'user.email', 'test@crucible.local']);
    fs.writeFileSync(path.join(repoDir, 'README.md'), '# Repo Teste\n');
    fs.writeFileSync(path.join(repoDir, 'CLAUDE.md'), '# Regras Originais do Repo\n');
    git(repoDir, ['add', '-A']);
    git(repoDir, ['commit', '-m', 'Initial commit']);
    const origBranch = git(repoDir, ['rev-parse', '--abbrev-ref', 'HEAD']);
    const origHeadSha = git(repoDir, ['rev-parse', 'HEAD']);

    srv = createServer({
      rootDir: app,
      resourcesDir: app,
      dataDir: path.join(app, 'data'),
      port: 0,
      previewPort: 0,
    });
    await srv.start();
    const baseUrl = `http://127.0.0.1:${srv.getPort()}`;

    // 1. Inspecionar e autorizar repositório
    const inspRes = await httpJson(baseUrl, 'POST', '/api/git/inspect', { body: { path: repoDir } });
    t.ok('POST /api/git/inspect inspeciona repo válido', inspRes.status === 200 && inspRes.data?.headSha === origHeadSha && inspRes.data?.hasRuleFiles?.claude === true, inspRes.raw);

    const addRes = await httpJson(baseUrl, 'POST', '/api/git/repos', { body: { path: repoDir, name: 'ProjetoDemo' } });
    t.ok('POST /api/git/repos autoriza repo', addRes.status === 201 && !!addRes.data?.id, addRes.raw);
    const repoId = addRes.data.id;

    const listLocal = await httpJson(baseUrl, 'GET', '/api/git/repos');
    t.ok('GET /api/git/repos local inclui path', listLocal.status === 200 && listLocal.data?.repos?.some((r) => r.id === repoId && !!r.path));

    // 2. Habilitar LAN remoto para validar segurança remota (omissão de path e bloqueio 403 de repoPath cru)
    const cfgRemote = await httpJson(baseUrl, 'POST', '/api/remote/config', { body: { enabled: true, machineName: 'Host Git', lanPort: 0, relayMode: 'off' } });
    t.ok('LAN remoto ativado para teste de isolamento Git', cfgRemote.status === 200 && cfgRemote.data?.lanListening);
    const lanUrl = `http://127.0.0.1:${cfgRemote.data.lanPort}`;
    const offer = (await httpJson(baseUrl, 'POST', '/api/remote/pair', { body: {} })).data;
    const parsedOffer = decodePairingUri(offer.uri);
    const pairRes = await httpJson(lanUrl, 'POST', '/api/remote/pair/complete', {
      body: { offerId: parsedOffer.offerId, offerSecret: parsedOffer.offerSecret, deviceName: 'Android Teste' },
    });
    const creds = decryptJson(pairRes.data, parsedOffer.e2eKey, parsedOffer.offerId);
    const remoteHeaders = { authorization: `Bearer ${creds.deviceToken}`, 'content-type': 'application/json' };

    const listRemote = await httpJson(lanUrl, 'GET', '/api/git/repos', { headers: remoteHeaders });
    const remoteEntry = listRemote.data?.repos?.find((r) => r.id === repoId);
    t.ok('GET /api/git/repos remoto omite path absoluto', listRemote.status === 200 && !!remoteEntry && !('path' in remoteEntry));

    const blockedRawPath = await httpJson(lanUrl, 'POST', '/api/runs', {
      headers: remoteHeaders,
      body: {
        prompt: 'Tentativa caminho arbitrário',
        instances: [{ provider: 'fake', model: 'fake-1', effort: '', mode: 'pure', skills: [] }],
        settings: { gitRepo: { repoPath: repoDir } },
      },
    });
    t.ok('POST /api/runs remoto com repoPath arbitrário retorna 403', blockedRawPath.status === 403, `status=${blockedRawPath.status}`);

    // 3. Rodar benchmark com 2 instâncias em paralelo + verifyCmd sobre worktrees independentes
    const verifyCmd = 'node -e "const fs=require(\'fs\');if(!fs.existsSync(\'index.html\'))process.exit(1)"';
    const runRes = await httpJson(baseUrl, 'POST', '/api/runs', {
      body: {
        prompt: 'Gerar index.html em worktree Git',
        instances: [
          { provider: 'fake', model: 'fake-1', effort: '', mode: 'pure', skills: [] },
          { provider: 'fake', model: 'fake-2', effort: '', mode: 'pure', skills: [] },
        ],
        settings: {
          permissions: 'edits',
          timeoutMin: 2,
          repeats: 1,
          schedule: 'parallel',
          measureQuota: false,
          gitRepo: { repoId, ref: 'HEAD', includeDirty: false, rulesStrategy: 'preserve_repo', verifyCmd },
        },
      },
    });
    t.ok('benchmark Git criado com baseSha único', runRes.status === 200 && runRes.data?.settings?.gitRepo?.baseSha === origHeadSha, runRes.raw);
    const runId = runRes.data.id;

    const finished = await waitFor(async () => {
      const r = await httpJson(baseUrl, 'GET', `/api/runs/${runId}`);
      const d = r.data;
      if (!d?.finishedAt) return null;
      return d.instances.every((i) => i.verify?.status === 'done') ? d : null;
    }, 15000);
    t.ok('ambas instâncias concluíram e passaram no verifyCmd', !!finished && finished.instances.every((i) => i.status === 'done' && i.verify?.passed === 1));

    // Repositório original permanece intacto
    t.ok('repo original permanece limpo (git status vazio)', git(repoDir, ['status', '--porcelain']) === '');

    // Worktrees preservaram CLAUDE.md original e capturaram gitResult + .patch
    const instA = finished.instances[0];
    const wsClaude = fs.readFileSync(path.join(srv.getWorkspacesDir(), runId, instA.id, 'CLAUDE.md'), 'utf8');
    t.ok('rulesStrategy preserve_repo manteve CLAUDE.md original', wsClaude.includes('Regras Originais do Repo'));
    t.ok('gitResult capturado automaticamente em finalize()', !!instA.gitResult && instA.gitResult.filesChanged >= 1 && instA.gitResult.insertions >= 1, JSON.stringify(instA.gitResult));

    const diffRes = await httpJson(baseUrl, 'GET', `/api/runs/${runId}/${instA.id}/git-diff`);
    t.ok('GET /api/runs/:id/:instId/git-diff retorna .patch unificado', diffRes.status === 200 && typeof diffRes.data?.patch === 'string' && diffRes.data.patch.includes('index.html'));

    // 4. Criar branch a partir do worktree sem mover HEAD do repo principal
    const applyRes = await httpJson(baseUrl, 'POST', `/api/runs/${runId}/${instA.id}/git-apply`, { body: { branchName: 'crucible/win-ft28' } });
    t.ok('POST git-apply cria branch no repo original sem mover HEAD', applyRes.status === 200 && applyRes.data?.branch === 'crucible/win-ft28' && git(repoDir, ['rev-parse', 'HEAD']) === origHeadSha && git(repoDir, ['rev-parse', '--abbrev-ref', 'HEAD']) === origBranch, applyRes.raw);

    // Worktree foi desanexado, permitindo checkout da branch no repo original
    git(repoDir, ['checkout', 'crucible/win-ft28']);
    const hasIndexOnBranch = fs.existsSync(path.join(repoDir, 'index.html'));
    git(repoDir, ['checkout', origBranch]);
    t.ok('checkout da branch criada funciona livremente no repo principal', hasIndexOnBranch);

    // Bloqueio remoto de inspect e git-apply
    const blkInspect = await httpJson(lanUrl, 'POST', '/api/git/inspect', { headers: remoteHeaders, body: { path: repoDir } });
    const blkApply = await httpJson(lanUrl, 'POST', `/api/runs/${runId}/${instA.id}/git-apply`, { headers: remoteHeaders, body: { branchName: 'crucible/x' } });
    t.ok('rotas locais /api/git/inspect e git-apply bloqueadas com 403 no remoto', blkInspect.status === 403 && blkApply.status === 403);

    // 5. purge-workspace remove todos os worktrees (zero órfãos)
    const purgeRes = await httpJson(baseUrl, 'POST', `/api/runs/${runId}/purge-workspace`, { body: {} });
    const wtAfterPurge = (git(repoDir, ['worktree', 'list', '--porcelain']).match(/^worktree /gm) || []).length;
    t.ok('purge-workspace deixa zero worktrees órfãos no repo principal', purgeRes.status === 200 && wtAfterPurge === 1, `wtCount=${wtAfterPurge}`);

    // 6. DELETE /api/runs/:id remove worktrees sem deixar órfãos
    const run2Res = await httpJson(baseUrl, 'POST', '/api/runs', {
      body: {
        prompt: 'Segundo benchmark Git para deleteRun',
        instances: [{ provider: 'fake', model: 'fake-1', effort: '', mode: 'pure', skills: [] }],
        settings: { permissions: 'edits', timeoutMin: 2, repeats: 1, schedule: 'parallel', measureQuota: false, gitRepo: { repoId } },
      },
    });
    const run2Id = run2Res.data.id;
    await waitFor(async () => {
      const r = await httpJson(baseUrl, 'GET', `/api/runs/${run2Id}`);
      return r.data?.finishedAt ? r.data : null;
    }, 15000);
    const delRes = await httpJson(baseUrl, 'DELETE', `/api/runs/${run2Id}`, { body: {} });
    const wtAfterDel = (git(repoDir, ['worktree', 'list', '--porcelain']).match(/^worktree /gm) || []).length;
    t.ok('DELETE /api/runs/:id deixa zero worktrees órfãos', delRes.status === 200 && wtAfterDel === 1, `wtCount=${wtAfterDel}`);
  } finally {
    if (srv) await srv.close();
    await cleanup(app);
    try { fs.rmSync(repoDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch {}
    t.end();
  }
})();
