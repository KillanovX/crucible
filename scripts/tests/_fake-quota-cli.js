// Uso interno dos testes (não rode direto): CLIs falsos para as leituras de cota (ft07). Nenhum modelo é chamado, nada gasta cota.
//   node _fake-quota-cli.js claude ...   sonda do Claude: --version imprime a versão; o resto vai para o _fake-cli.js (rate_limit_event + result)
//   node _fake-quota-cli.js agy ...      `agy models` (lista curta) e `agy -p "/quota" --output-format json` (pools gemini-5h e gemini-weekly)
//   node _fake-quota-cli.js codex app-server   JSON-RPC por stdio: initialize e account/rateLimits/read
// FAKE_QUOTA_LOG=<arquivo> grava uma linha por chamada ("claude", "agy quota", "codex app-server", "<cli> --version"...). FAKE_QUOTA_SLEEP=<ms> atrasa a sonda do Claude.
const fs = require('fs');
const path = require('path');
const [tool, ...rest] = process.argv.slice(2);
const log = (s) => { if (process.env.FAKE_QUOTA_LOG) fs.appendFileSync(process.env.FAKE_QUOTA_LOG, s + '\n'); };
const now = Math.floor(Date.now() / 1000);

if (tool === 'claude') {
  if (rest.includes('--version')) { log('claude --version'); console.log('9.9.9 (Claude Code falso)'); process.exit(0); }
  log('claude');
  const wait = Number(process.env.FAKE_QUOTA_SLEEP || 0);
  // _fake-cli.js lê o stdin ao ser carregado; o atraso vem antes, o stdin fica no buffer.
  setTimeout(() => require(path.join(__dirname, '_fake-cli.js')), wait);
} else if ((tool === 'agy' || tool === 'codex') && rest.includes('--version')) {
  // O servidor lê a versão de cada CLI ao detectá-lo (aviso de versão não testada); não gasta nem lê cota.
  log(`${tool} --version`); console.log(tool === 'agy' ? '1.0.0' : 'codex-cli 0.0.1'); process.exit(0);
} else if (tool === 'agy') {
  if (rest.includes('models')) {
    log('agy models');
    process.stdout.write([
      'gemini-4-neon-xhigh\tGemini 4 Neon (XHigh)',
      'gemini-4-neon-high\tGemini 4 Neon (High)',
      'gemini-4-neon-medium\tGemini 4 Neon (Medium)',
      'gemini-4-neon-low\tGemini 4 Neon (Low)',
      'gemini-pro-orchestrator-neon\tOrchestrator (Neon)',
    ].join('\n') + '\n');
    process.exit(0);
  }
  log('agy quota');
  const iso = (s) => new Date(s * 1000).toISOString();
  const buckets = [
    { id: 'gemini-5h', name: 'Five Hour Limit Remaining', window: '5h', remaining_fraction: 0.7, reset_time: iso(now + 3600) },
    { id: 'gemini-weekly', name: 'Weekly Limit Remaining', window: 'weekly', remaining_fraction: 0.4, reset_time: iso(now + 86400 * 3) },
  ];
  process.stdout.write(JSON.stringify({ command: { data: { groups: [{ name: 'Gemini Models', description: '', buckets }] } } }));
  process.exit(0);
} else if (tool === 'codex' && rest[0] === 'app-server') {
  let buf = '';
  const send = (o) => process.stdout.write(JSON.stringify(o) + '\n');
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (c) => {
    buf += c; let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const l = buf.slice(0, i); buf = buf.slice(i + 1);
      let m; try { m = JSON.parse(l); } catch { continue; }
      if (m.method === 'initialize') send({ id: m.id, result: { userAgent: 'fake', codexHome: '', platformFamily: 'fake', platformOs: 'fake' } });
      else if (m.method === 'account/rateLimits/read') {
        log('codex app-server');
        const snap = { limitId: 'codex', limitName: null, primary: { usedPercent: 12, windowDurationMins: 300, resetsAt: now + 3600 }, secondary: { usedPercent: 30, windowDurationMins: 10080, resetsAt: now + 86400 * 4 }, planType: 'plus' };
        send({ id: m.id, result: { ordinaryUsageAllowed: true, rateLimits: snap, rateLimitsByLimitId: { codex: snap } } });
      } else if (m.method === 'model/list') {
        log('codex models');
        send({
          id: m.id,
          result: {
            data: [
              { id: 'gpt-6.3-astra', model: 'gpt-6.3-astra', displayName: 'GPT-6.3-Astra', hidden: false, supportedReasoningEfforts: [{ reasoningEffort: 'low' }, { reasoningEffort: 'medium' }, { reasoningEffort: 'high' }, { reasoningEffort: 'xhigh' }, { reasoningEffort: 'max' }] },
              { id: 'gpt-6.2-sol', model: 'gpt-6.2-sol', displayName: 'GPT-6.2-Sol', hidden: false, supportedReasoningEfforts: [{ reasoningEffort: 'low' }, { reasoningEffort: 'medium' }, { reasoningEffort: 'high' }] },
              { id: 'gpt-hidden-internal', model: 'gpt-hidden-internal', displayName: 'Hidden', hidden: true },
            ],
            nextCursor: null,
          },
        });
      }
    }
  });
  process.stdin.on('end', () => process.exit(0));
} else {
  log(`desconhecido ${tool} ${rest.join(' ')}`);
  process.exit(2);
}
