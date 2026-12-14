// FT-22: Editor de prompts próprios e verificadores declarativos/script, fixtures, CR-05 isolation, duplicação de biblioteca e backup/restore.
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { decodePairingUri, decryptJson } = require('../../lib/remote-crypto');
const { addFakeProvider, api, checker, cleanup, makeCopy, startServer, stopServer, waitFor } = require('./_helper');

function httpReq(baseUrl, method, reqPath, { headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(reqPath, baseUrl);
    const req = http.request(
      { hostname: u.hostname, port: u.port, path: u.pathname + u.search, method, headers },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try { json = JSON.parse(text); } catch {}
          resolve({ status: res.statusCode, headers: res.headers, body: text, json });
        });
      }
    );
    req.on('error', reject);
    if (body !== undefined) req.write(typeof body === 'string' ? body : JSON.stringify(body));
    req.end();
  });
}

const t = checker('FT-22: editor de prompts próprios e verificadores customizados');

(async () => {
  const app = makeCopy();
  addFakeProvider(app);
  const srv = await startServer(app, { CRUCIBLE_TEST_SECRET: 'xyz123secret' });
  try {
    // 1. Rejeita path traversal em check de arquivo
    const badFile = await api('POST', '/api/custom-prompts', {
      title: 'Traversal inválido',
      body: 'Teste',
      verifierKind: 'command',
      verifierConfig: { steps: [{ name: 'Escapar', kind: 'file', path: '../outside.txt', minBytes: 1 }] },
    });
    t.ok('rejeita path traversal em verifierConfig.steps com 403', badFile.status === 403, `status=${badFile.status}`);

    // 2. Cria prompt próprio com verificador declarativo (comando + arquivo)
    const created = await api('POST', '/api/custom-prompts', {
      title: 'Landing Page Customizada',
      category: 'Personalizado',
      type: 'web',
      difficulty: 'média',
      tags: ['custom', 'teste'],
      body: 'Crie um index.html limpo e funcional.',
      followUps: ['Adicione rodapé acessível'],
      checklist: ['Possui index.html não vazio'],
      verifierKind: 'command',
      verifierConfig: {
        steps: [
          {
            name: 'Arquivo index.html via Node',
            kind: 'command',
            command: `node -e "process.exit(require('fs').existsSync('index.html') ? 0 : 1)"`,
            expectedExitCode: 0,
            timeoutSec: 30,
          },
          {
            name: 'index.html com conteúdo mínimo',
            kind: 'file',
            path: 'index.html',
            minBytes: 10,
            mustBeValidJson: false,
          },
        ],
      },
    });
    t.ok(
      'POST /api/custom-prompts cria prompt customizado',
      created.status === 201 && created.data?.id?.startsWith('custom-') && created.data.editable === true,
      JSON.stringify(created.data)
    );
    const cpId = created.data.id;

    // 3. Anexa fixture inicial e bloqueia traversal em fixture
    const badFx = await api('POST', `/api/custom-prompts/${cpId}/fixtures`, { path: '../../evil.txt', content: 'x' });
    t.ok('bloqueia path traversal ao enviar fixture', badFx.status === 403 || badFx.status === 400);

    const okFx = await api('POST', `/api/custom-prompts/${cpId}/fixtures`, {
      path: 'seed.txt',
      content: Buffer.from('dado inicial do fixture', 'utf8').toString('base64'),
      encoding: 'base64',
    });
    t.ok('POST /api/custom-prompts/:id/fixtures grava seed.txt', okFx.status === 200 && okFx.data?.fixtures?.some((f) => f.path === 'seed.txt'));

    // 4. Aparece mesclado em /api/prompts
    const merged = await api('GET', '/api/prompts');
    const foundMerged = (merged.data || []).find((x) => x.id === cpId);
    t.ok(
      'GET /api/prompts mescla prompt customizado com fixtures e verify=true',
      !!foundMerged && foundMerged.source === 'custom' && foundMerged.verify === true && foundMerged.fixtures.includes('seed.txt')
    );

    // 5. test-verifier em pasta vazia (espera 0/2 checks aprovados)
    const emptyTest = await api('POST', `/api/custom-prompts/${cpId}/test-verifier`, { mode: 'empty', withFixtures: true });
    t.ok(
      'test-verifier em pasta vazia executa checks isolados e retorna 0/2',
      emptyTest.status === 200 && emptyTest.data.ok === true && emptyTest.data.passed === 0 && emptyTest.data.total === 2,
      JSON.stringify(emptyTest.data)
    );

    // 6. CR-05: test-verifier NÃO vaza variáveis secretas de process.env
    const leakTest = await api('POST', '/api/custom-prompts/draft/test-verifier', {
      mode: 'empty',
      verifierKind: 'command',
      verifierConfig: {
        steps: [{
          name: 'Checa isolamento env',
          kind: 'command',
          command: `node -e "const s=process.env.CRUCIBLE_TEST_SECRET||'CLEAN'; console.log('SECRET='+s); process.exit(s==='CLEAN'?0:1)"`,
          expectedExitCode: 0,
        }],
      },
    });
    t.ok(
      'CR-05: verifyEnv não vaza CRUCIBLE_TEST_SECRET ao verificador customizado',
      leakTest.status === 200 && leakTest.data.ok === true && leakTest.data.passed === 1,
      JSON.stringify(leakTest.data)
    );

    // 7. Export e Import Markdown roundtrip
    const mdRes = await api('GET', `/api/custom-prompts/${cpId}/export?format=json`);
    t.ok('GET /api/custom-prompts/:id/export gera Markdown compatível', mdRes.status === 200 && /=== CHECKLIST ===/.test(mdRes.data?.markdown || ''));
    const impRes = await api('POST', '/api/custom-prompts/import-md', { markdown: mdRes.data.markdown, save: false });
    t.ok('POST /api/custom-prompts/import-md extrai título, corpo e checklist', impRes.status === 200 && impRes.data?.parsed?.title === 'Landing Page Customizada' && impRes.data?.parsed?.checklist?.length === 1);

    // 8. Rodar benchmark real usando promptId customizado via Fake CLI
    const runRes = await api('POST', '/api/runs', {
      promptId: cpId,
      prompt: created.data.body,
      instances: [{ provider: 'fake', model: 'fake-1', effort: '', mode: 'pure', skills: [] }],
      settings: { permissions: 'edits', timeoutMin: 2, repeats: 1, schedule: 'parallel', measureQuota: false },
    });
    t.ok('POST /api/runs aceita promptId customizado', runRes.status === 200 && !!runRes.data?.id);
    const runId = runRes.data.id;
    const finished = await waitFor(async () => {
      const r = await api('GET', `/api/runs/${runId}`);
      const inst = r.data?.instances?.[0];
      return inst && inst.status === 'done' && inst.verify?.status === 'done' ? r.data : null;
    }, 15000);
    const inst0 = finished?.instances?.[0];
    const wsSeed = path.join(app, 'runs', runId, inst0?.id || '', 'seed.txt');
    t.ok(
      'benchmark com prompt próprio copia fixtures e passa 2/2 no verificador congelado',
      !!finished && inst0.verify.passed === 2 && inst0.verify.total === 2 && fs.existsSync(wsSeed),
      JSON.stringify(inst0?.verify)
    );

    // 9. Duplicação de prompt embutido -> customizado editável
    const builtin = (merged.data || []).find((x) => x.source === 'builtin');
    const dupRes = await api('POST', `/api/custom-prompts/${encodeURIComponent(builtin.id)}/duplicate`, {});
    t.ok(
      'duplicar prompt embutido cria custom-* editável preservando título e prompt',
      dupRes.status === 201 && dupRes.data?.id?.startsWith('custom-') && dupRes.data.editable === true && dupRes.data.body === builtin.prompt
    );

    // 10. Acesso remoto: leitura permitida, criação/edição/test-verifier bloqueados com 403
    const baseUrl = `http://127.0.0.1:${require('./_helper').state.port}`;
    const rCfg = await api('POST', '/api/remote/config', { enabled: true, lanPort: 0, relayMode: 'none' });
    const lanUrl = `http://127.0.0.1:${rCfg.data.lanPort}`;
    const pair = await api('POST', '/api/remote/pair', {});
    const offer = decodePairingUri(pair.data.uri);
    const paired = await httpReq(lanUrl, 'POST', '/api/remote/pair/complete', {
      headers: { 'content-type': 'application/json' },
      body: { offerId: offer.offerId, offerSecret: offer.offerSecret, deviceName: 'Cell' },
    });
    const creds = decryptJson(paired.json, offer.e2eKey, offer.offerId);
    const lanHdr = { authorization: `Bearer ${creds.deviceToken}`, 'content-type': 'application/json' };
    const rGet = await httpReq(lanUrl, 'GET', '/api/custom-prompts', { headers: lanHdr });
    const rPost = await httpReq(lanUrl, 'POST', '/api/custom-prompts', { headers: lanHdr, body: { title: 'x', body: 'y' } });
    const rTest = await httpReq(lanUrl, 'POST', `/api/custom-prompts/${cpId}/test-verifier`, { headers: lanHdr, body: { mode: 'empty' } });
    t.ok(
      'controle remoto lê GET /api/custom-prompts (200) e recebe 403 em escrita e test-verifier',
      rGet.status === 200 && rPost.status === 403 && rTest.status === 403,
      `get=${rGet.status} post=${rPost.status} test=${rTest.status}`
    );

    // 11. Backup .zip -> Delete -> Restore preserva custom_prompts e fixtures
    const bkpPath = path.join(os.tmpdir(), `ft22-bkp-${Date.now()}.zip`);
    const bkp = await api('POST', '/api/storage/backup', { includeWorkspaces: true, destPath: bkpPath });
    t.ok('backup .zip criado com sucesso', bkp.status === 200 && fs.existsSync(bkpPath));
    const delRes = await api('DELETE', `/api/custom-prompts/${cpId}`);
    t.ok('DELETE /api/custom-prompts/:id remove prompt antes do restore', delRes.status === 200 && delRes.data.ok === true);
    const rst = await api('POST', '/api/storage/restore', { sourcePath: bkpPath });
    fs.rmSync(bkpPath, { force: true });
    t.ok('restore .zip concluído', rst.status === 200 && rst.data.ok === true);
    const afterRestore = await api('GET', `/api/custom-prompts/${cpId}`);
    t.ok(
      'restore preserva custom_prompts e fixtures no SQLite + disco',
      afterRestore.status === 200 && afterRestore.data.title === 'Landing Page Customizada' && afterRestore.data.fixtures.includes('seed.txt')
    );
  } finally {
    await stopServer(srv);
    await cleanup(app);
    t.end();
  }
})();
