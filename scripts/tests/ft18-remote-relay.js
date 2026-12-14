// FT-18: Controle remoto, pareamento QR (LAN e 5G via Relay), criptografia E2E AES-256-GCM,
// chunking de previews pesados, streaming em tempo real de benchmark, allowlist de segurança e revogação.
const fs = require('fs');
const http = require('http');
const path = require('path');
const { createRelayServer } = require('../../lib/relay-server');
const { createServer } = require('../../server');
const { decodePairingUri, encryptJson, decryptJson } = require('../../lib/remote-crypto');
const { checker, makeCopy, addFakeProvider, cleanup, sleep } = require('./_helper');

function httpReq(baseUrl, method, reqPath, { headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(reqPath, baseUrl);
    const req = http.request(
      {
        hostname: u.hostname,
        port: u.port,
        path: u.pathname + u.search,
        method,
        headers,
      },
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

(async () => {
  const t = checker('FT-18: controle remoto LAN + Relay E2E (AES-256-GCM) + pareamento + revogação');
  const appDir = makeCopy();
  addFakeProvider(appDir);

  const relay = createRelayServer({ port: 0, host: '127.0.0.1' });
  let srv = null;
  let clientWs = null;

  try {
    const relayInfo = await relay.start();
    t.ok('servidor relay local subiu', !!relayInfo.port, relayInfo.url);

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

    // 1. Ativa acesso remoto com LAN efêmera + Relay customizado local
    const cfgRes = await httpReq(localUrl, 'POST', '/api/remote/config', {
      headers: localHeaders,
      body: {
        enabled: true,
        machineName: 'PC Benchmark',
        lanPort: 0,
        keepAwake: 'always',
        relayMode: 'custom',
        customRelayUrl: relayInfo.url,
      },
    });
    t.ok('POST /api/remote/config ativa LAN e configura relay', cfgRes.status === 200 && cfgRes.json?.enabled && cfgRes.json?.lanListening, JSON.stringify(cfgRes.json));
    const lanPort = cfgRes.json.lanPort;
    const lanUrl = `http://127.0.0.1:${lanPort}`;

    // Aguarda host conectar no relay
    let st = cfgRes.json;
    for (let i = 0; i < 40 && st.relayState !== 'connected'; i++) {
      await sleep(100);
      st = (await httpReq(localUrl, 'GET', '/api/remote/status')).json;
    }
    t.ok('host conectou ao relay via WebSocket', st.relayState === 'connected', `relayState=${st.relayState}`);

    // 2. Descoberta LAN e proteção sem token
    const ping = await httpReq(lanUrl, 'GET', '/api/remote/ping');
    t.ok('GET /api/remote/ping responde hostId sem exigir token', ping.status === 200 && ping.json?.hostId === st.hostId, ping.body);
    const unauth = await httpReq(lanUrl, 'GET', '/api/runs');
    t.ok('LAN sem Bearer token retorna 401', unauth.status === 401, `status=${unauth.status}`);

    // 3. Pareamento via LAN + uso único + allowlist de segurança
    const offer1 = (await httpReq(localUrl, 'POST', '/api/remote/pair', { headers: localHeaders, body: {} })).json;
    t.ok('POST /api/remote/pair gera QR SVG e URI crucible://pair', typeof offer1.qrSvg === 'string' && offer1.qrSvg.startsWith('<svg') && offer1.uri.startsWith('crucible://pair?d='));
    const parsedOffer1 = decodePairingUri(offer1.uri);
    t.ok('URI decodificada contém hostId, e2eKey e relay', parsedOffer1.hostId === st.hostId && !!parsedOffer1.e2eKey && parsedOffer1.relay === relayInfo.url);

    const pairLan = await httpReq(lanUrl, 'POST', '/api/remote/pair/complete', {
      headers: { 'content-type': 'application/json' },
      body: { offerId: parsedOffer1.offerId, offerSecret: parsedOffer1.offerSecret, deviceName: 'Pixel LAN', deviceModel: 'Pixel 9' },
    });
    t.ok('pareamento direto via LAN retorna envelope E2E', pairLan.status === 200 && pairLan.json?.ok && pairLan.json?.iv && pairLan.json?.ct);
    const creds1 = decryptJson(pairLan.json, parsedOffer1.e2eKey, parsedOffer1.offerId);
    t.ok('credenciais LAN descriptografadas com sucesso', !!creds1.deviceId && !!creds1.deviceToken && !!creds1.relayToken);

    // Replay da oferta deve falhar (uso único)
    const replay = await httpReq(lanUrl, 'POST', '/api/remote/pair/complete', {
      headers: { 'content-type': 'application/json' },
      body: { offerId: parsedOffer1.offerId, offerSecret: parsedOffer1.offerSecret, deviceName: 'Intruso' },
    });
    t.ok('reuso da mesma oferta de pareamento é rejeitado', replay.status >= 400 && !replay.json?.ok, `status=${replay.status}`);

    // Chamadas autenticadas LAN + bloqueio de rotas sensíveis do PC
    const authLanHeaders = { authorization: `Bearer ${creds1.deviceToken}`, 'content-type': 'application/json' };
    const lanCfg = await httpReq(lanUrl, 'GET', '/api/config', { headers: authLanHeaders });
    t.ok('celular autenticado lê /api/config via LAN', lanCfg.status === 200 && !!lanCfg.json?.providers?.fake);

    const blockedRemote = await httpReq(lanUrl, 'GET', '/api/remote/status', { headers: authLanHeaders });
    const blockedCloud = await httpReq(lanUrl, 'POST', '/api/cloud/config', { headers: authLanHeaders, body: { apiToken: 'x' } });
    const blockedRestore = await httpReq(lanUrl, 'POST', '/api/storage/restore', { headers: authLanHeaders, body: { sourcePath: '/etc/passwd' } });
    t.ok(
      'rotas sensíveis do PC bloqueadas com 403 no acesso remoto',
      blockedRemote.status === 403 && blockedCloud.status === 403 && blockedRestore.status === 403,
      `remote=${blockedRemote.status} cloud=${blockedCloud.status} restore=${blockedRestore.status}`
    );

    // PATCH /api/settings só aceita ui.*, nunca remote.*
    await httpReq(lanUrl, 'PATCH', '/api/settings', {
      headers: authLanHeaders,
      body: { 'ui.theme': 'light', 'remote.enabled': false, 'remote.machineName': 'Hacked' },
    });
    const stAfterPatch = (await httpReq(localUrl, 'GET', '/api/remote/status')).json;
    t.ok('PATCH /api/settings via celular não altera chaves remote.*', stAfterPatch.enabled === true && stAfterPatch.machineName === 'PC Benchmark');

    // 4. Pareamento via Relay (simulando celular fora de casa no 5G)
    const offer2 = (await httpReq(localUrl, 'POST', '/api/remote/pair', { headers: localHeaders, body: {} })).json;
    const parsedOffer2 = decodePairingUri(offer2.uri);
    const relayWsBase = relayInfo.url.replace(/^http:/, 'ws:');

    const creds2 = await new Promise((resolve, reject) => {
      const pws = new WebSocket(`${relayWsBase}/ws/pair/${parsedOffer2.hostId}`);
      const timer = setTimeout(() => { pws.close(); reject(new Error('timeout pair relay')); }, 5000);
      pws.onopen = () => {
        pws.send(JSON.stringify({
          t: 'pair_req',
          offerId: parsedOffer2.offerId,
          offerSecret: parsedOffer2.offerSecret,
          deviceName: 'Galaxy 5G',
          deviceModel: 'S25',
          platform: 'android',
        }));
      };
      pws.onmessage = (ev) => {
        const msg = JSON.parse(String(ev.data));
        if (msg.t === 'pair_reply') {
          clearTimeout(timer);
          pws.close();
          if (!msg.ok) return reject(new Error(msg.error || 'pair failed'));
          resolve(decryptJson(msg, parsedOffer2.e2eKey, parsedOffer2.offerId));
        }
      };
      pws.onerror = () => { clearTimeout(timer); reject(new Error('ws error')); };
    });
    const e2eKey2B64 = Buffer.from(parsedOffer2.e2eKey, 'base64url').toString('base64');
    t.ok('pareamento 100% via Relay (5G) com resposta cifrada E2E', !!creds2.deviceId && !!creds2.relayToken);

    // 5. Conexão persistente do celular via Relay + envio de benchmark + eventos em tempo real + chunking > 256KB
    const receivedEvents = [];
    const pendingRes = new Map();
    const chunksMap = new Map();
    let revokedSignal = null;

    clientWs = new WebSocket(`${relayWsBase}/ws/client/${creds2.hostId}/${creds2.deviceId}`);
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('timeout client_ready')), 5000);
      clientWs.onopen = () => clientWs.send(JSON.stringify({ t: 'auth_client', relayToken: creds2.relayToken }));
      clientWs.onmessage = (ev) => {
        const raw = String(ev.data);
        if (raw === 'pong') return;
        const msg = JSON.parse(raw);
        if (msg.t === 'client_ready') {
          clearTimeout(timer);
          resolve(msg);
          return;
        }
        if (msg.t === 'revoked') {
          revokedSignal = msg;
          return;
        }
        if (msg.t === 'e2e') {
          const inner = decryptJson(msg, e2eKey2B64, creds2.deviceId);
          if (inner.op === 'evt') {
            receivedEvents.push(inner.event);
          } else if (inner.op === 'res') {
            const p = pendingRes.get(inner.id);
            if (p) {
              pendingRes.delete(inner.id);
              p.resolve({ status: inner.status, headers: inner.headers, buf: Buffer.from(inner.bodyB64 || '', 'base64') });
            }
          } else if (inner.op === 'res_start') {
            chunksMap.set(inner.id, { status: inner.status, headers: inner.headers, parts: [] });
          } else if (inner.op === 'res_chunk') {
            chunksMap.get(inner.id)?.parts.push(Buffer.from(inner.dataB64 || '', 'base64'));
          } else if (inner.op === 'res_end') {
            const asm = chunksMap.get(inner.id);
            chunksMap.delete(inner.id);
            const p = pendingRes.get(inner.id);
            if (p && asm) {
              pendingRes.delete(inner.id);
              p.resolve({ status: asm.status, headers: asm.headers, buf: Buffer.concat(asm.parts) });
            }
          }
        }
      };
      clientWs.onerror = () => { clearTimeout(timer); reject(new Error('client ws err')); };
    });

    const sendRelayReq = (method, reqPath, bodyObj = null) => new Promise((resolve, reject) => {
      const id = `r_${Date.now()}_${Math.random().toString(16).slice(2, 8)}`;
      const timer = setTimeout(() => { pendingRes.delete(id); reject(new Error(`timeout ${method} ${reqPath}`)); }, 8000);
      pendingRes.set(id, {
        resolve: (v) => { clearTimeout(timer); resolve(v); },
        reject: (e) => { clearTimeout(timer); reject(e); },
      });
      const inner = {
        op: 'req',
        id,
        method,
        path: reqPath,
        headers: bodyObj ? { 'content-type': 'application/json' } : {},
        ...(bodyObj ? { bodyB64: Buffer.from(JSON.stringify(bodyObj), 'utf8').toString('base64') } : {}),
      };
      const enc = encryptJson(inner, e2eKey2B64, creds2.deviceId);
      clientWs.send(JSON.stringify({ t: 'e2e', iv: enc.iv, ct: enc.ct }));
    });

    // Cria benchmark fake a partir do celular via Relay E2E!
    const createdResp = await sendRelayReq('POST', '/api/runs', {
      prompt: 'Teste remoto via Relay DORMIR=300',
      settings: { permissions: 'full', timeoutMin: 2, repeats: 1, schedule: 'parallel', maxParallel: 2, measureQuota: false },
      instances: [{ provider: 'fake', model: 'fake-1', effort: '', mode: 'pure', skills: [] }],
    });
    const createdRun = JSON.parse(createdResp.buf.toString('utf8'));
    t.ok('celular envia POST /api/runs via Relay E2E e inicia benchmark no PC', createdResp.status === 200 && !!createdRun.id, createdRun.id);

    // Aguarda evento run_finished chegar em tempo real pelo Relay E2E
    for (let i = 0; i < 60 && !receivedEvents.some((e) => e.type === 'run_finished' && e.runId === createdRun.id); i++) {
      await sleep(100);
    }
    const hasInstEvt = receivedEvents.some((e) => e.type === 'instance' && e.runId === createdRun.id);
    const hasFinishEvt = receivedEvents.some((e) => e.type === 'run_finished' && e.runId === createdRun.id && e.done === 1);
    t.ok('eventos ao vivo (instance + run_finished) chegam cifrados em tempo real pelo Relay', hasInstEvt && hasFinishEvt, `events=${receivedEvents.map((e) => e.type).join(',')}`);

    // Testa transferência chunked (> 450 KB) de arquivo de preview pelo Relay E2E
    const instId = createdRun.instances[0].id;
    const bigPayload = '<!-- crucible-chunk-test -->\n' + 'A'.repeat(450 * 1024);
    const bigFilePath = path.join(srv.getWorkspacesDir(), createdRun.id, instId, 'big.html');
    fs.mkdirSync(path.dirname(bigFilePath), { recursive: true });
    fs.writeFileSync(bigFilePath, bigPayload, 'utf8');

    const bigResp = await sendRelayReq('GET', `/runs/${createdRun.id}/${instId}/big.html`);
    t.ok('preview grande (>450KB) trafega em chunks E2E pelo Relay sem corrupção', bigResp.status === 200 && bigResp.buf.toString('utf8') === bigPayload, `bytes=${bigResp.buf.length}`);

    // Testa sincronização segura de mm.prefs via PATCH /api/settings pelo Relay (filtra chaves perigosas e enum inválido)
    const patchResp = await sendRelayReq('PATCH', '/api/settings', {
      'mm.prefs': { previewRealtime: false, blindHideTime: true, quotaDisplayMode: 'used', evilKey: 'drop' },
      'remote.enabled': false,
    });
    const patched = JSON.parse(patchResp.buf.toString('utf8'));
    const savedPrefs = patched.settings?.['mm.prefs'] || {};
    const patchBadMode = await sendRelayReq('PATCH', '/api/settings', {
      'mm.prefs': { quotaDisplayMode: 'invalid_mode' },
    });
    const badPrefs = JSON.parse(patchBadMode.buf.toString('utf8')).settings?.['mm.prefs'] || {};
    t.ok(
      'PATCH /api/settings remoto aceita mm.prefs seguro e filtra chaves restritas/inválidas',
      patchResp.status === 200 && savedPrefs.previewRealtime === false && savedPrefs.blindHideTime === true && savedPrefs.quotaDisplayMode === 'used' && !('evilKey' in savedPrefs) && badPrefs.quotaDisplayMode === 'used' && patched.settings?.['remote.enabled'] !== false
    );

    // Rotas da Onda 1 liberadas via Relay E2E: tags, search e presets
    const rTagPost = await sendRelayReq('POST', `/api/runs/${createdRun.id}/tags`, { tags: ['relay-wave1'] });
    const rTagList = await sendRelayReq('GET', '/api/tags');
    const rSearch = await sendRelayReq('GET', '/api/search?tag=relay-wave1');
    const rPreset = await sendRelayReq('POST', '/api/presets', {
      name: 'Bancada 5G Test',
      instances: [{ provider: 'claude', model: 'claude-sonnet-4-5', mode: 'pure' }],
    });
    t.ok(
      'rotas da Onda 1 (tags, search, presets) respondem corretamente via Relay E2E',
      rTagPost.status === 200 && rTagList.status === 200 && JSON.parse(rSearch.buf.toString('utf8')).runs?.some((x) => x.id === createdRun.id) && rPreset.status === 201
    );

    // 6. Revogação imediata (derruba Relay WS e invalida LAN Bearer token)
    const revRes = await httpReq(localUrl, 'POST', `/api/remote/devices/${creds2.deviceId}/revoke`, { headers: localHeaders, body: {} });
    t.ok('POST /api/remote/devices/:id/revoke remove dispositivo da lista ativa', revRes.status === 200 && !revRes.json.devices.some((d) => d.id === creds2.deviceId));
    for (let i = 0; i < 30 && !revokedSignal; i++) await sleep(50);
    t.ok('revogação derruba imediatamente a sessão ativa no Relay', !!revokedSignal);

    const lanAfterRevoke = await httpReq(lanUrl, 'GET', '/api/runs', { headers: { authorization: `Bearer ${creds2.deviceToken}` } });
    t.ok('token LAN do dispositivo revogado passa a retornar 401', lanAfterRevoke.status === 401);

    // Reconexão ao relay com relayToken revogado deve falhar com auth_error
    const reconnectErr = await new Promise((resolve) => {
      const ws2 = new WebSocket(`${relayWsBase}/ws/client/${creds2.hostId}/${creds2.deviceId}`);
      ws2.onopen = () => ws2.send(JSON.stringify({ t: 'auth_client', relayToken: creds2.relayToken }));
      ws2.onmessage = (ev) => {
        const msg = JSON.parse(String(ev.data));
        if (msg.t === 'auth_error') { ws2.close(); resolve(msg); }
      };
      setTimeout(() => { try { ws2.close(); } catch {} resolve(null); }, 3000);
    });
    t.ok('reconexão no Relay com token revogado é recusada', reconnectErr?.code === 'revoked');

    // 7. Regressão do encerramento durante auto-update: consultar estado após srv.close() não pode lançar "database is not open"
    await srv.close();
    t.ok('hasActiveRuns() e isRemoteEnabled() retornam false com segurança após srv.close()', srv.hasActiveRuns() === false && srv.isRemoteEnabled() === false);
  } finally {
    try { clientWs?.close(); } catch {}
    try { await srv?.close(); } catch {}
    try { await relay.close(); } catch {}
    await cleanup(appDir);
    t.end();
  }
})();
