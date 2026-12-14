// FT-30: Paridade remota (Android / Relay E2E) das Ondas 1 a 5:
// quotaDisplayMode, busca/tags, quick-run preset, diff + bloqueio traversal, report MD cego,
// Arena E2E, schedules e bloqueios de segurança 403 sobre rotas/caminhos exclusivos do PC.
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { createRelayServer } = require('../../lib/relay-server');
const { createServer } = require('../../server');
const { decodePairingUri, encryptJson, decryptJson } = require('../../lib/remote-crypto');
const { checker, makeCopy, addFakeProvider, cleanup, sleep } = require('./_helper');

function httpReq(baseUrl, method, reqPath, { headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(reqPath, baseUrl);
    const req = http.request(
      { hostname: u.hostname, port: u.port, path: u.pathname + u.search, method, headers },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const buf = Buffer.concat(chunks);
          let json = null;
          try { json = JSON.parse(buf.toString('utf8')); } catch {}
          resolve({ status: res.statusCode, headers: res.headers, body: buf.toString('utf8'), buf, json });
        });
      }
    );
    req.on('error', reject);
    if (body !== undefined) req.write(typeof body === 'string' ? body : JSON.stringify(body));
    req.end();
  });
}

function git(cwd, args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
}

(async () => {
  const t = checker('FT-30: paridade remota E2E (Ondas 1 a 5) e bloqueios de segurança');
  const appDir = makeCopy();
  addFakeProvider(appDir);

  const repoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'crucible-ft30-repo-'));
  git(repoDir, ['init']);
  git(repoDir, ['config', 'user.email', 'test@crucible.local']);
  git(repoDir, ['config', 'user.name', 'Crucible']);
  fs.writeFileSync(path.join(repoDir, 'README.md'), '# ft30 repo\n');
  git(repoDir, ['add', '.']);
  git(repoDir, ['commit', '-m', 'init']);

  const relay = createRelayServer({ port: 0, host: '127.0.0.1' });
  let srv = null;
  let clientWs = null;

  try {
    const relayInfo = await relay.start();
    srv = createServer({
      rootDir: appDir,
      resourcesDir: appDir,
      dataDir: path.join(appDir, 'data'),
      port: 0,
      previewPort: 0,
    });
    await srv.start();

    const localUrl = `http://127.0.0.1:${srv.getPort()}`;
    const localHeaders = { origin: localUrl, 'content-type': 'application/json' };

    // Autoriza repo Git apenas localmente no PC host
    const authRepo = await httpReq(localUrl, 'POST', '/api/git/repos', {
      headers: localHeaders,
      body: { path: repoDir, name: 'RepoFT30' },
    });
    t.ok('repo Git autorizado localmente no host', authRepo.status === 200 || authRepo.status === 201, authRepo.body);

    const cfgRes = await httpReq(localUrl, 'POST', '/api/remote/config', {
      headers: localHeaders,
      body: {
        enabled: true,
        machineName: 'Host Parity',
        lanPort: 0,
        keepAwake: 'never',
        relayMode: 'custom',
        customRelayUrl: relayInfo.url,
      },
    });
    t.ok('acesso remoto ativado com relay customizado', cfgRes.status === 200 && cfgRes.json?.enabled);

    let st = cfgRes.json;
    for (let i = 0; i < 40 && st.relayState !== 'connected'; i++) {
      await sleep(100);
      st = (await httpReq(localUrl, 'GET', '/api/remote/status')).json;
    }
    t.ok('host conectado ao relay E2E', st.relayState === 'connected', st.relayState);

    const offer = (await httpReq(localUrl, 'POST', '/api/remote/pair', { headers: localHeaders, body: {} })).json;
    const parsedOffer = decodePairingUri(offer.uri);
    const relayWsBase = relayInfo.url.replace(/^http/, 'ws');

    const creds = await new Promise((resolve, reject) => {
      const pws = new WebSocket(`${relayWsBase}/ws/pair/${parsedOffer.hostId}`);
      const timer = setTimeout(() => { pws.close(); reject(new Error('timeout pair')); }, 5000);
      pws.onopen = () => {
        pws.send(JSON.stringify({
          t: 'pair_req',
          offerId: parsedOffer.offerId,
          offerSecret: parsedOffer.offerSecret,
          deviceName: 'Pixel FT30',
          deviceModel: 'Pixel',
          platform: 'android',
        }));
      };
      pws.onmessage = (ev) => {
        const msg = JSON.parse(String(ev.data));
        if (msg.t === 'pair_reply') {
          clearTimeout(timer);
          pws.close();
          if (!msg.ok) return reject(new Error(msg.error || 'pair failed'));
          resolve(decryptJson(msg, parsedOffer.e2eKey, parsedOffer.offerId));
        }
      };
      pws.onerror = () => { clearTimeout(timer); reject(new Error('pair ws error')); };
    });
    const e2eKeyB64 = Buffer.from(parsedOffer.e2eKey, 'base64url').toString('base64');

    const receivedEvents = [];
    const pendingRes = new Map();
    const chunksMap = new Map();
    clientWs = new WebSocket(`${relayWsBase}/ws/client/${creds.hostId}/${creds.deviceId}`);
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('timeout client_ready')), 5000);
      clientWs.onopen = () => clientWs.send(JSON.stringify({ t: 'auth_client', relayToken: creds.relayToken }));
      clientWs.onmessage = (ev) => {
        const raw = String(ev.data);
        if (raw === 'pong') return;
        const msg = JSON.parse(raw);
        if (msg.t === 'client_ready') { clearTimeout(timer); resolve(msg); return; }
        if (msg.t === 'e2e') {
          const inner = decryptJson(msg, e2eKeyB64, creds.deviceId);
          if (inner.op === 'evt') receivedEvents.push(inner.event);
          else if (inner.op === 'res') {
            const p = pendingRes.get(inner.id);
            if (p) { pendingRes.delete(inner.id); p.resolve({ status: inner.status, headers: inner.headers, buf: Buffer.from(inner.bodyB64 || '', 'base64') }); }
          } else if (inner.op === 'res_start') {
            chunksMap.set(inner.id, { status: inner.status, headers: inner.headers, parts: [] });
          } else if (inner.op === 'res_chunk') {
            chunksMap.get(inner.id)?.parts.push(Buffer.from(inner.dataB64 || '', 'base64'));
          } else if (inner.op === 'res_end') {
            const asm = chunksMap.get(inner.id);
            chunksMap.delete(inner.id);
            const p = pendingRes.get(inner.id);
            if (p && asm) { pendingRes.delete(inner.id); p.resolve({ status: asm.status, headers: asm.headers, buf: Buffer.concat(asm.parts) }); }
          }
        }
      };
      clientWs.onerror = () => { clearTimeout(timer); reject(new Error('client ws err')); };
    });

    const sendRelay = (method, reqPath, bodyObj = null) => new Promise((resolve, reject) => {
      const id = `ft30_${Date.now()}_${Math.random().toString(16).slice(2, 8)}`;
      const timer = setTimeout(() => { pendingRes.delete(id); reject(new Error(`timeout ${method} ${reqPath}`)); }, 8000);
      pendingRes.set(id, {
        resolve: (v) => {
          clearTimeout(timer);
          let json = null;
          const text = v.buf.toString('utf8');
          try { json = JSON.parse(text); } catch {}
          resolve({ status: v.status, headers: v.headers, text, json });
        },
        reject: (e) => { clearTimeout(timer); reject(e); },
      });
      const inner = {
        op: 'req',
        id,
        method,
        path: reqPath,
        headers: bodyObj !== null ? { 'content-type': 'application/json' } : {},
        ...(bodyObj !== null ? { bodyB64: Buffer.from(JSON.stringify(bodyObj), 'utf8').toString('base64') } : {}),
      };
      const enc = encryptJson(inner, e2eKeyB64, creds.deviceId);
      clientWs.send(JSON.stringify({ t: 'e2e', iv: enc.iv, ct: enc.ct }));
    });

    // 1. Onda 1: quotaDisplayMode via PATCH /api/settings pelo Relay + validação de enum
    const prefOk = await sendRelay('PATCH', '/api/settings', { 'mm.prefs': { quotaDisplayMode: 'used' } });
    const cfgAfterOk = await sendRelay('GET', '/api/config');
    t.ok('PATCH mm.prefs.quotaDisplayMode="used" aceito via Relay', prefOk.status === 200 && cfgAfterOk.json?.settings?.['mm.prefs']?.quotaDisplayMode === 'used', prefOk.text);

    const prefBad = await sendRelay('PATCH', '/api/settings', { 'mm.prefs': { quotaDisplayMode: 'invalido' } });
    const cfgAfterBad = await sendRelay('GET', '/api/config');
    t.ok('quotaDisplayMode inválido é ignorado na sanitização de PATCH /api/settings', prefBad.status === 200 && cfgAfterBad.json?.settings?.['mm.prefs']?.quotaDisplayMode !== 'invalido', cfgAfterBad.text);

    // 2. Onda 1/5: Bancadas (presets) + quick-run via Relay
    const createPreset = await sendRelay('POST', '/api/presets', {
      name: 'Bancada 5G',
      instances: [
        { provider: 'fake', model: 'fake-1', effort: '', mode: 'pure', skills: [] },
        { provider: 'fake', model: 'fake-1', effort: '', mode: 'full', skills: [] },
      ],
      settings: { permissions: 'full', timeoutMin: 2, repeats: 1, schedule: 'parallel', maxParallel: 2, measureQuota: false },
    });
    t.ok('POST /api/presets cria bancada pelo Relay', createPreset.status === 201 && !!createPreset.json?.id, createPreset.text);
    const presetId = createPreset.json.id;

    const quickRes = await sendRelay('POST', `/api/presets/${presetId}/quick-run`, {
      prompt: 'Prompt rapido Paridade FT30',
      tags: ['parity5g'],
    });
    t.ok('POST /api/presets/:id/quick-run dispara run pelo Relay', quickRes.status === 201 && quickRes.json?.kind === 'run' && !!quickRes.json?.run?.id, quickRes.text);
    const runId = quickRes.json.run.id;
    const instA = quickRes.json.run.instances[0].id;
    const instB = quickRes.json.run.instances[1].id;

    for (let i = 0; i < 60 && !receivedEvents.some((e) => e.type === 'run_finished' && e.runId === runId); i++) {
      await sleep(100);
    }
    const runFinished = receivedEvents.some((e) => e.type === 'run_finished' && e.runId === runId);
    t.ok('quick-run conclui e notifica run_finished pelo Relay', runFinished);

    // 3. Onda 1: Tags e busca global via Relay
    const tagRes = await sendRelay('POST', `/api/runs/${runId}/tags`, { tags: ['parity5g', 'mobile'] });
    const searchRes = await sendRelay('GET', '/api/search?q=Paridade&tag=mobile');
    t.ok('POST /api/runs/:id/tags e GET /api/search funcionam pelo Relay', tagRes.status === 200 && searchRes.status === 200 && searchRes.json?.runs?.some((r) => r.id === runId), searchRes.text);

    // 4. Onda 5: Diff compartilhado entre instâncias + proteção traversal via Relay
    const dirA = path.join(srv.getWorkspacesDir(), runId, instA);
    const dirB = path.join(srv.getWorkspacesDir(), runId, instB);
    fs.writeFileSync(path.join(dirA, 'shared.js'), 'const a = 1;\nconst v = "old";\n', 'utf8');
    fs.writeFileSync(path.join(dirB, 'shared.js'), 'const a = 1;\nconst v = "new";\nconst extra = true;\n', 'utf8');

    const diffManifest = await sendRelay('GET', `/api/runs/${runId}/diff?a=${encodeURIComponent(instA)}&b=${encodeURIComponent(instB)}&onlyChanged=1`);
    t.ok('GET /api/runs/:id/diff manifesto retorna shared.js alterado pelo Relay', diffManifest.status === 200 && diffManifest.json?.files?.some((f) => f.path === 'shared.js' && f.added === 2 && f.removed === 1), diffManifest.text);

    const diffFile = await sendRelay('GET', `/api/runs/${runId}/diff?a=${encodeURIComponent(instA)}&b=${encodeURIComponent(instB)}&file=shared.js`);
    t.ok('GET /api/runs/:id/diff&file=... retorna hunks estruturados pelo Relay', diffFile.status === 200 && Array.isArray(diffFile.json?.hunks) && diffFile.json.hunks.length === 1 && diffFile.json.hunks[0].lines.some((l) => l.type === 'add'), diffFile.text);

    const traversalRes = await sendRelay('GET', `/api/runs/${runId}/diff?a=${encodeURIComponent(instA)}&b=${encodeURIComponent(instB)}&file=${encodeURIComponent('../package.json')}`);
    t.ok('GET /api/runs/:id/diff bloqueia traversal ../ com 403', traversalRes.status === 403, `status=${traversalRes.status} body=${traversalRes.text}`);

    // 5. Onda 2/5: Relatório Markdown cego via Relay
    const mdBlind = await sendRelay('GET', `/api/runs/${runId}/report?format=md&blind=1`);
    t.ok(
      'GET /api/runs/:id/report?format=md&blind=1 oculta provedor/modelo no Relay',
      mdBlind.status === 200 && mdBlind.text.includes('Modelo A') && !mdBlind.text.includes('Fake CLI') && !mdBlind.text.includes('fake-1'),
      mdBlind.text.slice(0, 300),
    );

    // 6. Onda 3/5: Voto na Arena + Leaderboard global pelo Relay
    const voteRes = await sendRelay('POST', `/api/runs/${runId}/arena/vote`, {
      instA,
      instB,
      winner: 'a',
      blind: true,
    });
    const lbRes = await sendRelay('GET', '/api/arena/leaderboard');
    t.ok('Arena vote e leaderboard funcionam pelo Relay', voteRes.status === 200 && lbRes.status === 200 && (lbRes.json?.totalVotes || 0) >= 1, lbRes.text);

    // 7. Onda 4: Agendamento e listagem remota de repos Git sem expor caminhos do PC
    const schedPost = await sendRelay('POST', '/api/schedules', {
      title: 'Fila 5G Teste',
      kind: 'run',
      scheduleKind: 'at_time',
      scheduledAt: new Date(Date.now() + 3600_000).toISOString(),
      payload: {
        prompt: 'Agendado via Relay',
        instances: [{ provider: 'fake', model: 'fake-1', effort: '', mode: 'pure', skills: [] }],
        settings: { permissions: 'full', timeoutMin: 2, repeats: 1, schedule: 'parallel', measureQuota: false },
      },
    });
    const schedList = await sendRelay('GET', '/api/schedules');
    t.ok('POST/GET /api/schedules funcionam pelo Relay', schedPost.status === 201 && schedList.status === 200 && schedList.json?.jobs?.some((j) => j.id === schedPost.json.id), schedPost.text);

    const gitReposRemote = await sendRelay('GET', '/api/git/repos');
    const repoEntry = gitReposRemote.json?.repos?.[0];
    t.ok('GET /api/git/repos remoto omite caminho absoluto do disco', gitReposRemote.status === 200 && !!repoEntry?.id && !('path' in repoEntry) && !('repoRoot' in repoEntry), gitReposRemote.text);

    // 8. Bloqueios estritos 403 pelo Relay
    const bInspect = await sendRelay('POST', '/api/git/inspect', { path: repoDir });
    const bApply = await sendRelay('POST', `/api/runs/${runId}/${instA}/git-apply`, { branchName: 'crucible/hack' });
    const bVerifier = await sendRelay('POST', '/api/custom-prompts/p1/test-verifier', { verifyCmd: 'echo ok' });
    const bRawRepo = await sendRelay('POST', '/api/runs', {
      prompt: 'Tentativa repoPath cru',
      instances: [{ provider: 'fake', model: 'fake-1', effort: '', mode: 'pure', skills: [] }],
      settings: { permissions: 'full', timeoutMin: 2, repeats: 1, schedule: 'parallel', measureQuota: false, gitRepo: { repoPath: repoDir } },
    });
    t.ok(
      'rotas sensíveis (/api/git/inspect, git-apply, test-verifier, repoPath cru) retornam 403 pelo Relay',
      bInspect.status === 403 && bApply.status === 403 && bVerifier.status === 403 && bRawRepo.status === 403,
      `statuses=${bInspect.status},${bApply.status},${bVerifier.status},${bRawRepo.status}`,
    );
  } finally {
    try { clientWs?.close(); } catch {}
    if (srv) await srv.close();
    await relay.close();
    await cleanup(appDir);
    try { fs.rmSync(repoDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch {}
    t.end();
  }
})();
