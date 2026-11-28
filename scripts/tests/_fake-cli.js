// CLI falso para os testes: imita a saída stream-json do Claude Code sem chamar modelo nenhum (não gasta cota).
// Lê o prompt do stdin, escreve index.html (acumulando os turnos), emite init (com session_id), uma chamada de ferramenta,
// o resultado com custo e sai. Marcadores no prompt: DORMIR=<ms> espera antes de terminar; FALHAR sai com código 1.
// Com --resume <id> continua a "sessão" (o mesmo id) e acrescenta o turno ao index.html.
const fs = require('fs');
const crypto = require('crypto');
const args = process.argv.slice(2);
const ri = args.indexOf('--resume');
const session = ri >= 0 ? args[ri + 1] : crypto.randomBytes(8).toString('hex');
const toolId = `tool-${Date.now()}`;
let prompt = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c) => (prompt += c));
process.stdin.on('end', () => {
  const out = (o) => process.stdout.write(JSON.stringify(o) + '\n');
  out({ type: 'system', subtype: 'init', session_id: session, model: 'fake', mcp_servers: [], skills: [], plugins: [], tools: ['Write'], apiKeySource: 'none' });
  // O Claude Code real emite a leitura de cota logo no início; os testes precisam passar por esse caminho.
  out({ type: 'rate_limit_event', rate_limit_info: { status: 'allowed', unifiedWindows: { five_hour: { utilization: 0.2, resetsAt: Math.floor(Date.now() / 1000) + 3600, status: 'allowed' } } } });
  out({ type: 'assistant', message: { id: `msg-${Date.now()}`, content: [{ type: 'tool_use', id: toolId, name: 'Write', input: { file_path: 'index.html' } }], usage: { input_tokens: 100, output_tokens: 50 } } });
  const prev = fs.existsSync('index.html') ? fs.readFileSync('index.html', 'utf8') : '<!doctype html><title>fake</title>\n';
  fs.writeFileSync('index.html', prev + `<p data-turn>${prompt.replace(/[<>&]/g, '')}</p>\n`);
  const wait = Number((prompt.match(/DORMIR=(\d+)/) || [])[1] || 0);
  setTimeout(() => {
    out({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: toolId, content: 'ok' }] } });
    out({ type: 'assistant', message: { id: `msg2-${Date.now()}`, content: [{ type: 'text', text: 'Pronto.' }], usage: { input_tokens: 120, output_tokens: 10 } } });
    out({ type: 'result', subtype: 'success', total_cost_usd: 0.01, num_turns: 2, duration_api_ms: 5, usage: { input_tokens: 220, output_tokens: 60 }, result: 'Pronto.' });
    process.exit(/FALHAR/.test(prompt) ? 1 : 0);
  }, wait);
});
