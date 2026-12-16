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

// Plugins e skills que vêm com o próprio Claude Code não contam como vazamento do modo "Só o modelo".
const CLAUDE_BUILTIN_SKILLS = new Set([
  'deep-research', 'design', 'design-sync', 'dataviz', 'update-config', 'verify', 'debug',
  'code-review', 'simplify', 'batch', 'fewer-permission-prompts', 'doctor', 'claude-approvals',
  'loop', 'schedule', 'claude-api', 'workflow-authoring', 'run', 'run-skill-generator',
  'plugin-authoring', 'keybindings-help', 'remember', 'security-review', 'skill-creator',
  'claude-developer-platform',
]);
const isBuiltinClaudePlugin = (x) => (x && typeof x === 'object' && (x.path === 'builtin' || String(x.source || '').endsWith('@builtin'))) || /^cc-plugin-/.test(String(x?.name || x));
// userSkillNames: skills do usuário com o mesmo nome de uma embutida contam como vazamento.
function computeClaudeLeaks(inst, loaded, rawPlugins = null, userSkillNames = new Set()) {
  if (inst.mode === 'full') return [];
  const allowedSkills = new Set((inst.skills || []).map((s) => s.split('::')[1]));
  const allowedPlugins = new Set((inst.plugins || []).map((pid) => String(pid).split('@')[0]));
  const allowedMcp = new Set(
    inst.mcpConfig?.mode === 'custom' && inst.mcpConfig.servers && typeof inst.mcpConfig.servers === 'object'
      ? Object.keys(inst.mcpConfig.servers)
      : []
  );
  const builtin = (n) => CLAUDE_BUILTIN_SKILLS.has(n) && !userSkillNames.has(n);
  const extPlugins = (rawPlugins || loaded.plugins || []).filter((x) => !isBuiltinClaudePlugin(x)).map((x) => x?.name || x);
  return [
    ...(loaded.mcp || []).filter((n) => !allowedMcp.has(n)).map((n) => `MCP ${n}`),
    ...extPlugins.filter((n) => !allowedPlugins.has(String(n).split('@')[0])).map((n) => `plugin ${n}`),
    ...(loaded.skills || []).filter((n) => !allowedSkills.has(n) && !allowedPlugins.has(String(n).split(':')[0]) && !builtin(n)).map((n) => `skill ${n}`),
  ];
}

function claudeStreamParser({ inst, writeLog, tracker, onText, markAsked, report, setSession, tl, onQuota, computeLeaks = computeClaudeLeaks }) {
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
      const rawPlugins = msg.plugins || [];
      const externalPlugins = rawPlugins.filter((x) => !isBuiltinClaudePlugin(x)).map((x) => x?.name || x);
      const loaded = { mcp: (msg.mcp_servers || []).map((m) => m.name), skills: msg.skills || [], plugins: externalPlugins, tools: (msg.tools || []).length };
      const allowedSkills = new Set(inst.skills.map((s) => s.split('::')[1]));
      const leaks = computeLeaks(inst, loaded, rawPlugins);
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
    if (msg.type === 'rate_limit_event' && msg.rate_limit_info) {
      const parsedQuota = parseClaudeRateLimit(msg.rate_limit_info);
      onQuota(parsedQuota);
      const st = String(msg.rate_limit_info.status || parsedQuota?.windows?.five_hour?.status || '').toLowerCase();
      if (st === 'rejected' || st === 'limited' || st === 'blocked') {
        report({
          rateLimited: {
            resetsAt: parsedQuota?.windows?.five_hour?.resetsAt || msg.rate_limit_info.resetsAt || undefined,
            reason: short(msg.rate_limit_info.message || 'Limite de janela de cota do Claude atingido.', 240),
          },
        });
      }
      return;
    }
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
      const resStr = String(msg.result || '');
      const isRl = (msg.is_error || msg.subtype === 'error_during_execution') && /rate[_ ]?limit|usage limit|429|quota|try again/i.test(resStr);
      report({
        costUsd: msg.total_cost_usd, turns: msg.num_turns, apiDurationMs: msg.duration_api_ms,
        permissionDenials: (msg.permission_denials || []).length,
        modelUsage: msg.modelUsage ? Object.fromEntries(Object.entries(msg.modelUsage).map(([k, v]) => [k, { in: (v.inputTokens || 0) + (v.cacheReadInputTokens || 0) + (v.cacheCreationInputTokens || 0), out: v.outputTokens, cost: v.costUSD }])) : undefined,
        ...(isRl ? { rateLimited: { reason: short(resStr || 'Limite de cota atingido.', 240) } } : {}),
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
    if (msg.type === 'turn.failed' || msg.type === 'error') {
      const errMsg = String(msg.error?.message || msg.message || line);
      if (/rate[_ ]?limit|usage limit|too many requests|429|quota/i.test(errMsg)) {
        const ra = msg.resetsAt || msg.error?.resetsAt || msg.resets_at;
        report({ rateLimited: { ...(ra ? { resetsAt: Number(ra) || undefined } : {}), reason: short(errMsg, 240) } });
      }
      return writeLog(`aviso: ${short(errMsg, 400)}`);
    }
    if (!/^(thread|turn)\.started$|^item\.updated$/.test(msg.type)) writeLog(short(line, 300));
  };
}

// OpenCode (`opencode run --format json`): eventos step_start, text, reasoning, tool_use (só quando a ferramenta termina),
// step_finish (com part.tokens e part.cost), compaction e error. Todos trazem sessionID.
const OPENCODE_COMPACTION_CONTINUE_RE = /^Continue if you have next steps,\s*or stop and ask for clarification if you are unsure how to proceed\.?$/i;
const OPENCODE_FREE_RE = /(?:^|[-/:])free(?:$|:|#)/i;

function opencodeTokens(t = {}) {
  const num = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; };
  return {
    input: num(t.input ?? t.input_tokens),
    cacheRead: num(t.cache?.read ?? t.cache_read ?? t.cache_read_tokens),
    cacheWrite5m: num(t.cache?.write ?? t.cache_write ?? t.cache_write_tokens),
    output: num(t.output ?? t.output_tokens),
    thinking: num(t.reasoning ?? t.thinking ?? t.reasoning_tokens),
  };
}

function parseOpenCodeExportUsage(raw) {
  let doc = raw;
  if (typeof raw === 'string') {
    const s = raw.trim();
    if (!s) return null;
    try { doc = JSON.parse(s); } catch {
      const start = s.indexOf('{');
      const end = s.lastIndexOf('}');
      if (start < 0 || end <= start) return null;
      try { doc = JSON.parse(s.slice(start, end + 1)); } catch { return null; }
    }
  }
  if (!doc || typeof doc !== 'object') return null;
  const messages = Array.isArray(doc) ? doc : (Array.isArray(doc.messages) ? doc.messages : Array.isArray(doc.data?.messages) ? doc.data.messages : null);
  if (!messages || !messages.length) return null;

  const usage = { input: 0, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0, output: 0, thinking: 0 };
  let calls = 0, cost = 0, anyCost = false, hasTokens = false;

  const addStep = (tokObj, rawCost) => {
    const u = opencodeTokens(tokObj || {});
    const stepTok = u.input + u.cacheRead + u.cacheWrite5m + u.output + u.thinking;
    if (stepTok > 0) {
      usage.input += u.input;
      usage.cacheRead += u.cacheRead;
      usage.cacheWrite5m += u.cacheWrite5m;
      usage.output += u.output;
      usage.thinking += u.thinking;
      hasTokens = true;
    }
    const c = rawCost != null && rawCost !== '' ? Number(rawCost) : NaN;
    if (Number.isFinite(c) && c >= 0) { cost += c; anyCost = true; }
    if (stepTok > 0 || (Number.isFinite(c) && c >= 0)) calls++;
  };

  for (const m of messages) {
    if (!m || typeof m !== 'object') continue;
    const info = (m.info && typeof m.info === 'object') ? m.info : m;
    if (info.role && info.role !== 'assistant') continue;
    const parts = Array.isArray(m.parts) ? m.parts : [];
    const stepParts = parts.filter((p) => p && (p.type === 'step-finish' || p.type === 'step_finish' || p.tokens));
    if (stepParts.length) {
      for (const sp of stepParts) addStep(sp.tokens, sp.cost);
    } else if (info.tokens || info.cost != null) {
      addStep(info.tokens, info.cost);
    }
  }

  if (!hasTokens && !anyCost) return null;
  return { usage, calls, turns: calls, costUsd: anyCost ? cost : null, anyCost };
}

function opencodeJsonParser({ inst, writeLog, tracker, onText, report, setSession, tl }) {
  let stepStarts = 0, steps = 0, cost = 0, anyCost = false;
  const isFreeModel = OPENCODE_FREE_RE.test(String(inst?.model || ''));
  const fn = (line) => {
    let msg; try { msg = JSON.parse(line); } catch { return writeLog(line); }
    if (msg.sessionID) setSession(msg.sessionID);
    const part = msg.part || {};
    if (msg.type === 'step_start' || msg.type === 'step-start' || part.type === 'step-start' || part.type === 'step_start') {
      stepStarts++;
      return;
    }
    if (msg.type === 'compaction' || part.type === 'compaction') {
      writeLog('aviso: compactação de contexto acionada pelo OpenCode');
      return;
    }
    if (msg.type === 'reasoning' || part.type === 'reasoning') {
      const rt = (part.text || msg.text || '').trim();
      if (rt) writeLog(`raciocínio: ${short(rt, 240)}`);
      return;
    }
    if ((msg.type === 'text' || part.type === 'text') && (part.text || msg.text || '').trim()) {
      const t = (part.text || msg.text).trim();
      // OpenCode v1.x vaza o resumo interno de compactação e o prompt sintético de continuação como eventos "text" (#42238).
      if (part.synthetic === true || msg.summary === true || OPENCODE_COMPACTION_CONTINUE_RE.test(t)) {
        writeLog(`aviso: OpenCode acionou compactação de contexto (${short(t, 160)})`);
        return;
      }
      writeLog(`modelo: ${short(t, 300)}`);
      onText(t);
      tl.text(t);
      return;
    }
    if (msg.type === 'tool_use' || part.type === 'tool') {
      const st = part.state || {};
      const inp = st.input || {};
      const detail = st.title || inp.filePath || inp.file_path || inp.command || inp.path || inp.pattern || '';
      writeLog(`ferramenta: ${part.tool || '?'} ${short(detail)}`);
      if (st.status === 'error') {
        const errTxt = st.error || st.output || 'erro ao executar ferramenta';
        writeLog(`aviso: ${part.tool || 'ferramenta'} falhou: ${short(typeof errTxt === 'string' ? errTxt : JSON.stringify(errTxt), 300)}`);
      }
      // tool_use chega só no fim; state.time traz início e fim, então a duração é registrada direto.
      if (st.time?.start && st.time?.end) { tl.start(part.callID, part.tool, detail); tl.end(part.callID, st.status === 'error'); }
      else tl.point(part.tool, detail);
      return;
    }
    if (msg.type === 'step_finish' || msg.type === 'step-finish' || part.type === 'step-finish' || part.type === 'step_finish' || part.tokens || msg.tokens) {
      const t = part.tokens || msg.tokens || {};
      tracker.set(part.id || `step-${steps}`, opencodeTokens(t));
      steps++;
      const rawStepCost = part.cost ?? msg.cost;
      const stepCost = rawStepCost != null && rawStepCost !== '' ? Number(rawStepCost) : NaN;
      if (Number.isFinite(stepCost) && stepCost >= 0) { cost += stepCost; anyCost = true; }
      const reportCost = (anyCost && cost > 0) || isFreeModel;
      report({ turns: steps, ...(reportCost ? { costUsd: cost } : {}) });
      if (part.reason === 'stop') {
        writeLog(`fim: stop · ${steps} passos${reportCost ? ` · $${cost.toFixed(4)}` : ''}`);
      } else if (part.reason && !['tool-calls', 'tool_calls'].includes(part.reason)) {
        writeLog(`aviso: passo ${steps} encerrado com motivo "${part.reason}"`);
      }
      return;
    }
    if (msg.type === 'error') {
      const errMsg = String(msg.error?.data?.message || msg.error?.message || msg.message || msg.error?.name || line);
      if (/rate[_ ]?limit|usage limit|too many requests|429|quota|free.?tier/i.test(errMsg)) {
        report({ rateLimited: { reason: short(errMsg, 240) } });
      }
      return writeLog(`aviso: ${short(errMsg, 400)}`);
    }
    if (msg.type && !/^(step_start|step-start|session)/.test(msg.type)) writeLog(short(line, 300));
  };
  fn.hasMissingStepFinish = () => steps === 0 || stepStarts > steps;
  return fn;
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

module.exports = { PARSERS, parseClaudeRateLimit, claudeUsage, agyUsage, computeClaudeLeaks, parseOpenCodeExportUsage };
