const fs = require('fs');
const { short } = require('./util');

// Linha do tempo de cada instância (logs/<inst>.timeline.jsonl).
// Eventos por instância em logs/<inst>.timeline.jsonl: início e fim de cada ferramenta, mensagens do modelo e turnos da conversa.
// A categoria sai do nome da ferramenta (cada CLI dá nomes diferentes); a ordem das regras importa (TodoWrite é planejamento, não escrita).
const TOOL_CATS = [
  ['web', /web|fetch|browse|url|http/i],
  ['subagente', /^task$|agent/i],
  ['planejamento', /todo|plan/i],
  ['skill', /skill/i],
  ['escrita', /write|edit|patch|replace|create|apply|file_change|notebook/i],
  ['shell', /bash|shell|command|powershell|exec|terminal|^run/i],
  ['leitura', /read|view|glob|grep|list|^ls$|search|find|open/i],
];
const toolCat = (name) => TOOL_CATS.find(([, re]) => re.test(String(name || '')))?.[0] || 'outras';
function makeTimeline(file) {
  const events = [];
  const open = new Map();
  const push = (e) => { e.t = Date.now(); events.push(e); try { fs.appendFileSync(file, JSON.stringify(e) + '\n'); } catch {} };
  const tl = {
    turn: 0,
    start(id, name, detail) { id = String(id ?? `anon-${events.length}`); if (open.has(id)) return; open.set(id, true); push({ ev: 'start', id, name: String(name || ''), cat: toolCat(name), detail: short(detail, 200), turn: tl.turn }); },
    end(id, error) { id = String(id); if (!open.has(id)) return false; open.delete(id); push({ ev: 'end', id, error: !!error, turn: tl.turn }); return true; },
    // Ferramenta da qual só sabemos que terminou (sem evento de início): conta, mas sem duração.
    point(name, detail) { push({ ev: 'tool', name: String(name || ''), cat: toolCat(name), detail: short(detail, 200), turn: tl.turn }); },
    text(detail) { push({ ev: 'text', detail: short(detail, 200), turn: tl.turn }); },
    mark(ev, extra = {}) { push({ ev, ...extra, turn: tl.turn }); },
    closeAll() { for (const id of open.keys()) push({ ev: 'end', id, unfinished: true, turn: tl.turn }); open.clear(); },
    summary: () => summarizeTimeline(events),
  };
  return tl;
}
function readTimeline(file) {
  try { return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return null; }
}
function summarizeTimeline(events) {
  if (!events?.length) return null;
  const t0 = events[0].t;
  const starts = new Map(), spans = [], byCat = {};
  let calls = 0, errors = 0, firstWriteMs = null;
  const count = (e) => { calls++; (byCat[e.cat] ||= { n: 0, ms: 0 }).n++; if (e.cat === 'escrita' && firstWriteMs == null) firstWriteMs = e.t - t0; };
  for (const e of events) {
    if (e.ev === 'start') { starts.set(e.id, e); count(e); }
    else if (e.ev === 'tool') count(e);
    else if (e.ev === 'end') { const s = starts.get(e.id); if (!s) continue; spans.push([s.t, e.t]); byCat[s.cat].ms += e.t - s.t; if (e.error) errors++; }
  }
  // Tempo em ferramentas = união dos intervalos: chamadas em paralelo não contam em dobro.
  spans.sort((a, b) => a[0] - b[0]);
  let toolMs = 0, cur = null;
  for (const [a, b] of spans) { if (!cur || a > cur[1]) { if (cur) toolMs += cur[1] - cur[0]; cur = [a, b]; } else cur[1] = Math.max(cur[1], b); }
  if (cur) toolMs += cur[1] - cur[0];
  return { calls, errors, byCat, toolMs, firstWriteMs, totalMs: events[events.length - 1].t - t0 };
}

module.exports = { makeTimeline, readTimeline, summarizeTimeline, toolCat };
