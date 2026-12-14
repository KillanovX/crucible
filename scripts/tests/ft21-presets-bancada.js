// FT-21: templates/presets de Bancada de Modelos (CRUD, conflito 409, padrão exclusivo, reorder, quick-run run e suíte).
const { addFakeProvider, api, checker, cleanup, makeCopy, startServer, stopServer, waitFor } = require('./_helper');

const t = checker('FT-21: presets de bancada e disparo rápido (quick-run)');

(async () => {
  const app = makeCopy();
  addFakeProvider(app);
  const srv = await startServer(app);
  try {
    // 1. Listar presets vazio + sugestões dinâmicas
    const l0 = await api('GET', '/api/presets');
    t.ok('GET /api/presets inicial retorna lista e suggestions', l0.status === 200 && Array.isArray(l0.data.presets) && Array.isArray(l0.data.suggestions));

    // 2. Criar preset A (padrão) e validar 409 em nome duplicado
    const p1 = await api('POST', '/api/presets', {
      name: 'Bancada Fake Principal',
      description: 'Dois modelos fake',
      tags: ['rapido', 'smoke'],
      isDefault: true,
      instances: [
        { provider: 'fake', model: 'fake-1', effort: '', mode: 'pure' },
        { provider: 'fake', model: 'fake-2', effort: '', mode: 'pure' },
      ],
      settings: { permissions: 'edits', timeoutMin: 2, repeats: 1, schedule: 'parallel', measureQuota: false },
      rules: '# Regras customizadas da bancada',
    });
    t.ok('POST /api/presets cria bancada retornando 201', p1.status === 201 && p1.data?.id && p1.data.isDefault === true);

    const pDup = await api('POST', '/api/presets', {
      name: 'bancada fake principal',
      instances: [{ provider: 'fake', model: 'fake-1', mode: 'pure' }],
    });
    t.ok('POST /api/presets rejeita nome duplicado case-insensitive com 409', pDup.status === 409);

    // 3. Criar preset B com isDefault=true desmarca preset A automaticamente
    const p2 = await api('POST', '/api/presets', {
      name: 'Bancada Alternativa',
      isDefault: true,
      instances: [{ provider: 'fake', model: 'fake-1', effort: '', mode: 'pure' }],
      settings: { permissions: 'edits', timeoutMin: 1, repeats: 1, schedule: 'parallel', measureQuota: false },
    });
    t.ok('POST /api/presets segunda bancada padrão criada', p2.status === 201 && p2.data.isDefault === true);
    const p1After = await api('GET', `/api/presets/${p1.data.id}`);
    t.ok('isDefault exclusivo desmarca a bancada anterior', p1After.status === 200 && p1After.data.isDefault === false);

    // 4. Update & Reorder
    const upd = await api('POST', `/api/presets/${p1.data.id}/update`, { description: 'Atualizada' });
    t.ok('POST /api/presets/:id/update atualiza descrição', upd.status === 200 && upd.data.description === 'Atualizada');

    const reord = await api('POST', '/api/presets/reorder', { ids: [p2.data.id, p1.data.id] });
    t.ok('POST /api/presets/reorder altera ordem', reord.status === 200 && reord.data.presets[0].id === p2.data.id);

    // 5. quick-run em modo Run único
    const qrRun = await api('POST', `/api/presets/${p1.data.id}/quick-run`, {
      prompt: 'Quick run bancada teste',
      name: 'Disparo rápido Teste',
      tags: ['extra-tag'],
    });
    t.ok('POST /api/presets/:id/quick-run cria benchmark e retorna 201', qrRun.status === 201 && qrRun.data.kind === 'run' && qrRun.data.run?.id);
    const runId = qrRun.data.run.id;
    const doneRun = await waitFor(async () => {
      const g = await api('GET', `/api/runs/${runId}`);
      return g.data?.instances?.every((i) => i.status === 'done') ? g.data : null;
    }, 15000);
    t.ok(
      'quick-run herda rules, tags combinadas e conclui instâncias via _fake-cli',
      !!doneRun && doneRun.rules === '# Regras customizadas da bancada' && doneRun.tags.includes('rapido') && doneRun.tags.includes('extra-tag')
    );

    const p1Usage = await api('GET', `/api/presets/${p1.data.id}`);
    t.ok('usageCount e lastUsedAt atualizados após quick-run', p1Usage.data.usageCount === 1 && !!p1Usage.data.lastUsedAt);

    // 6. quick-run em modo Suíte usando promptIds da biblioteca
    const lib = await api('GET', '/api/prompts');
    const twoIds = (lib.data || []).slice(0, 2).map((x) => x.id);
    const qrSuite = await api('POST', `/api/presets/${p2.data.id}/quick-run`, {
      name: 'Suíte Quick Run',
      promptIds: twoIds,
    });
    t.ok('POST /api/presets/:id/quick-run com promptIds cria suíte', qrSuite.status === 201 && qrSuite.data.kind === 'suite' && qrSuite.data.suite?.runIds?.length === 2);

    // Cancelar suíte rapidamente para fechar servidor limpo
    if (qrSuite.data?.suite?.id) await api('POST', `/api/suites/${qrSuite.data.suite.id}/cancel`, {});

    // 7. Delete
    const del = await api('DELETE', `/api/presets/${p2.data.id}`);
    t.ok('DELETE /api/presets/:id remove bancada', del.status === 200 && del.data.ok === true);
    const gGone = await api('GET', `/api/presets/${p2.data.id}`);
    t.ok('preset removido retorna 404', gGone.status === 404);
  } finally {
    await stopServer(srv);
    await cleanup(app);
    t.end();
  }
})();
