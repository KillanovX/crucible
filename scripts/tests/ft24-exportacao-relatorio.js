// FT-24: Exportação de relatório visual (JSON, Markdown GFM, SVG 16:9/4:5/compacto, HTML Print, blind mask, escape XML e Relay).
const http = require('http');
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

const t = checker('FT-24: exportação de relatório visual (Markdown, SVG, HTML Print, JSON)');

(async () => {
  const app = makeCopy();
  addFakeProvider(app);
  const srv = await startServer(app);
  try {
    // 1. Cria benchmark com caracteres especiais XSS/XML para testar escaping
    const xssPrompt = 'Crie dashboard <script>alert(1)</script> & teste "aspas" \'simples\'';
    const created = await api('POST', '/api/runs', {
      prompt: xssPrompt,
      instances: [
        { provider: 'fake', model: 'fake-1', effort: '', mode: 'pure', skills: [] },
        { provider: 'fake', model: 'fake-2', effort: '', mode: 'pure', skills: [] },
      ],
      settings: { permissions: 'edits', timeoutMin: 2, repeats: 1, schedule: 'parallel', measureQuota: false },
    });
    const runId = created.data.id;
    await api('POST', `/api/runs/${runId}/rename`, { name: 'Bench <svg> & "Relatório"' });
    const runDone = await waitFor(async () => {
      const g = await api('GET', `/api/runs/${runId}`);
      return g.data?.instances?.every((i) => i.status === 'done') ? g.data : null;
    }, 15000);
    await api('POST', `/api/runs/${runId}/${runDone.instances[0].id}/rate`, { score: 9.2, notes: 'Excelente' });

    // 2. JSON aberto vs JSON às cegas
    const jOpen = await api('GET', `/api/runs/${runId}/report?format=json&blind=0`);
    const jBlind = await api('GET', `/api/runs/${runId}/report?format=json&blind=1`);
    t.ok(
      'JSON aberto formata nota com vírgula e inclui custo/modelo',
      jOpen.status === 200 && jOpen.data.rows[0].scoreText === '9,2' && jOpen.data.rows.some((r) => /Fake 1/.test(r.title))
    );
    t.ok(
      'JSON blind=1 oculta Fake CLI, modelo e custos mantendo Modelo A/B',
      jBlind.status === 200 && jBlind.data.blind === true &&
      !JSON.stringify(jBlind.data.rows).includes('Fake') &&
      !JSON.stringify(jBlind.data.rows).includes('$0,01') &&
      jBlind.data.rows.every((r) => /^Modelo [A-Z]$/.test(r.title))
    );

    // 3. Markdown GFM aberto vs blind
    const mdOpen = await api('GET', `/api/runs/${runId}/report?format=md&blind=0`);
    const mdBlind = await api('GET', `/api/runs/${runId}/report?format=md&blind=1`);
    t.ok(
      'Markdown GFM válido em formato aberto e mascarado em blind=1',
      mdOpen.status === 200 && /\| Modelo \|/.test(mdOpen.data) && /9,2/.test(mdOpen.data) &&
      mdBlind.status === 200 && !mdBlind.data.includes('Fake 1') && !mdBlind.data.includes('$0,01') && mdBlind.data.includes('Modelo A')
    );

    // 4. SVG (16:9, 4:5, compact, dark/light) + XML escaping estrito
    const { state } = require('./_helper');
    const baseUrl = `http://127.0.0.1:${state.port}`;
    const svgLand = await httpReq(baseUrl, 'GET', `/api/runs/${runId}/report?format=svg&aspect=landscape&theme=dark&blind=0`);
    const svgPort = await httpReq(baseUrl, 'GET', `/api/runs/${runId}/report?format=svg&aspect=portrait&theme=light&blind=1`);
    const svgComp = await httpReq(baseUrl, 'GET', `/api/runs/${runId}/report?format=svg&aspect=compact&theme=dark&blind=0`);
    t.ok(
      'SVG retorna dimensions corretas (1200x675, 1080x1350, compacto) e content-type image/svg+xml',
      svgLand.status === 200 && /image\/svg\+xml/.test(svgLand.headers['content-type'] || '') &&
      svgLand.body.includes('width="1200" height="675"') &&
      svgPort.body.includes('width="1080" height="1350"') && !svgPort.body.includes('Fake 1') &&
      svgComp.status === 200 && /<svg/.test(svgComp.body)
    );
    t.ok(
      'SVG escapa <script>&"\' sem permitir injeção XML/XSS',
      !svgLand.body.includes('<script>') && !svgLand.body.includes('<svg> &') && svgLand.body.includes('&lt;script&gt;')
    );

    // 5. HTML print com CSP estrito e escape
    const htmlRes = await httpReq(baseUrl, 'GET', `/api/runs/${runId}/report?format=html&theme=light`);
    t.ok(
      'HTML de impressão inclui @media print, CSP sem script externo e escaping HTML',
      htmlRes.status === 200 &&
      /default-src 'none'/.test(htmlRes.headers['content-security-policy'] || '') &&
      /@media print/.test(htmlRes.body) &&
      !htmlRes.body.includes('<script>alert(1)</script>') &&
      htmlRes.body.includes('&lt;script&gt;')
    );

    // 6. Suíte report (JSON, Markdown, SVG, HTML)
    const libPrompts = (await api('GET', '/api/prompts')).data || [];
    const sRes = await api('POST', '/api/suites', {
      name: 'Suíte Relatório',
      promptIds: libPrompts.slice(0, 2).map((x) => x.id),
      instances: [{ provider: 'fake', model: 'fake-1', effort: '', mode: 'pure', skills: [] }],
      settings: { permissions: 'edits', timeoutMin: 2, repeats: 1, schedule: 'parallel', measureQuota: false },
    });
    const suiteId = sRes.data.id;
    const sMd = await api('GET', `/api/suites/${suiteId}/report?format=md`);
    const sSvg = await httpReq(baseUrl, 'GET', `/api/suites/${suiteId}/report?format=svg&blind=1`);
    t.ok(
      'GET /api/suites/:id/report gera Markdown com matriz e SVG cego sem vazar modelo',
      sMd.status === 200 && sMd.data.includes('Matriz por prompt') &&
      sSvg.status === 200 && !sSvg.body.includes('Fake 1')
    );
    await api('POST', `/api/suites/${suiteId}/cancel`, {});

    // 7. Acesso via controle remoto (lib/remote.js allowlist)
    const rCfg = await api('POST', '/api/remote/config', { enabled: true, lanPort: 0, relayMode: 'none' });
    const lanUrl = `http://127.0.0.1:${rCfg.data.lanPort}`;
    const pair = await api('POST', '/api/remote/pair', {});
    const offer = decodePairingUri(pair.data.uri);
    const paired = await httpReq(lanUrl, 'POST', '/api/remote/pair/complete', {
      headers: { 'content-type': 'application/json' },
      body: { offerId: offer.offerId, offerSecret: offer.offerSecret, deviceName: 'Pixel' },
    });
    const creds = decryptJson(paired.json, offer.e2eKey, offer.offerId);
    const lanHdr = { authorization: `Bearer ${creds.deviceToken}` };
    const remRunSvg = await httpReq(lanUrl, 'GET', `/api/runs/${runId}/report?format=svg&blind=1`, { headers: lanHdr });
    const remSuiteMd = await httpReq(lanUrl, 'GET', `/api/suites/${suiteId}/report?format=md`, { headers: lanHdr });
    t.ok(
      'controle remoto acessa /api/runs/:id/report e /api/suites/:id/report',
      remRunSvg.status === 200 && remRunSvg.body.includes('<svg') && remSuiteMd.status === 200
    );
  } finally {
    await stopServer(srv);
    await cleanup(app);
    t.end();
  }
})();
