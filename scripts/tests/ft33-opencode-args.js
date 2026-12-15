// FT-33: OpenCode CLI (`opencode run`) recebe o prompt via stdin (evitando `-f prompt.md` fora do workspace e
// problemas de citação de argumentos posicionais), normaliza nomes e variantes (`#variant` / `--verbose`),
// trata v1 (`--pure`) e v2 (sem `--pure`), limpa variáveis `OPENCODE_SERVER_*` do ambiente e interpreta eventos
// de compactação/erros/modelos gratuitos no parser JSON.
const { api, waitFor, cleanup, makeCopy, startServer, stopServer, checker, fs, path } = require('./_helper');
const {
  formatOpenCodeModelLabel,
  parseOpenCodeModelsOutput,
  normalizeOpenCodeModels,
  normalizeModelEffort,
  resolveModelForCli,
  resolveModelLabel,
} = require('../../lib/models');
const { PARSERS } = require('../../lib/parsers');

(async () => {
  const t = checker('FT-33: OpenCode (stdin, normalização de modelos/variantes, env e parser)');

  // 1. Testes unitários de formatação, parsing `--verbose` e agrupamento de modelos do OpenCode.
  t.ok('formata opencode/deepseek-v4.1-flash-free -> DeepSeek V4.1 Flash Free',
    formatOpenCodeModelLabel('opencode/deepseek-v4.1-flash-free') === 'DeepSeek V4.1 Flash Free',
    formatOpenCodeModelLabel('opencode/deepseek-v4.1-flash-free'));
  t.ok('formata anthropic/claude-opus-5-5 -> Claude Opus 5.5',
    formatOpenCodeModelLabel('anthropic/claude-opus-5-5') === 'Claude Opus 5.5',
    formatOpenCodeModelLabel('anthropic/claude-opus-5-5'));
  t.ok('formata openai/gpt-6-luna -> GPT-6 Luna',
    formatOpenCodeModelLabel('openai/gpt-6-luna') === 'GPT-6 Luna',
    formatOpenCodeModelLabel('openai/gpt-6-luna'));
  t.ok('formata openrouter/deepseek/deepseek-v4.1-flash:free -> DeepSeek V4.1 Flash Free',
    formatOpenCodeModelLabel('openrouter/deepseek/deepseek-v4.1-flash:free') === 'DeepSeek V4.1 Flash Free',
    formatOpenCodeModelLabel('openrouter/deepseek/deepseek-v4.1-flash:free'));

  const verboseSample = [
    'opencode/deepseek-v4.1-flash-free',
    JSON.stringify({ id: 'deepseek-v4.1-flash-free', name: 'DeepSeek V4.1 Flash Free', variants: { low: {}, high: {} } }, null, 2),
    'openai/gpt-5.2',
    JSON.stringify({ id: 'gpt-5.2', name: 'GPT-5.2', variants: { medium: {}, high: {}, xhigh: {} } }, null, 2),
    'opencode/gpt-5.2',
    JSON.stringify({ id: 'gpt-5.2', name: 'GPT-5.2' }, null, 2),
    'alibaba/qwen3-max',
    JSON.stringify({ id: 'qwen3-max', name: 'Qwen 3 Max' }, null, 2),
    'google/gemini-3.1-pro#low',
    'google/gemini-3.1-pro#high',
  ].join('\n');

  const parsedVerbose = parseOpenCodeModelsOutput(verboseSample);
  t.ok('parseOpenCodeModelsOutput lê blocos --verbose com variants + linhas simples #variant',
    parsedVerbose.length === 6
    && parsedVerbose[0].id === 'opencode/deepseek-v4.1-flash-free'
    && JSON.stringify(parsedVerbose[0].efforts) === JSON.stringify(['low', 'high']),
    JSON.stringify(parsedVerbose));

  const normalized = normalizeOpenCodeModels(parsedVerbose);
  const ds = normalized.models.find((m) => m.id === 'opencode/deepseek-v4.1-flash-free');
  t.ok('normalizeOpenCodeModels preserva nome limpo e esforços de --variant',
    ds?.label === 'DeepSeek V4.1 Flash Free'
    && JSON.stringify(ds?.efforts) === JSON.stringify(['low', 'high'])
    && !ds?.effortInModel,
    JSON.stringify(ds));

  const gptOpenAi = normalized.models.find((m) => m.id === 'openai/gpt-5.2');
  const gptOpenCode = normalized.models.find((m) => m.id === 'opencode/gpt-5.2');
  t.ok('colisão de mesmo rótulo entre provedores recebe sufixo (OpenAI) / (OpenCode)',
    gptOpenAi?.label === 'GPT-5.2 (OpenAI)' && gptOpenCode?.label === 'GPT-5.2 (OpenCode)',
    JSON.stringify([gptOpenAi?.label, gptOpenCode?.label]));

  const qwenMax = normalized.models.find((m) => m.id === 'alibaba/qwen3-max');
  t.ok('modelo isolado terminado em -max (qwen3-max) não tem sufixo arrancado',
    qwenMax?.id === 'alibaba/qwen3-max' && qwenMax?.label === 'Qwen 3 Max',
    JSON.stringify(qwenMax));

  const gem = normalized.models.find((m) => m.id === 'google/gemini-3.1-pro');
  t.ok('variantes #low / #high agrupadas em um único modelo base com esforços',
    gem?.label === 'Gemini 3.1 Pro' && JSON.stringify(gem?.efforts) === JSON.stringify(['low', 'high']) && !gem?.effortInModel,
    JSON.stringify(gem));

  const ocProvider = { parser: 'opencode-json', effortArgs: ['--variant', '{effort}'], models: normalized.models };
  const normVar = normalizeModelEffort(ocProvider, 'google/gemini-3.1-pro#high', '');
  t.ok('normalizeModelEffort separa #variant em modelo base + effort',
    normVar.model === 'google/gemini-3.1-pro' && normVar.effort === 'high',
    JSON.stringify(normVar));
  t.ok('resolveModelForCli retorna modelo base sem #variant para passar via --variant',
    resolveModelForCli(ocProvider, 'google/gemini-3.1-pro#high', '') === 'google/gemini-3.1-pro');
  t.ok('resolveModelLabel formata id do OpenCode mesmo fora do catálogo',
    resolveModelLabel({ parser: 'opencode-json', models: [] }, 'opencode', 'deepseek/deepseek-r1') === 'DeepSeek R1');

  // 2. Testes unitários do parser JSON do OpenCode (compactação, erro de ferramenta, length, modelo free $0).
  const logs = [];
  const texts = [];
  const reports = [];
  const tlEvents = [];
  const ocParser = PARSERS['opencode-json']({
    inst: { model: 'opencode/deepseek-v4.1-flash-free' },
    writeLog: (l) => logs.push(l),
    tracker: { set: () => {}, totals: () => {} },
    onText: (txt) => texts.push(txt),
    markAsked: () => {},
    report: (patch) => reports.push(patch),
    setSession: () => {},
    tl: {
      start: (id, name) => tlEvents.push(['start', id, name]),
      end: (id, err) => tlEvents.push(['end', id, err]),
      point: (name) => tlEvents.push(['point', name]),
      text: (txt) => tlEvents.push(['text', txt]),
    },
  });
  ocParser(JSON.stringify({ type: 'compaction', sessionID: 'ses_p1' }));
  ocParser(JSON.stringify({ type: 'text', sessionID: 'ses_p1', part: { text: 'Continue if you have next steps, or stop and ask for clarification if you are unsure how to proceed.' } }));
  ocParser(JSON.stringify({ type: 'text', sessionID: 'ses_p1', part: { text: 'Resumo interno', synthetic: true } }));
  ocParser(JSON.stringify({ type: 'text', sessionID: 'ses_p1', part: { text: 'Arquivo criado com sucesso.' } }));
  ocParser(JSON.stringify({
    type: 'tool_use',
    sessionID: 'ses_p1',
    part: {
      callID: 'c1',
      tool: 'write',
      state: { status: 'error', error: 'permission denied', input: { filePath: 'index.html' }, time: { start: 1, end: 2 } },
    },
  }));
  ocParser(JSON.stringify({
    type: 'step_finish',
    sessionID: 'ses_p1',
    part: { reason: 'length', cost: 0, tokens: { input: 1000, output: 500, reasoning: 200, cache: { read: 0, write: 0 } } },
  }));
  t.ok('parser registra compactação e continuação sintética como aviso sem poluir onText',
    texts.length === 1 && texts[0] === 'Arquivo criado com sucesso.'
    && logs.some((l) => l.includes('compactação de contexto')),
    JSON.stringify({ texts, logs }));
  t.ok('parser expõe erro de ferramenta no log e na timeline',
    logs.some((l) => l.includes('write falhou: permission denied'))
    && tlEvents.some((e) => e[0] === 'end' && e[1] === 'c1' && e[2] === true),
    JSON.stringify({ logs, tlEvents }));
  t.ok('parser expõe motivo length e relata costUsd: 0 para modelo -free',
    logs.some((l) => l.includes('motivo "length"'))
    && reports.some((r) => r.costUsd === 0),
    JSON.stringify({ logs, reports }));

  // 3. Teste ponta a ponta (v1.18.17 com --pure e v2.0.1 sem --pure) via POST /api/runs.
  const app = makeCopy();
  let s;
  const prevPass = process.env.OPENCODE_SERVER_PASSWORD;
  const prevUser = process.env.OPENCODE_SERVER_USERNAME;
  process.env.OPENCODE_SERVER_PASSWORD = 'segredo-desktop-app';
  process.env.OPENCODE_SERVER_USERNAME = 'usuario-desktop';
  try {
    const argvLog = path.join(app, 'opencode-argv.jsonl');
    const verFile = path.join(app, 'fake-opencode-version.txt');
    fs.writeFileSync(verFile, '1.18.17');

    const fakeOpencode = path.join(app, 'fake-opencode.js');
    fs.writeFileSync(fakeOpencode, `
const fs = require('fs');
const args = process.argv.slice(2);
const ver = fs.readFileSync(${JSON.stringify(verFile)}, 'utf8').trim();
if (args.includes('--version')) { console.log(ver); process.exit(0); }
if (args[0] === 'stats') { process.exit(0); }
if (args[0] === 'models') {
  console.log('opencode/deepseek-v4.1-flash-free');
  console.log(JSON.stringify({ id: 'deepseek-v4.1-flash-free', name: 'DeepSeek V4.1 Flash Free', variants: { low: {}, high: {} } }, null, 2));
  process.exit(0);
}
const stdinText = fs.readFileSync(0, 'utf8');
fs.appendFileSync(${JSON.stringify(argvLog)}, JSON.stringify({
  ver,
  args,
  stdin: stdinText,
  hasServerPass: 'OPENCODE_SERVER_PASSWORD' in process.env,
  hasServerUser: 'OPENCODE_SERVER_USERNAME' in process.env,
}) + '\\n');

if (args[0] !== 'run' || args.includes('--archived') || args.includes('-f') || args.includes('--file')) {
  console.error('Flags inválidas: ' + JSON.stringify(args));
  process.exit(1);
}
if (!stdinText.trim()) {
  console.error('Prompt vazio no stdin');
  process.exit(1);
}
const turnIdx = args.includes('--session') ? 2 : 1;
console.log(JSON.stringify({ type: 'step_start', sessionID: 'ses_oc_1' }));
console.log(JSON.stringify({ type: 'text', sessionID: 'ses_oc_1', part: { text: 'ok turno ' + turnIdx } }));
console.log(JSON.stringify({ type: 'step_finish', sessionID: 'ses_oc_1', part: { reason: 'stop', cost: 0, tokens: { input: 50, output: 10, cache: { read: 0, write: 0 } } } }));
process.exit(0);
`);

    const isWin = process.platform === 'win32';
    const fakeBin = path.join(app, isWin ? 'fake-opencode.cmd' : 'fake-opencode.sh');
    if (isWin) {
      fs.writeFileSync(fakeBin, `@echo off\r\n"${process.execPath}" "${fakeOpencode}" %*\r\n`);
    } else {
      fs.writeFileSync(fakeBin, `#!/bin/sh\nexec "${process.execPath}" "${fakeOpencode}" "$@"\n`);
      fs.chmodSync(fakeBin, 0o755);
    }

    const pf = path.join(app, 'providers.json');
    const provs = JSON.parse(fs.readFileSync(pf, 'utf8'));
    provs.opencode.command = fakeBin;
    provs.opencode.shell = isWin;
    fs.writeFileSync(pf, JSON.stringify(provs, null, 2));

    s = await startServer(app);
    const cr = await api('POST', '/api/runs', {
      prompt: 'Crie um jogo Block Breakers em HTML',
      followUps: ['Adicione placar de recorde'],
      instances: [
        { provider: 'opencode', model: 'opencode/deepseek-v4.1-flash-free#high', effort: '', mode: 'pure', skills: [], options: { thinking: true } },
      ],
      settings: { permissions: 'full', timeoutMin: 2, schedule: 'parallel', maxParallel: 2, repeats: 1, measureQuota: false },
    });
    t.ok('POST /api/runs cria benchmark no OpenCode com 2 turnos', cr.status === 200, JSON.stringify(cr.data).slice(0, 200));

    const run = await waitFor(async () => {
      const r = (await api('GET', `/api/runs/${cr.data.id}`)).data;
      return r?.finishedAt && r;
    }, 20000);
    const inst = run?.instances?.[0];
    const logTxt = (await api('GET', `/api/runs/${cr.data.id}/${inst?.id}/log`)).data || '';
    t.ok('instância OpenCode concluiu os 2 turnos com modelLabel normalizado e custo $0',
      inst?.status === 'done'
      && inst?.sessionId === 'ses_oc_1'
      && inst?.model === 'opencode/deepseek-v4.1-flash-free'
      && inst?.modelLabel === 'DeepSeek V4.1 Flash Free'
      && inst?.effort === 'high'
      && inst?.costUsd === 0,
      `${JSON.stringify({ status: inst?.status, model: inst?.model, modelLabel: inst?.modelLabel, effort: inst?.effort, costUsd: inst?.costUsd })} | ${String(logTxt).slice(0, 300)}`);

    const calls = fs.readFileSync(argvLog, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    t.ok('OpenCode foi chamado 2 vezes (turno 1 e turno 2)', calls.length === 2, String(calls.length));
    const [t1, t2] = calls;
    t.ok('turno 1 não passa --archived nem -f e envia o prompt completo via stdin',
      !t1.args.includes('--archived') && !t1.args.includes('-f')
      && t1.stdin.includes('Crie um jogo Block Breakers em HTML'),
      JSON.stringify(t1));
    t.ok('turno 1 passa --model base, --variant high, --pure (v1), --auto e --thinking',
      t1.args[t1.args.indexOf('--model') + 1] === 'opencode/deepseek-v4.1-flash-free'
      && t1.args[t1.args.indexOf('--variant') + 1] === 'high'
      && t1.args.includes('--pure') && t1.args.includes('--auto') && t1.args.includes('--thinking'),
      JSON.stringify(t1.args));
    t.ok('ambiente filho do OpenCode não herda OPENCODE_SERVER_PASSWORD/USERNAME',
      !t1.hasServerPass && !t1.hasServerUser,
      JSON.stringify({ hasServerPass: t1.hasServerPass, hasServerUser: t1.hasServerUser }));
    t.ok('turno 2 retoma com --session ses_oc_1 e envia o follow-up via stdin',
      t2.args.includes('--session') && t2.args[t2.args.indexOf('--session') + 1] === 'ses_oc_1'
      && !t2.args.includes('-f') && t2.stdin.includes('Adicione placar de recorde'),
      JSON.stringify(t2));

    // Testa compatibilidade com OpenCode v2.x (sem flag --pure)
    fs.writeFileSync(verFile, '2.0.1');
    const cr2 = await api('POST', '/api/runs', {
      prompt: 'Teste OpenCode v2',
      instances: [
        { provider: 'opencode', model: 'opencode/deepseek-v4.1-flash-free', effort: '', mode: 'pure', skills: [] },
      ],
      settings: { permissions: 'full', timeoutMin: 2, schedule: 'parallel', maxParallel: 2, repeats: 1, measureQuota: false },
    });
    const run2 = await waitFor(async () => {
      const r = (await api('GET', `/api/runs/${cr2.data.id}`)).data;
      return r?.finishedAt && r;
    }, 20000);
    const allCalls = fs.readFileSync(argvLog, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    const v2Call = allCalls[allCalls.length - 1];
    t.ok('OpenCode v2.x omite --pure mantendo execução bem-sucedida',
      run2?.instances?.[0]?.status === 'done' && v2Call?.ver === '2.0.1' && !v2Call.args.includes('--pure'),
      JSON.stringify(v2Call));
  } finally {
    if (prevPass === undefined) delete process.env.OPENCODE_SERVER_PASSWORD; else process.env.OPENCODE_SERVER_PASSWORD = prevPass;
    if (prevUser === undefined) delete process.env.OPENCODE_SERVER_USERNAME; else process.env.OPENCODE_SERVER_USERNAME = prevUser;
    if (s) await stopServer(s);
    await cleanup(app);
  }
  t.end();
})();
