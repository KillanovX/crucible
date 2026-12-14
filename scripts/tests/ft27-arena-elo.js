// FT-27: Solver Bradley-Terry MLE + bootstrap IC 95%, cobertura de pickNextPair, API da Arena e Relay E2E.
const http = require('http');
const arenaLib = require('../../lib/arena');
const { decodePairingUri, decryptJson, encryptJson, signRequest } = require('../../lib/remote-crypto');
const { addFakeProvider, api, checker, cleanup, makeCopy, startServer, stopServer, waitFor } = require('./_helper');

const t = checker('FT-27: Arena cega em pares (Bradley-Terry MLE e ranking)');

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
          resolve({ status: res.statusCode, body: text, json });
        });
      }
    );
    req.on('error', reject);
    if (body !== undefined) req.write(typeof body === 'string' ? body : JSON.stringify(body));
    req.end();
  });
}

(async () => {
  // 1. Solver Bradley-Terry: A > B (5x) e B > C (5x)
  const matches = [
    ...Array.from({ length: 5 }, () => ({ a: 'A', b: 'B', outcome: 'a' })),
    ...Array.from({ length: 5 }, () => ({ a: 'B', b: 'C', outcome: 'a' })),
  ];
  const r1 = arenaLib.fitBradleyTerry(['A', 'B', 'C'], matches, { seed: 42 });
  const r2 = arenaLib.fitBradleyTerry(['A', 'B', 'C'], matches, { seed: 42 });
  const byId = Object.fromEntries(r1.leaderboard.map((e) => [e.id, e]));
  t.ok(
    'Bradley-Terry ordena elo(A) > elo(B) > elo(C) com IC 95% válido',
    byId.A.elo > byId.B.elo && byId.B.elo > byId.C.elo &&
      ['A', 'B', 'C'].every((k) => byId[k].eloLow <= byId[k].elo && byId[k].elo <= byId[k].eloHigh),
    JSON.stringify(r1.leaderboard)
  );
  t.ok('bootstrap com seed fixa é 100% determinístico', JSON.stringify(r1.leaderboard) === JSON.stringify(r2.leaderboard));

  // 2. pickNextPair visita todos os 6 pares de 4 instâncias antes de repetir
  const votesSim = [];
  const seenPairs = new Set();
  for (let k = 0; k < 6; k++) {
    const p = arenaLib.pickNextPair(['i1', 'i2', 'i3', 'i4'], votesSim, { rng: () => 0.1 });
    seenPairs.add([p.instA, p.instB].sort().join('::'));
    votesSim.push({ instA: p.instA, instB: p.instB, winner: 'a' });
  }
  t.ok('pickNextPair cobre os 6 pares únicos de 4 instâncias sem repetir', seenPairs.size === 6, `covered=${seenPairs.size}`);

  // 3. Integração API + Relay remoto
  const app = makeCopy();
  addFakeProvider(app);
  const srv = await startServer(app);
  try {
    const rr = await api('POST', '/api/runs', {
      prompt: 'Página comparativa Arena',
      instances: [
        { provider: 'fake', model: 'fake-1', effort: '', mode: 'pure', skills: [] },
        { provider: 'fake', model: 'fake-2', effort: '', mode: 'skills', skills: [] },
        { provider: 'fake', model: 'fake-3', effort: '', mode: 'full', skills: [] },
      ],
      settings: { permissions: 'edits', timeoutMin: 2, repeats: 1, schedule: 'parallel', measureQuota: false },
    });
    const run = await waitFor(async () => {
      const r = await api('GET', `/api/runs/${rr.data.id}`);
      return r.data?.finishedAt && r.data.instances.every((i) => i.status === 'done') ? r.data : null;
    }, 15000);
    t.ok('run de 3 instâncias pronto para Arena', !!run);

    const a0 = await api('GET', `/api/runs/${run.id}/arena`);
    t.ok(
      'GET /api/runs/:id/arena sugere nextPair e totalPairs=3',
      a0.status === 200 && !!a0.data?.nextPair && a0.data?.progress?.totalPairs === 3
    );

    const badVote = await api('POST', `/api/runs/${run.id}/arena/vote`, {
      instA: run.instances[0].id,
      instB: run.instances[0].id,
      winner: 'a',
    });
    t.ok('rejeita voto contra si mesma com 400', badVote.status === 400);

    // Votar nos 3 pares
    let curPair = a0.data.nextPair;
    let lastVoteId = null;
    for (let step = 0; step < 3; step++) {
      const vRes = await api('POST', `/api/runs/${run.id}/arena/vote`, {
        instA: curPair.instA,
        instB: curPair.instB,
        winner: step === 2 ? 'tie' : 'a',
        blind: true,
      });
      if (vRes.status === 200) lastVoteId = vRes.data.vote.id;
      curPair = vRes.data.nextPair;
    }
    const after3 = await api('GET', `/api/runs/${run.id}/arena`);
    t.ok(
      '3 votos completam os 3 pares únicos no placar da run',
      after3.data?.progress?.uniquePairsVoted === 3 && after3.data?.votes?.length === 3 && after3.data?.leaderboard?.length === 3
    );

    // Desfazer 1 voto
    const undoRes = await api('DELETE', `/api/runs/${run.id}/arena/votes/${lastVoteId}`);
    t.ok('DELETE /api/runs/:id/arena/votes/:vid desfaz voto corretamente', undoRes.status === 200 && undoRes.data?.votes?.length === 2);

    // Leaderboard global + acesso remoto (LAN bearer + lib/remote allowlist)
    const lbRes = await api('GET', '/api/arena/leaderboard');
    t.ok('GET /api/arena/leaderboard retorna ranking global Bradley-Terry', lbRes.status === 200 && lbRes.data?.totalVotes === 2 && lbRes.data?.leaderboard?.length >= 2);

    const rCfg = await api('POST', '/api/remote/config', { enabled: true, lanPort: 0, relayMode: 'none' });
    const lanUrl = `http://127.0.0.1:${rCfg.data.lanPort}`;
    const pair = await api('POST', '/api/remote/pair', {});
    const offer = decodePairingUri(pair.data.uri);
    const paired = await httpReq(lanUrl, 'POST', '/api/remote/pair/complete', {
      headers: { 'content-type': 'application/json' },
      body: { offerId: offer.offerId, offerSecret: offer.offerSecret, deviceName: 'Android' },
    });
    const creds = decryptJson(paired.json, offer.e2eKey, offer.offerId);
    const hdr = { authorization: `Bearer ${creds.deviceToken}`, 'content-type': 'application/json' };

    const remArena = await httpReq(lanUrl, 'GET', `/api/runs/${run.id}/arena`, { headers: hdr });
    const remPair = remArena.json?.nextPair;
    const remVote = await httpReq(lanUrl, 'POST', `/api/runs/${run.id}/arena/vote`, {
      headers: hdr,
      body: JSON.stringify({ instA: remPair.instA, instB: remPair.instB, winner: 'a', blind: true }),
    });
    const remLb = await httpReq(lanUrl, 'GET', '/api/arena/leaderboard', { headers: hdr });
    t.ok(
      'controle remoto consulta arena, registra voto e lê ranking global',
      remArena.status === 200 && remVote.status === 200 && remVote.json?.vote?.source === 'remote' && remLb.status === 200 && remLb.json?.totalVotes === 3,
      `arena=${remArena.status} vote=${remVote.status} lb=${remLb.status}`
    );
  } finally {
    await stopServer(srv);
    await cleanup(app);
    t.end();
  }
})();
