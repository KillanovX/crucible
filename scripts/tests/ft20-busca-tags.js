// FT-20: busca global, metadados de filtro (tag, status, winner, onlyErrors) e cascata ao excluir.
const { addFakeProvider, api, checker, cleanup, makeCopy, origin, path, startServer, stopServer, waitFor, fs } = require('./_helper');

const t = checker('FT-20: busca global, tags, vencedor e filtro de erros');

(async () => {
  const app = makeCopy();
  addFakeProvider(app);
  const srv = await startServer(app);
  try {
    // 1. CRUD de tags, deduplicação case-insensitive e validação
    const t1 = await api('POST', '/api/tags', { name: 'Release V5' });
    t.ok('POST /api/tags cria tag e retorna 201', t1.status === 201 && t1.data?.name === 'Release V5', JSON.stringify(t1));
    const tDup = await api('POST', '/api/tags', { name: 'release   v5' });
    t.ok('POST /api/tags deduplica case-insensitive retornando existente', tDup.status === 200 && tDup.data?.id === t1.data?.id && tDup.data?.existing === true);
    const tBad = await api('POST', '/api/tags', { name: '   ' });
    t.ok('POST /api/tags vazio retorna 400', tBad.status === 400);

    // 2. Criar benchmark com 2 instâncias (uma com sucesso) e tag inicial
    const rOk = await api('POST', '/api/runs', {
      prompt: 'Landing page cafeteria premium',
      tags: ['ui', 'release v5'],
      instances: [
        { provider: 'fake', model: 'fake-1', effort: '', mode: 'pure' },
        { provider: 'fake', model: 'fake-2', effort: '', mode: 'pure' },
      ],
      settings: { permissions: 'edits', timeoutMin: 1, repeats: 1, schedule: 'parallel', measureQuota: false },
    });
    t.ok('POST /api/runs aceita tags na criação', rOk.status === 200 && Array.isArray(rOk.data?.tags) && rOk.data.tags.includes('ui'));

    const doneOk = await waitFor(async () => {
      const g = await api('GET', `/api/runs/${rOk.data.id}`);
      return g.data?.instances?.every((i) => i.status === 'done') ? g.data : null;
    }, 15000);
    t.ok('benchmark rOk conclui todas as instâncias', !!doneOk);

    // Avaliar instância fake-2 com nota maior para gerar winner determinístico
    const inst2 = doneOk.instances.find((i) => i.model === 'fake-2');
    await api('POST', `/api/runs/${rOk.data.id}/${inst2.id}/rate`, { score: 9 });
    const inst1 = doneOk.instances.find((i) => i.model === 'fake-1');
    await api('POST', `/api/runs/${rOk.data.id}/${inst1.id}/rate`, { score: 6 });

    const gOkAfterRate = await api('GET', `/api/runs/${rOk.data.id}`);
    t.ok(
      'GET /api/runs/:id calcula winner determinístico e hasErrors=false',
      gOkAfterRate.data?.winner?.model === 'fake-2' && gOkAfterRate.data?.hasErrors === false && gOkAfterRate.data?.statusSummary === 'done',
      JSON.stringify(gOkAfterRate.data?.winner)
    );

    // Limite de 10 tags por benchmark
    const manyTags = Array.from({ length: 12 }, (_, idx) => `tag-${idx}`);
    const rLimit = await api('POST', `/api/runs/${rOk.data.id}/tags`, { tags: manyTags });
    t.ok('POST /api/runs/:id/tags trunca ou rejeita limite máximo de 10 tags', rLimit.status === 400 || (rLimit.status === 200 && rLimit.data.tags.length <= 10));
    await api('POST', `/api/runs/${rOk.data.id}/tags`, { tags: ['ui', 'release v5'] });

    // 3. Criar benchmark com falha (FALHAR no prompt)
    const rErr = await api('POST', '/api/runs', {
      prompt: 'Tarefa critica FALHAR',
      tags: ['regressao'],
      instances: [{ provider: 'fake', model: 'fake-1', effort: '', mode: 'pure' }],
      settings: { permissions: 'edits', timeoutMin: 1, repeats: 1, schedule: 'parallel', measureQuota: false },
    });
    const doneErr = await waitFor(async () => {
      const g = await api('GET', `/api/runs/${rErr.data.id}`);
      return g.data?.instances?.every((i) => i.status !== 'queued' && i.status !== 'running') ? g.data : null;
    }, 15000);
    t.ok('benchmark rErr marca erro após conclusão com exitCode=1', !!doneErr && doneErr.hasErrors === true && doneErr.statusSummary === 'error');

    // 4. Busca global combinada GET /api/search
    const sAll = await api('GET', '/api/search');
    t.ok('GET /api/search retorna todos os runs sem filtro', sAll.status === 200 && sAll.data.runs.length === 2);

    const sTagWinner = await api('GET', '/api/search?tag=ui&winner=fake-2');
    t.ok('GET /api/search combina tag=ui + winner=fake-2', sTagWinner.status === 200 && sTagWinner.data.runs.length === 1 && sTagWinner.data.runs[0].id === rOk.data.id);

    const sOnlyErr = await api('GET', '/api/search?onlyErrors=1');
    t.ok('GET /api/search?onlyErrors=1 filtra apenas runs com erro', sOnlyErr.status === 200 && sOnlyErr.data.runs.length === 1 && sOnlyErr.data.runs[0].id === rErr.data.id);

    const sQ = await api('GET', '/api/search?q=cafeteria');
    t.ok('GET /api/search?q=cafeteria encontra pelo texto do prompt', sQ.status === 200 && sQ.data.runs.length === 1 && sQ.data.runs[0].id === rOk.data.id);

    // 5. Pasta + filtro folderId
    const fold = await api('POST', '/api/folders', { name: 'Pasta UI' });
    await api('POST', '/api/folders/move', { type: 'run', id: rOk.data.id, folderId: fold.data.id });
    const sFold = await api('GET', `/api/search?folderId=${encodeURIComponent(fold.data.id)}`);
    t.ok('GET /api/search?folderId filtra pela pasta correta', sFold.status === 200 && sFold.data.runs.length === 1 && sFold.data.runs[0].id === rOk.data.id);

    // 6. Cascata ao excluir benchmark remove associação em item_tags
    await api('DELETE', `/api/runs/${rOk.data.id}`);
    const tagsAfter = await api('GET', '/api/tags');
    const uiTag = tagsAfter.data?.tags?.find((x) => x.name === 'ui');
    t.ok('DELETE /api/runs/:id zera contagem da tag ui', !uiTag || uiTag.count === 0, JSON.stringify(uiTag));
  } finally {
    await stopServer(srv);
    await cleanup(app);
    t.end();
  }
})();
