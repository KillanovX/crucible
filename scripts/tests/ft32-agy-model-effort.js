// FT-32: Antigravity (agy) exibe apenas o nome base do modelo (ex.: Gemini 4 Neon) e ao escolher o esforço ao lado,
// passa --model <modelo>-<effort> sem --effort, preservando presets sem esforço (Orchestrator) e compatibilidade com ids legados.
const { api, waitFor, cleanup, makeCopy, startServer, stopServer, checker, fs, path } = require('./_helper');
const { collapseSuffixedModels, normalizeModelEffort, resolveModelForCli } = require('../../lib/models');

(async () => {
  const t = checker('FT-32: modelos do agy agrupados com esforço no sufixo');

  // 1. Testes unitários de agrupamento, normalização e resolução de argumentos.
  const rawAgy = [
    { id: 'gemini-4-neon-xhigh', label: 'Gemini 4 Neon (XHigh)' },
    { id: 'gemini-4-neon-high', label: 'Gemini 4 Neon (High)' },
    { id: 'gemini-4-neon-medium', label: 'Gemini 4 Neon (Medium)' },
    { id: 'gemini-4-neon-low', label: 'Gemini 4 Neon (Low)' },
    { id: 'gemini-4-carbon-high', label: 'Gemini 4 Carbon (High)' },
    { id: 'gemini-4-carbon-low', label: 'Gemini 4 Carbon (Low)' },
    { id: 'gemini-pro-orchestrator-neon', label: 'Orchestrator (Neon)' },
    { id: 'gemini-pro-orchestrator', label: 'Orchestrator (Carbon)' },
    { id: 'gpt-oss-120b-medium', label: 'GPT-OSS 120B (Medium)' },
  ];
  const collapsed = collapseSuffixedModels(rawAgy);
  t.ok('agrupa variantes em nomes base preservando a ordem',
    collapsed.models.map((m) => m.id).join(',') === 'gemini-4-neon,gemini-4-carbon,gemini-pro-orchestrator-neon,gemini-pro-orchestrator,gpt-oss-120b',
    JSON.stringify(collapsed.models));

  const neon = collapsed.models.find((m) => m.id === 'gemini-4-neon');
  t.ok('Gemini 4 Neon sem sufixo no rótulo e com esforços ordenados',
    neon?.label === 'Gemini 4 Neon'
    && JSON.stringify(neon?.efforts) === JSON.stringify(['low', 'medium', 'high', 'xhigh'])
    && neon?.effortInModel === true,
    JSON.stringify(neon));

  const carbon = collapsed.models.find((m) => m.id === 'gemini-4-carbon');
  t.ok('Gemini 4 Carbon lista apenas os esforços suportados',
    carbon?.label === 'Gemini 4 Carbon' && JSON.stringify(carbon?.efforts) === JSON.stringify(['low', 'high']),
    JSON.stringify(carbon));

  const orq = collapsed.models.find((m) => m.id === 'gemini-pro-orchestrator-neon');
  t.ok('Orchestrator não ganha sufixo nem esforços',
    orq?.label === 'Orchestrator (Neon)' && orq?.effortInModel === false && Array.isArray(orq?.efforts) && orq.efforts.length === 0,
    JSON.stringify(orq));

  const idempotent = collapseSuffixedModels(collapsed.models);
  t.ok('collapseSuffixedModels é idempotente',
    JSON.stringify(idempotent.models) === JSON.stringify(collapsed.models)
    && JSON.stringify(idempotent.efforts) === JSON.stringify(collapsed.efforts));

  const provider = { effortInModel: true, models: collapsed.models, efforts: collapsed.efforts };
  t.ok('resolveModelForCli: gemini-4-neon + high -> gemini-4-neon-high',
    resolveModelForCli(provider, 'gemini-4-neon', 'high') === 'gemini-4-neon-high');
  t.ok('resolveModelForCli: gemini-4-neon + xhigh -> gemini-4-neon-xhigh',
    resolveModelForCli(provider, 'gemini-4-neon', 'xhigh') === 'gemini-4-neon-xhigh');
  t.ok('resolveModelForCli: gemini-4-neon + Padrão ("") -> gemini-4-neon-medium',
    resolveModelForCli(provider, 'gemini-4-neon', '') === 'gemini-4-neon-medium');
  t.ok('resolveModelForCli: gpt-oss-120b + Padrão ("") -> gpt-oss-120b-medium',
    resolveModelForCli(provider, 'gpt-oss-120b', '') === 'gpt-oss-120b-medium');
  t.ok('resolveModelForCli: Orchestrator ignora esforço',
    resolveModelForCli(provider, 'gemini-pro-orchestrator-neon', 'high') === 'gemini-pro-orchestrator-neon');
  t.ok('resolveModelForCli: modelo legado gemini-4-neon-low sem esforço preserva sufixo',
    resolveModelForCli(provider, 'gemini-4-neon-low', '') === 'gemini-4-neon-low');
  t.ok('resolveModelForCli: modelo legado gemini-4-neon-low + esforço high não duplica sufixo',
    resolveModelForCli(provider, 'gemini-4-neon-low', 'high') === 'gemini-4-neon-high');
  t.ok('resolveModelForCli: modelo customizado + esforço high anexa sufixo',
    resolveModelForCli(provider, 'gemini-5-custom', 'high') === 'gemini-5-custom-high');

  const normLegacy = normalizeModelEffort(provider, 'gemini-4-neon-xhigh', '');
  t.ok('normalizeModelEffort migra id legado para modelo base + esforço',
    normLegacy.model === 'gemini-4-neon' && normLegacy.effort === 'xhigh', JSON.stringify(normLegacy));
  const normOrq = normalizeModelEffort(provider, 'gemini-pro-orchestrator-neon', 'high');
  t.ok('normalizeModelEffort limpa esforço indevido em Orchestrator',
    normOrq.model === 'gemini-pro-orchestrator-neon' && normOrq.effort === '', JSON.stringify(normOrq));

  // 2. Teste ponta a ponta via POST /api/runs com um agy falso que grava exatamente os argumentos recebidos.
  const app = makeCopy();
  let s;
  try {
    const argvLog = path.join(app, 'agy-argv.jsonl');
    const fakeAgyScript = path.join(app, 'fake-agy.js');
    fs.writeFileSync(fakeAgyScript, `
const fs = require('fs');
const args = process.argv.slice(2);
if (args.includes('--version')) { console.log('1.5.19'); process.exit(0); }
fs.appendFileSync(${JSON.stringify(argvLog)}, JSON.stringify(args) + '\\n');
const mIdx = args.indexOf('--model');
const model = mIdx >= 0 ? args[mIdx + 1] : '';
console.log(JSON.stringify({ event: 'init', conversation_id: 'conv-test', init: { model } }));
console.log(JSON.stringify({ event: 'result', result: { conversation_id: 'conv-test', status: 'SUCCESS', response: 'ok ' + model, duration_seconds: 0.1, num_turns: 1, usage: { input_tokens: 100, output_tokens: 20, total_tokens: 120 } } }));
process.exit(0);
`);

    const pf = path.join(app, 'providers.json');
    const provs = JSON.parse(fs.readFileSync(pf, 'utf8'));
    provs.antigravity.command = process.execPath;
    provs.antigravity.shell = false;
    provs.antigravity.args = [fakeAgyScript, ...provs.antigravity.args];
    fs.writeFileSync(pf, JSON.stringify(provs, null, 2));

    s = await startServer(app);
    const cfg = (await api('GET', '/api/config')).data;
    const agyModels = cfg?.providers?.antigravity?.models || [];
    t.ok('GET /api/config expõe Gemini 4 Neon sem sufixo no nome',
      agyModels.some((m) => m.id === 'gemini-4-neon' && m.label === 'Gemini 4 Neon' && !m.label.includes('(High)'))
      && !agyModels.some((m) => m.id === 'gemini-4-neon-high'),
      JSON.stringify(agyModels.slice(0, 4)));

    const cr = await api('POST', '/api/runs', {
      prompt: 'Teste argumentos agy',
      instances: [
        { provider: 'antigravity', model: 'gemini-4-neon', effort: 'high', mode: 'pure', skills: [] },
        { provider: 'antigravity', model: 'gemini-4-neon', effort: 'xhigh', mode: 'pure', skills: [] },
        { provider: 'antigravity', model: 'gemini-4-neon', effort: '', mode: 'pure', skills: [] },
        { provider: 'antigravity', model: 'gemini-pro-orchestrator-neon', effort: 'high', mode: 'pure', skills: [] },
        { provider: 'antigravity', model: 'gemini-4-neon-low', effort: '', mode: 'pure', skills: [] },
        { provider: 'antigravity', model: 'gpt-oss-120b', effort: '', mode: 'pure', skills: [] },
      ],
      settings: { permissions: 'full', timeoutMin: 2, schedule: 'parallel', maxParallel: 6, repeats: 1, measureQuota: false },
    });
    t.ok('POST /api/runs cria benchmark com instâncias do agy', cr.status === 200, JSON.stringify(cr.data).slice(0, 200));

    const run = await waitFor(async () => {
      const r = (await api('GET', `/api/runs/${cr.data.id}`)).data;
      return r?.finishedAt && r;
    }, 20000);
    t.ok('todas as 6 instâncias concluíram', run?.instances?.every((i) => i.status === 'done'), JSON.stringify(run?.instances?.map((i) => [i.model, i.effort, i.status])));

    const bySlot = (slot) => run.instances.find((i) => i.slot === slot);
    t.ok('instância salva modelo base "Gemini 4 Neon" + effort "high"',
      bySlot(0)?.model === 'gemini-4-neon' && bySlot(0)?.modelLabel === 'Gemini 4 Neon' && bySlot(0)?.effort === 'high');
    t.ok('instância legada gemini-4-neon-low normalizada para base + effort "low"',
      bySlot(4)?.model === 'gemini-4-neon' && bySlot(4)?.modelLabel === 'Gemini 4 Neon' && bySlot(4)?.effort === 'low');
    t.ok('Orchestrator salvo sem esforço',
      bySlot(3)?.model === 'gemini-pro-orchestrator-neon' && bySlot(3)?.effort === '');

    const invocations = fs.readFileSync(argvLog, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    const passedModels = invocations.map((argv) => argv[argv.indexOf('--model') + 1]).sort();
    const expectedModels = [
      'gemini-4-neon-high',
      'gemini-4-neon-low',
      'gemini-4-neon-medium',
      'gemini-4-neon-xhigh',
      'gemini-pro-orchestrator-neon',
      'gpt-oss-120b-medium',
    ].sort();
    t.ok('agy recebeu exatamente os ids combinados <modelo>-<effort> esperados',
      JSON.stringify(passedModels) === JSON.stringify(expectedModels),
      `recebido: ${JSON.stringify(passedModels)}`);
    t.ok('nenhuma chamada ao agy recebeu a flag separada --effort',
      invocations.every((argv) => !argv.includes('--effort')),
      JSON.stringify(invocations));
  } finally {
    if (s) await stopServer(s);
    await cleanup(app);
  }
  t.end();
})();
