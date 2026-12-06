// Amostras reais da saída dos CLIs (scripts/tests/amostras/<provider>-<versão>.jsonl + .json) e o que o parser extrai delas.
// Usado pelo teste ft16 e pelo _capturar-amostra.js. O .json guarda o "gabarito": o que o parser extraiu quando a amostra foi
// gravada (e conferido com o run.json da execução real). Se uma mudança no parser alterar isso, o ft16 falha.
const fs = require('fs');
const path = require('path');
const REPO = path.resolve(__dirname, '..', '..');
const { PARSERS } = require(path.join(REPO, 'lib', 'parsers.js'));
const DIR = path.join(__dirname, 'amostras');

// Roda as linhas no parser com um contexto que só registra; devolve um resumo comparável.
function summarize(parserName, lines, inst = {}) {
  const parser = PARSERS[parserName];
  if (!parser) throw new Error(`parser desconhecido: ${parserName}`);
  const sets = new Map(); let totals = null; let session = null; const report = {}; let texts = 0; const tools = []; const logs = [];
  const ctx = {
    run: { id: 'amostra' }, inst: { skills: [], mode: 'pure', plugins: [], options: {}, ...inst },
    writeLog: (l) => logs.push(l), onText: () => { texts++; }, markAsked: () => {}, onQuota: () => {},
    tracker: { set: (id, u) => sets.set(id, u), totals: (u) => { totals = u; } },
    report: (p) => Object.assign(report, p), setSession: (id) => { session = String(id); },
    tl: { start: (id, name) => tools.push(name), end: () => true, point: (name) => tools.push(name), text: () => {} },
  };
  const feed = parser(ctx);
  for (const l of lines) feed(l);
  if (feed.end) feed.end();
  const sum = (k) => [...sets.values()].reduce((a, u) => a + (u[k] || 0), 0);
  const usage = totals || (sets.size ? Object.fromEntries(Object.keys([...sets.values()][0]).map((k) => [k, sum(k)])) : null);
  return {
    session, usage, turns: report.turns ?? null, costUsd: report.costUsd ?? null, texts, tools: tools.length,
    warnings: logs.filter((l) => /^aviso:/.test(l)).length,
  };
}

const readLines = (file) => fs.readFileSync(file, 'utf8').split(/\r?\n/).filter((l) => l.trim());

function listSamples() {
  if (!fs.existsSync(DIR)) return [];
  return fs.readdirSync(DIR).filter((f) => f.endsWith('.json')).map((f) => {
    const meta = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'));
    return { ...meta, file: path.join(DIR, f.replace(/\.json$/, '.jsonl')) };
  });
}

module.exports = { summarize, readLines, listSamples, DIR, REPO };
