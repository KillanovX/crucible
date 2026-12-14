// FT-23: Experimentos A/B em 1 clique (skills, regras, prompt, MCP), redação de segredos e modo cego estrito.
const fs = require('fs');
const http = require('http');
const path = require('path');
const { computeClaudeLeaks } = require('../../lib/parsers');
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

const t = checker('FT-23: teste A/B com variações de skills, regras, prompt e MCP');

(async () => {
  // 1. Unit: computeClaudeLeaks permite MCP explícito no modo custom e acusa extras
  const leaksAllowed = computeClaudeLeaks(
    { mode: 'pure', skills: [], plugins: [], mcpConfig: { mode: 'custom', servers: { playwright: { command: 'npx' } } } },
    { mcp: ['playwright'], skills: [], plugins: [] }
  );
  const leaksExtra = computeClaudeLeaks(
    { mode: 'pure', skills: [], plugins: [], mcpConfig: { mode: 'custom', servers: { playwright: { command: 'npx' } } } },
    { mcp: ['playwright', 'invasor'], skills: [], plugins: [] }
  );
  t.ok('computeClaudeLeaks aceita MCP declarado em mcpConfig.servers e acusa apenas não declarados', leaksAllowed.length === 0 && leaksExtra.length === 1 && leaksExtra[0] === 'MCP invasor');

  const app = makeCopy();
  addFakeProvider(app);

  // Instala uma skill sintética no workspace copiado e aponta `claude` para um script que grava process.argv + prompt
  const skillDir = path.join(app, 'skills', 'ab-skill-demo');
  fs.mkdirSync(skillDir, { recursive: true });
  fs.writeFileSync(path.join(skillDir, 'SKILL.md'), '---\nname: ab-skill-demo\ndescription: Skill A/B\n---\nInstrucao A/B.\n');

  const mcpInspectorCli = path.join(app, 'scripts', 'tests', '_ab-mcp-cli.js');
  fs.writeFileSync(mcpInspectorCli, `
const fs = require('fs');
const crypto = require('crypto');
fs.writeFileSync('argv.json', JSON.stringify(process.argv.slice(2)));
let prompt = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c) => (prompt += c));
process.stdin.on('end', () => {
  fs.writeFileSync('index.html', '<!doctype html><main>' + prompt.replace(/[<>&]/g, '') + '</main>');
  const out = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
  out({ type: 'system', subtype: 'init', session_id: crypto.randomBytes(6).toString('hex'), model: 'claude-test', mcp_servers: [{ name: 'ab-srv' }], skills: [], plugins: [], tools: ['Write'], apiKeySource: 'none' });
  out({ type: 'result', subtype: 'success', total_cost_usd: 0.02, num_turns: 1, duration_api_ms: 5, usage: { input_tokens: 50, output_tokens: 20 }, result: 'Ok' });
});
`);
  const provFile = path.join(app, 'providers.json');
  const prov = JSON.parse(fs.readFileSync(provFile, 'utf8'));
  prov.claude = {
    ...prov.claude,
    command: process.execPath,
    shell: false,
    args: [mcpInspectorCli, '{continueArgs}', '{modelArgs}', '{modeArgs}', '{extraArgs}'],
  };
  fs.writeFileSync(provFile, JSON.stringify(prov, null, 2));

  const srv = await startServer(app);
  try {
    // 2. Experimento A/B com Skills + rulesOverride + promptOverride
    const abRes = await api('POST', '/api/runs', {
      prompt: 'PROMPT_CONTROLE_V1',
      rules: '# REGRA_PADRAO_A',
      settings: {
        permissions: 'edits', timeoutMin: 2, repeats: 1, schedule: 'parallel', measureQuota: false,
        experiment: { type: 'ab', axis: 'prompt' },
      },
      instances: [
        { provider: 'fake', model: 'fake-1', mode: 'pure', skills: [], variantLabel: 'Controle V1' },
        {
          provider: 'fake', model: 'fake-1', mode: 'skills', skills: ['crucible::ab-skill-demo'],
          variantLabel: 'Variante B',
          rulesOverride: '# REGRA_ALTERNATIVA_B',
          promptOverride: 'PROMPT_VARIANTE_V2',
        },
      ],
    });
    t.ok('POST /api/runs cria experimento A/B com sucesso', abRes.status === 200 && abRes.data?.settings?.experiment?.type === 'ab' && abRes.data.instances.length === 2);
    const run1 = await waitFor(async () => {
      const r = await api('GET', `/api/runs/${abRes.data.id}`);
      return r.data?.instances?.every((i) => i.status === 'done') ? r.data : null;
    }, 15000);
    t.ok('ambas variantes A/B concluíram com IDs distintos', !!run1 && run1.instances[0].id !== run1.instances[1].id);

    const instA = run1.instances.find((i) => i.variantLabel === 'Controle V1');
    const instB = run1.instances.find((i) => i.variantLabel === 'Variante B');
    const dirA = path.join(app, 'runs', run1.id, instA.id);
    const dirB = path.join(app, 'runs', run1.id, instB.id);
    const htmlA = fs.readFileSync(path.join(dirA, 'index.html'), 'utf8');
    const htmlB = fs.readFileSync(path.join(dirB, 'index.html'), 'utf8');
    const rulesA = fs.readFileSync(path.join(dirA, 'CLAUDE.md'), 'utf8');
    const rulesB = fs.readFileSync(path.join(dirB, 'CLAUDE.md'), 'utf8');
    const hasSkillA = fs.existsSync(path.join(dirA, '.agents', 'skills', 'ab-skill-demo'));
    const hasSkillB = fs.existsSync(path.join(dirB, '.agents', 'skills', 'ab-skill-demo'));
    t.ok(
      'promptOverride, rulesOverride e skills são isolados por instância',
      htmlA.includes('PROMPT_CONTROLE_V1') && htmlB.includes('PROMPT_VARIANTE_V2') &&
      rulesA.includes('REGRA_PADRAO_A') && rulesB.includes('REGRA_ALTERNATIVA_B') &&
      !hasSkillA && hasSkillB,
      `hasSkillA=${hasSkillA} hasSkillB=${hasSkillB}`
    );

    // 3. Experimento A/B MCP no Claude + exclusão de .crucible-mcp.json + redação remota + modo cego
    const mcpRunRes = await api('POST', '/api/runs', {
      prompt: 'Teste MCP A/B',
      settings: {
        permissions: 'edits', timeoutMin: 2, repeats: 1, schedule: 'parallel', measureQuota: false,
        experiment: { type: 'ab', axis: 'mcp' },
      },
      instances: [
        { provider: 'claude', model: 'claude-sonnet-5-5', mode: 'pure', variantLabel: 'Sem MCP', mcpConfig: { mode: 'none' } },
        {
          provider: 'claude', model: 'claude-sonnet-5-5', mode: 'pure', variantLabel: 'Com MCP ab-srv',
          mcpConfig: {
            mode: 'custom',
            servers: {
              'ab-srv': { command: 'node', args: ['srv.js'], env: { MY_MCP_SECRET: 'super-secret-token-99' } },
            },
          },
        },
      ],
    });
    t.ok('POST /api/runs aceita variantes mcpConfig para Claude', mcpRunRes.status === 200 && mcpRunRes.data?.instances?.length === 2);
    const mcpRun = await waitFor(async () => {
      const r = await api('GET', `/api/runs/${mcpRunRes.data.id}`);
      return r.data?.instances?.every((i) => i.status === 'done') ? r.data : null;
    }, 15000);
    const noMcpInst = mcpRun.instances.find((i) => i.variantLabel === 'Sem MCP');
    const withMcpInst = mcpRun.instances.find((i) => i.variantLabel === 'Com MCP ab-srv');
    const argvWithMcp = JSON.parse(fs.readFileSync(path.join(app, 'runs', mcpRun.id, withMcpInst.id, 'argv.json'), 'utf8'));
    const hasStrictMcp = argvWithMcp.includes('--strict-mcp-config');
    const mcpFlagIdx = argvWithMcp.indexOf('--mcp-config');
    const mcpFlagPath = mcpFlagIdx >= 0 ? argvWithMcp[mcpFlagIdx + 1] : '';
    const filesList = (await api('GET', `/api/runs/${mcpRun.id}/${withMcpInst.id}/files`)).data || [];
    t.ok(
      'Claude recebe --strict-mcp-config --mcp-config .crucible-mcp.json, arquivo fica oculto em listFiles e leaks=0',
      hasStrictMcp && mcpFlagPath.endsWith('.crucible-mcp.json') && fs.existsSync(mcpFlagPath) &&
      !filesList.some((f) => f.path === '.crucible-mcp.json') && (withMcpInst.leaks || []).length === 0,
      `strict=${hasStrictMcp} flag=${mcpFlagPath} leaks=${JSON.stringify(withMcpInst.leaks)}`
    );

    // Share cego não vaza variantLabel, promptOverride, experiment, .crucible-mcp.json nem MY_MCP_SECRET
    const shareBlind = await api('POST', `/api/runs/${mcpRun.id}/share`, { blind: true, includeLogs: true });
    const shareOpen = await api('POST', `/api/runs/${mcpRun.id}/share`, { blind: false, includeLogs: false });
    const dataBlindText = fs.readFileSync(path.join(app, 'shares', shareBlind.data.folder, 'data.js'), 'utf8');
    const dataOpenText = fs.readFileSync(path.join(app, 'shares', shareOpen.data.folder, 'data.js'), 'utf8');
    t.ok(
      'createShare cego omite variantLabel/experiment e nenhum share vaza MY_MCP_SECRET ou .crucible-mcp.json',
      !dataBlindText.includes('Com MCP ab-srv') && !dataBlindText.includes('Sem MCP') && !dataBlindText.includes('"experiment"') &&
      !dataBlindText.includes('super-secret-token-99') && !dataOpenText.includes('super-secret-token-99') &&
      !fs.existsSync(path.join(app, 'shares', shareOpen.data.folder, 'resultados', withMcpInst.id, '.crucible-mcp.json'))
    );

    // Remoto nunca vê MY_MCP_SECRET
    const rCfg = await api('POST', '/api/remote/config', { enabled: true, lanPort: 0, relayMode: 'none' });
    const lanUrl = `http://127.0.0.1:${rCfg.data.lanPort}`;
    const pair = await api('POST', '/api/remote/pair', {});
    const offer = decodePairingUri(pair.data.uri);
    const paired = await httpReq(lanUrl, 'POST', '/api/remote/pair/complete', {
      headers: { 'content-type': 'application/json' },
      body: { offerId: offer.offerId, offerSecret: offer.offerSecret, deviceName: 'Android' },
    });
    const creds = decryptJson(paired.json, offer.e2eKey, offer.offerId);
    const remRun = await httpReq(lanUrl, 'GET', `/api/runs/${mcpRun.id}`, {
      headers: { authorization: `Bearer ${creds.deviceToken}` },
    });
    t.ok(
      'GET /api/runs/:id via acesso remoto redige segredos de mcpConfig.servers.*.env',
      remRun.status === 200 && !remRun.body.includes('super-secret-token-99')
    );
  } finally {
    await stopServer(srv);
    await cleanup(app);
    t.end();
  }
})();
