// FT-04: parsers da saída dos CLIs (lib/parsers.js) com linhas de exemplo de cada formato, e a linha do tempo (lib/timeline.js).
// Os exemplos de OpenCode, Cursor e Aider seguem a documentação dos formatos; não substituem um benchmark real com esses CLIs.
const { checker, path } = require('./_helper');
const REPO = path.resolve(__dirname, '..', '..');
const { PARSERS } = require(path.join(REPO, 'lib', 'parsers.js'));
const { summarizeTimeline, toolCat } = require(path.join(REPO, 'lib', 'timeline.js'));

// Contexto falso que registra tudo o que o parser fizer.
function fakeCtx(inst = {}) {
  const c = { logs: [], sets: [], totals: [], reports: [], session: null, tl: [], texts: [], asked: null, quota: null };
  let t = 0;
  return {
    c,
    ctx: {
      run: { id: 'r' }, inst: { skills: [], mode: 'pure', ...inst },
      writeLog: (l) => c.logs.push(l), onText: (x) => c.texts.push(x), markAsked: (w) => (c.asked = w),
      tracker: { set: (id, u) => c.sets.push([id, u]), totals: (u) => c.totals.push(u) },
      report: (p) => c.reports.push(p), setSession: (id) => (c.session = id), onQuota: (q) => (c.quota = q),
      tl: {
        start: (id, name, d) => c.tl.push({ ev: 'start', id: String(id), name, cat: toolCat(name), t: t++ }),
        end: (id, err) => { const open = c.tl.find((e) => e.ev === 'start' && e.id === String(id) && !e.closed); if (!open) return false; open.closed = true; c.tl.push({ ev: 'end', id: String(id), error: !!err, t: t++ }); return true; },
        point: (name) => c.tl.push({ ev: 'tool', name, cat: toolCat(name), t: t++ }),
        text: () => {},
      },
    },
  };
}
const feed = (parser, ctx, objs) => { const p = parser(ctx); for (const o of objs) p(typeof o === 'string' ? o : JSON.stringify(o)); if (p.end) p.end(); };
const sumReports = (c, k) => c.reports.reduce((a, r) => (r[k] != null ? r[k] : a), undefined);

const t = checker('FT-04: parsers dos CLIs e linha do tempo');

// Claude Code
{
  const { c, ctx } = fakeCtx();
  feed(PARSERS['claude-stream'], ctx, [
    { type: 'system', subtype: 'init', session_id: 'abc', model: 'claude-opus-5-5', mcp_servers: [{ name: 'x' }], skills: [], plugins: [], tools: [], apiKeySource: 'none' },
    { type: 'rate_limit_event', rate_limit_info: { status: 'allowed', unifiedWindows: { five_hour: { utilization: 0.3, resetsAt: 123 } } } },
    { type: 'assistant', message: { id: 'm1', content: [{ type: 'tool_use', id: 't1', name: 'Read', input: { file_path: 'a.js' } }], usage: { input_tokens: 10, output_tokens: 5 } } },
    { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', is_error: true, content: 'não existe' }] } },
    { type: 'result', subtype: 'success', total_cost_usd: 0.5, num_turns: 3, usage: { input_tokens: 10, output_tokens: 5 }, result: 'Feito. Quer mais alguma coisa?' },
  ]);
  t.ok('claude: sessão capturada', c.session === 'abc');
  t.ok('claude: MCP fora do modo vira vazamento', c.reports[0].leaks?.[0] === 'MCP x' && c.reports[0].isolation === 'partial');
  t.ok('claude: cota repassada', c.quota?.windows?.five_hour?.utilization === 0.3);
  t.ok('claude: ferramenta com erro na linha do tempo', c.tl.some((e) => e.ev === 'end' && e.error) && c.tl[0].cat === 'leitura');
  t.ok('claude: custo e turnos', sumReports(c, 'costUsd') === 0.5 && sumReports(c, 'turns') === 3);
  t.ok('claude: total de tokens', c.totals[0]?.input === 10 && c.totals[0]?.output === 5);
}
// Codex
{
  const { c, ctx } = fakeCtx();
  feed(PARSERS['codex-json'], ctx, [
    { type: 'thread.started', thread_id: 'th-1' },
    { type: 'item.started', item: { id: 'i1', type: 'command_execution', command: 'npm test' } },
    { type: 'item.completed', item: { id: 'i1', type: 'command_execution', command: 'npm test', exit_code: 1 } },
    { type: 'item.completed', item: { id: 'i2', type: 'file_change', changes: [{ path: 'a.js' }] } },
    { type: 'item.completed', item: { id: 'i3', type: 'agent_message', text: 'Pronto.' } },
    { type: 'turn.completed', usage: { input_tokens: 100, cached_input_tokens: 40, output_tokens: 20, reasoning_output_tokens: 5 } },
  ]);
  t.ok('codex: sessão (thread) capturada', c.session === 'th-1');
  t.ok('codex: comando com erro e edição na linha do tempo', c.tl.some((e) => e.ev === 'end' && e.error) && c.tl.some((e) => e.ev === 'tool' && e.cat === 'escrita'));
  t.ok('codex: uso com cache separado', c.sets[0]?.[1].input === 60 && c.sets[0]?.[1].cacheRead === 40 && c.sets[0]?.[1].thinking === 5);
}
// Antigravity
{
  const { c, ctx } = fakeCtx();
  feed(PARSERS['agy-stream'], ctx, [
    { event: 'init', init: { model: 'g', tools: [1, 2], conversation_id: 'conv-9' } },
    { event: 'step_update', step_update: { step_index: 1, step_type: 'run_command', state: 'RUNNING', command: 'ls' } },
    { event: 'step_update', step_update: { step_index: 1, step_type: 'run_command', state: 'DONE', command: 'ls' } },
    { event: 'step_update', step_update: { step_index: 2, step_type: 'agent_response', text_delta: 'Ok', state: 'DONE' } },
    { event: 'result', result: { num_turns: 2, usage: { input_tokens: 50, cache_read_tokens: 10, output_tokens: 7 } } },
  ]);
  t.ok('agy: id da conversa capturado', c.session === 'conv-9');
  t.ok('agy: passo com início e fim', c.tl.filter((e) => e.ev === 'start').length === 1 && c.tl.some((e) => e.ev === 'end') && c.tl[0].cat === 'shell');
  t.ok('agy: tokens sem contar o cache duas vezes', c.totals[0]?.input === 40 && c.totals[0]?.cacheRead === 10);
}
// OpenCode
{
  const { c, ctx } = fakeCtx();
  feed(PARSERS['opencode-json'], ctx, [
    { type: 'step_start', sessionID: 'ses_1', part: { id: 'p0' } },
    { type: 'tool_use', sessionID: 'ses_1', part: { callID: 'c1', tool: 'write', state: { status: 'completed', input: { filePath: 'index.html' }, title: 'index.html', time: { start: 1, end: 5 } } } },
    { type: 'step_finish', sessionID: 'ses_1', part: { id: 'p1', reason: 'tool-calls', cost: 0.01, tokens: { input: 100, output: 20, reasoning: 3, cache: { read: 50, write: 10 } } } },
    { type: 'text', sessionID: 'ses_1', part: { text: 'Pronto.' } },
    { type: 'step_finish', sessionID: 'ses_1', part: { id: 'p2', reason: 'stop', cost: 0.02, tokens: { input: 10, output: 5, reasoning: 0, cache: { read: 0, write: 0 } } } },
  ]);
  t.ok('opencode: sessão capturada', c.session === 'ses_1');
  t.ok('opencode: ferramenta na linha do tempo como escrita', c.tl[0]?.cat === 'escrita' && c.tl.some((e) => e.ev === 'end'));
  t.ok('opencode: custo somado dos passos', Math.abs(sumReports(c, 'costUsd') - 0.03) < 1e-9, String(sumReports(c, 'costUsd')));
  t.ok('opencode: tokens por passo com cache', c.sets[0]?.[1].cacheRead === 50 && c.sets[0]?.[1].cacheWrite5m === 10 && c.sets.length === 2);
  t.ok('opencode: texto do modelo', c.texts.includes('Pronto.'));
}
// Cursor
{
  const { c, ctx } = fakeCtx();
  feed(PARSERS['cursor-stream'], ctx, [
    { type: 'system', subtype: 'init', session_id: 'cur-1', model: 'Sonnet' },
    { type: 'tool_call', subtype: 'started', call_id: 'k1', session_id: 'cur-1', tool_call: { readToolCall: { args: { path: 'a.md' } } } },
    { type: 'tool_call', subtype: 'completed', call_id: 'k1', session_id: 'cur-1', tool_call: { readToolCall: { args: { path: 'a.md' }, result: { success: {} } } } },
    { type: 'tool_call', subtype: 'started', call_id: 'k2', session_id: 'cur-1', tool_call: { writeToolCall: { args: { path: 'b.html' } } } },
    { type: 'tool_call', subtype: 'completed', call_id: 'k2', session_id: 'cur-1', tool_call: { writeToolCall: { args: { path: 'b.html' }, result: { success: {} } } } },
    { type: 'assistant', session_id: 'cur-1', message: { content: [{ type: 'text', text: 'Feito.' }] } },
    { type: 'result', subtype: 'success', duration_ms: 900, duration_api_ms: 900, is_error: false, result: 'Feito.', session_id: 'cur-1' },
  ]);
  t.ok('cursor: sessão capturada', c.session === 'cur-1');
  t.ok('cursor: leitura e escrita na linha do tempo', c.tl.filter((e) => e.ev === 'start').map((e) => e.cat).join() === 'leitura,escrita', c.tl.map((e) => e.cat).join());
  t.ok('cursor: duração da API', sumReports(c, 'apiDurationMs') === 900);
}
// Aider
{
  const { c, ctx } = fakeCtx();
  feed(PARSERS['aider-text'], ctx, [
    'Aider v0.90.0', 'Model: sonnet with diff edit format',
    'Vou criar o arquivo.', 'Applied edit to index.html',
    'Tokens: 2.4k sent, 1.2k cache hit, 312 received. Cost: $0.0089 message, $0.0089 session.',
    'Tokens: 3k sent, 100 received. Cost: $0.01 message, $0.0189 session.',
  ]);
  t.ok('aider: edição na linha do tempo', c.tl.some((e) => e.ev === 'tool' && e.cat === 'escrita'));
  t.ok('aider: tokens com k e cache', c.sets[0]?.[1].input === 2400 && c.sets[0]?.[1].cacheRead === 1200 && c.sets[0]?.[1].output === 312, JSON.stringify(c.sets[0]));
  t.ok('aider: custo é o acumulado da sessão', sumReports(c, 'costUsd') === 0.0189);
  t.ok('aider: linhas de sessão não viram texto do modelo', !c.texts.some((x) => /Aider v|Model:/.test(x)));
}
// Linha do tempo: união dos intervalos e primeira escrita.
{
  const ev = [
    { ev: 'turn-start', t: 0 },
    { ev: 'start', id: 'a', cat: 'leitura', t: 100 }, { ev: 'start', id: 'b', cat: 'leitura', t: 150 },
    { ev: 'end', id: 'a', t: 300 }, { ev: 'end', id: 'b', t: 400, error: true },
    { ev: 'start', id: 'c', cat: 'escrita', t: 500 }, { ev: 'end', id: 'c', t: 600 },
    { ev: 'tool', cat: 'shell', t: 700 }, { ev: 'turn-end', t: 1000 },
  ];
  const sm = summarizeTimeline(ev);
  t.ok('linha do tempo: chamadas paralelas não contam em dobro', sm.toolMs === 400, String(sm.toolMs));
  t.ok('linha do tempo: chamadas, erros e primeira escrita', sm.calls === 4 && sm.errors === 1 && sm.firstWriteMs === 500 && sm.totalMs === 1000, JSON.stringify(sm));
  t.ok('categorias: TodoWrite é planejamento, WebFetch é web, Bash é shell', toolCat('TodoWrite') === 'planejamento' && toolCat('WebFetch') === 'web' && toolCat('Bash') === 'shell' && toolCat('Task') === 'subagente');
}
t.end();
