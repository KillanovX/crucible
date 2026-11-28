// Parsers da saída de cada CLI (claude, agy, codex, opencode, cursor, aider). Sem estado global: tudo passa pelo contexto do turno.
const { short } = require('./util');

function parseClaudeRateLimit(info) {
  const windows = {};
  for (const [k, w] of Object.entries(info.unifiedWindows || {})) windows[k] = { utilization: w.utilization, resetsAt: w.resetsAt, status: w.status };
  if (!Object.keys(windows).length && info.rateLimitType) windows[info.rateLimitType] = { utilization: info.utilization, resetsAt: info.resetsAt, status: info.status };
  return { at: new Date().toISOString(), status: info.status, windows };
}

// Cada parser recebe o contexto do turno e devolve uma função que trata uma linha da saída do CLI. Contrato do contexto:
//   writeLog(linha)            log legível (prefixos: modelo:, ferramenta:, sessão:, aviso:, bloqueado:, fim:, resposta:)
//   tracker.set(id, uso)       uso parcial de uma chamada; tracker.totals(uso) = total final do turno
//   report(patch)              custo/turnos/etc. do turno (somados entre turnos da conversa) e outros campos da instância
//   setSession(id)             id da sessão, usado para continuar a conversa no turno seguinte
//   tl.start(id, nome, detalhe) / tl.end(id, erro) / tl.point(nome, detalhe) / tl.text(t)   linha do tempo
//   onText(t), markAsked(motivo), onQuota(leitura)   leitura de cota (só o Claude informa)
// A função devolvida pode ter .end(), chamado quando o processo termina (parsers de texto que acumulam estado).
function claudeUsage(u = {}) {
  const hasSplit = u.cache_creation && (u.cache_creation.ephemeral_5m_input_tokens != null || u.cache_creation.ephemeral_1h_input_tokens != null);
  return {
    input: u.input_tokens || 0,
    cacheRead: u.cache_read_input_tokens || 0,
    cacheWrite5m: hasSplit ? u.cache_creation.ephemeral_5m_input_tokens || 0 : u.cache_creation_input_tokens || 0,
    cacheWrite1h: hasSplit ? u.cache_creation.ephemeral_1h_input_tokens || 0 : 0,
    output: u.output_tokens || 0,
    thinking: 0,
  };
}

function claudeStreamParser({ inst, writeLog, tracker, onText, markAsked, report, setSession, tl, onQuota }) {
  const currentMsg = {}; // por agente (principal / subagente) -> id da mensagem em streaming
  return (line) => {
    let msg; try { msg = JSON.parse(line); } catch { return writeLog(line); }
    const agentKey = msg.parent_tool_use_id || 'main';
    if (msg.type === 'stream_event') {
      const ev = msg.event || {};
      if (ev.type === 'message_start' && ev.message) { currentMsg[agentKey] = ev.message.id; tracker.set(ev.message.id, claudeUsage(ev.message.usage)); }
      else if (ev.type === 'message_delta' && ev.usage && currentMsg[agentKey]) tracker.set(currentMsg[agentKey], claudeUsage(ev.usage));
      return;
    }
    if (msg.type === 'system' && msg.subtype === 'init') {
      setSession(msg.session_id);
      const loaded = { mcp: (msg.mcp_servers || []).map((m) => m.name), skills: msg.skills || [], plugins: (msg.plugins || []).map((x) => x.name || x), tools: (msg.tools || []).length };
      const allowedSkills = new Set(inst.skills.map((s) => s.split('::')[1]));
      const leaks = inst.mode === 'full' ? [] : [
        ...loaded.mcp.map((n) => `MCP ${n}`),
        ...loaded.plugins.map((n) => `plugin ${n}`),
        ...loaded.skills.filter((n) => !allowedSkills.has(n)).map((n) => `skill ${n}`),
      ];
      const missing = [...allowedSkills].filter((n) => !loaded.skills.includes(n));
      if (missing.length) writeLog(`aviso: skill pedida não carregou: ${missing.join(', ')}`);
      report({
        loadedContext: loaded, leaks, isolation: inst.mode === 'full' ? 'none' : leaks.length ? 'partial' : 'strict', isolationVerified: true,
        billing: msg.apiKeySource === 'none' ? 'subscription' : 'api',
      });
      writeLog(`sessão: sessão iniciada · modelo ${msg.model || '?'} · ${loaded.mcp.length} MCP · ${loaded.skills.length} skills · ${loaded.plugins.length} plugins`);
      if (leaks.length) writeLog(`aviso: fora do modo "${inst.mode}": ${leaks.join(', ')}`);
      return;
    }
    if (msg.type === 'rate_limit_event' && msg.rate_limit_info) { onQuota(parseClaudeRateLimit(msg.rate_limit_info)); return; }
    if (msg.type === 'assistant') {
      if (msg.message?.id && msg.message.usage) tracker.set(msg.message.id, claudeUsage(msg.message.usage));
      for (const c of msg.message?.content || []) {
        if (c.type === 'text' && c.text.trim()) { writeLog(`modelo: ${short(c.text, 300)}`); onText(c.text); tl.text(c.text); }
        else if (c.type === 'tool_use') {
          if (c.name === 'AskUserQuestion') markAsked('AskUserQuestion');
          const inp = c.input || {};
          const detail = inp.file_path || inp.command || inp.skill || inp.pattern || inp.path || inp.description || JSON.stringify(inp);
          writeLog(`ferramenta: ${c.name} ${short(detail)}`);
          tl.start(c.id, c.name, detail);
        }
      }
      return;
    }
    if (msg.type === 'user') {
      for (const c of msg.message?.content || []) {
        if (c.type !== 'tool_result') continue;
        tl.end(c.tool_use_id, c.is_error);
        if (c.is_error) writeLog(`aviso: ${short(typeof c.content === 'string' ? c.content : JSON.stringify(c.content))}`);
      }
      return;
    }
    if (msg.type === 'result') {
      tracker.totals(claudeUsage(msg.usage));
      report({
        costUsd: msg.total_cost_usd, turns: msg.num_turns, apiDurationMs: msg.duration_api_ms,
        permissionDenials: (msg.permission_denials || []).length,
        modelUsage: msg.modelUsage ? Object.fromEntries(Object.entries(msg.modelUsage).map(([k, v]) => [k, { in: (v.inputTokens || 0) + (v.cacheReadInputTokens || 0) + (v.cacheCreationInputTokens || 0), out: v.outputTokens, cost: v.costUSD }])) : undefined,
      });
      for (const d of msg.permission_denials || []) writeLog(`bloqueado: ${d.tool_name} ${short(d.tool_input?.command || d.tool_input?.file_path || '')}`);
      writeLog(`fim: ${msg.subtype || 'result'} · ${msg.num_turns ?? '?'} turnos · $${(msg.total_cost_usd ?? 0).toFixed(4)}`);
      if (msg.result) { writeLog(`resposta: ${short(msg.result, 600)}`); onText(msg.result); }
    }
  };
}

function agyUsage(u = {}) {
  const cacheRead = u.cache_read_tokens || 0;
  // Convenção Gemini: input_tokens já inclui os tokens lidos do cache.
  return { input: Math.max(0, (u.input_tokens || 0) - cacheRead), cacheRead, cacheWrite5m: 0, cacheWrite1h: 0, output: u.output_tokens || 0, thinking: u.thinking_tokens || 0 };
}
// Id da conversa do agy: o formato do evento init não é documentado; procuramos os nomes de campo prováveis.
const agySessionId = (msg) => msg.init?.conversation_id || msg.init?.conversationId || msg.init?.session_id || msg.init?.cascade_id
  || msg.conversation_id || msg.conversationId || msg.session_id || msg.result?.conversation_id || null;
function agyStreamParser({ inst, writeLog, tracker, onText, markAsked, report, setSession, tl }) {
  const stepText = {};
  return (line) => {
    let msg; try { msg = JSON.parse(line); } catch { return writeLog(line); }
    if (/"ask_(question|custom_permission)"/.test(line) && msg.event !== 'init') markAsked('ask_question');
    if (agySessionId(msg)) setSession(agySessionId(msg));
    if (msg.event === 'init') {
      report({ loadedContext: { tools: (msg.init?.tools || []).length }, isolationVerified: false });
      return writeLog(`sessão: sessão iniciada · modelo ${msg.init?.model || '?'} · ${(msg.init?.tools || []).length} ferramentas`);
    }
    if (msg.event === 'step_update') {
      const s = msg.step_update || {};
      const k = s.step_index;
      const isTool = s.step_type && s.step_type !== 'agent_response' && s.step_type !== 'user_input';
      const name = s.tool_name || s.tool?.name || s.name || s.step_type || '';
      const detail = s.file_path || s.command || s.tool?.args?.file_path || s.tool?.args?.command || '';
      if (s.text_delta) stepText[k] = (stepText[k] || '') + s.text_delta;
      if (s.usage) tracker.set(`step-${k}`, agyUsage(s.usage));
      if (isTool && s.state !== 'DONE') tl.start(`step-${k}`, name, detail);
      if (s.state === 'DONE') {
        if (s.step_type === 'agent_response') { if (stepText[k]?.trim()) { writeLog(`modelo: ${short(stepText[k], 300)}`); onText(stepText[k]); tl.text(stepText[k]); } }
        else if (isTool) {
          writeLog(`ferramenta: ${s.step_type}${name !== s.step_type ? ' ' + name : ''}${detail ? ' ' + short(detail) : ''}`);
          if (!tl.end(`step-${k}`)) tl.point(name, detail);
        }
      }
      return;
    }
    if (msg.event === 'result') {
      const r = msg.result || {};
      if (r.usage) tracker.totals(agyUsage(r.usage));
      report({ turns: r.num_turns });
      writeLog(`fim: ${r.status || 'result'} · ${r.num_turns ?? '?'} turnos`);
      if (r.response) { writeLog(`resposta: ${short(r.response, 600)}`); onText(r.response); }
      return;
    }
    writeLog(short(line, 400));
  };
}

function codexJsonParser({ writeLog, tracker, onText, report, setSession, tl }) {
  let turn = 0;
  return (line) => {
    let msg; try { msg = JSON.parse(line); } catch { return writeLog(line); }
    if (msg.type === 'thread.started') { setSession(msg.thread_id); return; }
    if (msg.type === 'item.started' && msg.item) {
      const it = msg.item;
      if (it.type === 'command_execution') tl.start(it.id, 'shell', it.command);
      return;
    }
    if (msg.type === 'item.completed' && msg.item) {
      const it = msg.item;
      if (it.type === 'agent_message' && it.text) { writeLog(`modelo: ${short(it.text, 300)}`); onText(it.text); tl.text(it.text); }
      else if (it.type === 'command_execution') { writeLog(`ferramenta: shell ${short(it.command)}`); if (!tl.end(it.id, it.exit_code != null && it.exit_code !== 0)) tl.point('shell', it.command); }
      else if (it.type === 'file_change') { const files = (it.changes || []).map((c) => c.path).join(', '); writeLog(`ferramenta: edit ${short(files)}`); tl.point('file_change', files); }
      else if (it.type !== 'reasoning') { writeLog(`ferramenta: ${it.type}`); tl.point(it.type, ''); }
      return;
    }
    if (msg.type === 'turn.completed' && msg.usage) {
      const u = msg.usage, cached = u.cached_input_tokens || 0;
      tracker.set(`turn-${turn++}`, { input: Math.max(0, (u.input_tokens || 0) - cached), cacheRead: cached, output: u.output_tokens || 0, thinking: u.reasoning_output_tokens || 0 });
      report({ turns: turn });
      return;
    }
    if (msg.type === 'turn.failed' || msg.type === 'error') return writeLog(`aviso: ${short(msg.error?.message || msg.message || line, 400)}`);
    if (!/^(thread|turn)\.started$|^item\.updated$/.test(msg.type)) writeLog(short(line, 300));
  };
}

// OpenCode (`opencode run --format json`): eventos step_start, text, tool_use (só quando a ferramenta termina), step_finish
// (com part.tokens e part.cost) e error. Todos trazem sessionID. Experimental: escrito a partir da documentação do formato.
function opencodeJsonParser({ writeLog, tracker, onText, report, setSession, tl }) {
  let steps = 0, cost = 0, anyCost = false;
  return (line) => {
    let msg; try { msg = JSON.parse(line); } catch { return writeLog(line); }
    if (msg.sessionID) setSession(msg.sessionID);
    const part = msg.part || {};
    if (msg.type === 'text' && part.text?.trim()) { writeLog(`modelo: ${short(part.text, 300)}`); onText(part.text); tl.text(part.text); return; }
    if (msg.type === 'tool_use') {
      const st = part.state || {};
      const inp = st.input || {};
      const detail = st.title || inp.filePath || inp.file_path || inp.command || inp.path || inp.pattern || '';
      writeLog(`ferramenta: ${part.tool || '?'} ${short(detail)}`);
      // tool_use chega só no fim; state.time traz início e fim, então a duração é registrada direto.
      if (st.time?.start && st.time?.end) { tl.start(part.callID, part.tool, detail); tl.end(part.callID, st.status === 'error'); }
      else tl.point(part.tool, detail);
      return;
    }
    if (msg.type === 'step_finish') {
      const t = part.tokens || {};
      tracker.set(part.id || `step-${steps}`, { input: t.input || 0, cacheRead: t.cache?.read || 0, cacheWrite5m: t.cache?.write || 0, output: t.output || 0, thinking: t.reasoning || 0 });
      steps++;
      if (typeof part.cost === 'number') { cost += part.cost; anyCost = true; }
      report({ turns: steps, ...(anyCost && cost > 0 ? { costUsd: cost } : {}) });
      if (part.reason === 'stop') writeLog(`fim: stop · ${steps} passos${anyCost && cost > 0 ? ` · $${cost.toFixed(4)}` : ''}`);
      return;
    }
    if (msg.type === 'error') return writeLog(`aviso: ${short(msg.error?.data?.message || msg.error?.name || line, 400)}`);
    if (msg.type !== 'step_start') writeLog(short(line, 300));
  };
}

// Cursor CLI (`cursor-agent -p --output-format stream-json`): system/init, assistant, tool_call started/completed e result.
// Não traz uso de tokens. Experimental: escrito a partir da documentação do formato.
function cursorStreamParser({ writeLog, onText, report, setSession, tl }) {
  const toolName = (tc = {}) => { const k = Object.keys(tc)[0] || ''; return k === 'function' ? tc.function?.name || 'função' : k.replace(/ToolCall$/, ''); };
  const toolDetail = (tc = {}) => { const v = Object.values(tc)[0] || {}; const a = v.args || {}; return a.path || a.command || a.pattern || v.arguments || ''; };
  return (line) => {
    let msg; try { msg = JSON.parse(line); } catch { return writeLog(line); }
    if (msg.session_id) setSession(msg.session_id);
    if (msg.type === 'system' && msg.subtype === 'init') { report({ isolationVerified: false }); return writeLog(`sessão: sessão iniciada · modelo ${msg.model || '?'}`); }
    if (msg.type === 'assistant') {
      if (msg.model_call_id) return; // cópia antes de uma chamada de ferramenta (só com --stream-partial-output)
      const text = (msg.message?.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('');
      if (text.trim()) { writeLog(`modelo: ${short(text, 300)}`); onText(text); tl.text(text); }
      return;
    }
    if (msg.type === 'tool_call') {
      const name = toolName(msg.tool_call), detail = toolDetail(msg.tool_call);
      if (msg.subtype === 'started') { writeLog(`ferramenta: ${name} ${short(detail)}`); tl.start(msg.call_id, name, detail); }
      else if (msg.subtype === 'completed') { const res = Object.values(msg.tool_call || {})[0]?.result; if (!tl.end(msg.call_id, !!res?.error)) tl.point(name, detail); }
      return;
    }
    if (msg.type === 'result') {
      report({ apiDurationMs: msg.duration_api_ms });
      writeLog(`fim: ${msg.subtype || 'result'}${msg.is_error ? ' (erro)' : ''}`);
      if (msg.result) { writeLog(`resposta: ${short(msg.result, 600)}`); onText(msg.result); }
      return;
    }
    if (msg.type !== 'user') writeLog(short(line, 300));
  };
}

// Aider: só texto. Tokens e custo vêm da linha "Tokens: 2.4k sent, 312 received. Cost: $0.0089 message, $0.0089 session."
// (o custo da sessão é o acumulado; num turno seguinte com --restore-chat-history ele recomeça do zero).
const aiderNum = (s) => { const m = String(s).match(/([\d.,]+)\s*([km]?)/i); if (!m) return 0; const n = parseFloat(m[1].replace(/,/g, '')); return Math.round(n * ({ k: 1e3, m: 1e6 }[m[2].toLowerCase()] || 1)); };
function aiderTextParser({ writeLog, tracker, onText, report, tl }) {
  let msgs = 0, lastSession = null;
  const fn = (line) => {
    const l = line.replace(/\r$/, '');
    if (!l.trim()) return;
    const tok = l.match(/^Tokens:\s*(.+?)\s+received\./i);
    if (tok) {
      // Partes "N rótulo" separadas por vírgula: "2.4k sent", "1.2k cache write", "800 cache hit", "312" (o último é o recebido).
      const parts = tok[1].split(',').map((x) => x.trim());
      const pick = (re) => { const x = parts.find((p) => re.test(p)); return x ? aiderNum(x) : 0; };
      tracker.set(`msg-${msgs++}`, { input: pick(/sent/i), cacheRead: pick(/cache hit/i), cacheWrite5m: pick(/cache write/i), output: aiderNum(parts[parts.length - 1]) });
      const cost = l.match(/\$([\d.]+)\s+session/i);
      if (cost) lastSession = Number(cost[1]);
      report({ turns: msgs, ...(lastSession != null ? { costUsd: lastSession } : {}) });
      return writeLog(`fim: ${short(l, 300)}`);
    }
    const applied = l.match(/^Applied edit to (.+)$/i);
    if (applied) { writeLog(`ferramenta: edit ${applied[1]}`); tl.point('edit', applied[1]); return; }
    if (/^(Aider v|Model:|Git repo:|Repo-map:|Added .* to the chat|Use \/help)/i.test(l)) return writeLog(`sessão: ${short(l, 200)}`);
    onText(l);
    writeLog(`modelo: ${short(l, 300)}`);
  };
  return fn;
}

const PARSERS = {
  'claude-stream': claudeStreamParser, 'agy-stream': agyStreamParser, 'codex-json': codexJsonParser,
  'opencode-json': opencodeJsonParser, 'cursor-stream': cursorStreamParser, 'aider-text': aiderTextParser,
};

module.exports = { PARSERS, parseClaudeRateLimit, claudeUsage, agyUsage };
