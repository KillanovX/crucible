// Gerador de relatórios estruturados (JSON, Markdown GFM e HTML para impressão / PDF).
const MMFmt = require('../public/format.js');

const MODE_PT = { pure: 'Só o modelo', skills: 'Com skills', full: 'Livre' };

function escHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function escMdCell(s) {
  return String(s ?? '').replace(/\r?\n+/g, ' ').replace(/\|/g, '\\|').trim();
}

function runTitleText(run) {
  if (run?.name) return run.name;
  if (run?.promptRef?.title) return run.promptRef.title.replace(/^[^·]+·\s*/, '');
  const words = String(run?.prompt || '').trim().split(/\s+/).filter(Boolean);
  return words.slice(0, 6).join(' ') + (words.length > 6 ? '…' : '');
}

function blindLabelOf(inst, idx) {
  if (inst?.blindLabel) return inst.blindLabel;
  let s = '';
  for (let n = idx + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return `Modelo ${s}`;
}

function rankKeyForRow(r) {
  const testScore = r.testsPct != null ? r.testsPct : -1;
  const userScore = r.score != null ? r.score : -1;
  const ckScore = r.checkRatio != null ? r.checkRatio : -1;
  const ok = r.status === 'done' ? 1 : 0;
  return [ok, testScore, userScore, ckScore, -(r.durationMs ?? Infinity)];
}

function cmpRankDesc(a, b) {
  const ka = rankKeyForRow(a);
  const kb = rankKeyForRow(b);
  for (let idx = 0; idx < ka.length; idx++) {
    if (ka[idx] !== kb[idx]) return kb[idx] - ka[idx];
  }
  return 0;
}

function quotaDeltasForReport(run) {
  const out = {};
  if (run?.settings?.schedule !== 'sequential') return out;
  const seq = (run.instances || []).filter((i) => i.provider === 'claude' && i.quotaStart && i.startedAt)
    .sort((a, b) => String(a.startedAt).localeCompare(String(b.startedAt)));
  seq.forEach((inst, k) => {
    const next = seq[k + 1]?.quotaStart || (run.quota?.endSource === 'leitura final' ? run.quota.end : null);
    const a = inst.quotaStart?.windows?.five_hour;
    const b = next?.windows?.five_hour;
    if (!a || !b) return;
    out[inst.id] = { d: MMFmt.deltaPP(a.utilization, b.utilization), reset: a.resetsAt !== b.resetsAt };
  });
  return out;
}

function buildRunReportData(run, { blind = false, arena = null, consistency = null } = {}) {
  const isBlind = !!blind;
  const ckTotal = run?.promptRef?.checklist?.length || 0;
  const hasVerify = !!run?.promptRef?.verify || (run?.instances || []).some((i) => i.verify?.total > 0);
  const qDeltas = isBlind ? {} : quotaDeltasForReport(run);
  const arenaByInst = new Map((arena?.leaderboard || []).map((e) => [e.id, e]));
  const consByGrp = new Map((consistency?.groups || []).map((g) => [g.group, g]));

  const ordered = isBlind
    ? [...(run?.instances || [])].sort((a, b) => (a.blindOrder ?? 0) - (b.blindOrder ?? 0))
    : [...(run?.instances || [])];

  let hasEstimatedCost = false;
  let hasArena = !isBlind && arenaByInst.size > 0;
  let hasConsistency = !isBlind && consByGrp.size > 0;

  const rows = ordered.map((inst, idx) => {
    const testsDone = inst.verify?.status === 'done' && (inst.verify.total || 0) > 0;
    const testsPassed = testsDone ? inst.verify.passed : null;
    const testsTotal = testsDone ? inst.verify.total : null;
    const testsPct = testsDone ? testsPassed / testsTotal : null;
    const testsText = testsDone ? `${testsPassed}/${testsTotal}` : (inst.verify?.status === 'error' ? 'erro' : '—');

    const checkScore = inst.checkScore ?? null;
    const checkRatio = ckTotal && checkScore != null ? checkScore / ckTotal : null;
    const checklistText = ckTotal ? `${checkScore ?? 0}/${ckTotal}` : '—';

    const score = typeof inst.score === 'number' && Number.isFinite(inst.score) ? inst.score : null;
    const scoreText = score != null ? MMFmt.fmtScore(score) : '—';

    const rawCost = !isBlind ? (inst.costUsd ?? inst.costEstimate ?? null) : null;
    const costExact = !isBlind && inst.costUsd != null;
    if (rawCost != null && !costExact) hasEstimatedCost = true;
    const costText = rawCost == null ? '—' : `${costExact ? '' : '~'}${MMFmt.fmtUsd(rawCost)}`;

    const dq = qDeltas[inst.id];
    const quotaText = isBlind || !dq ? '—' : (dq.reset ? `${dq.d >= 0 ? '+' : ''}${dq.d} pp (reset)` : `${dq.d >= 0 ? '+' : ''}${dq.d} pp`);

    const aEntry = !isBlind ? arenaByInst.get(inst.id) : null;
    const cEntry = !isBlind ? consByGrp.get(inst.group || inst.id) : null;
    if (aEntry) hasArena = true;
    if (cEntry) hasConsistency = true;

    const title = isBlind
      ? blindLabelOf(inst, idx)
      : (inst.variantLabel
        ? `${inst.variantLabel}${inst.repTotal > 1 ? ` #${inst.rep}` : ''}`
        : `${inst.modelLabel || inst.model || 'Modelo'}${inst.effort ? ` · ${inst.effort}` : ''}${inst.repTotal > 1 ? ` #${inst.rep}` : ''}`);
    const toolText = isBlind ? (MODE_PT[inst.mode] || inst.mode) : `${inst.providerLabel || inst.provider} · ${MODE_PT[inst.mode] || inst.mode}`;

    return {
      key: isBlind ? `blind-${idx}` : inst.id,
      title,
      toolText,
      provider: isBlind ? null : inst.provider,
      providerLabel: isBlind ? null : (inst.providerLabel || inst.provider),
      modelLabel: isBlind ? null : (inst.modelLabel || inst.model),
      mode: inst.mode,
      modeLabel: MODE_PT[inst.mode] || inst.mode,
      status: inst.status,
      testsPassed,
      testsTotal,
      testsPct,
      testsText,
      checkScore,
      checkTotal: ckTotal,
      checkRatio,
      checklistText,
      score,
      scoreText,
      durationMs: inst.durationMs ?? null,
      durationText: MMFmt.fmtDur(inst.durationMs),
      tokensIn: isBlind ? null : (inst.tokensIn ?? null),
      tokensOut: isBlind ? null : (inst.tokensOut ?? null),
      tokensText: isBlind || (inst.tokensIn == null && inst.tokensOut == null)
        ? '—'
        : `${MMFmt.fmtTok(inst.tokensIn)} / ${MMFmt.fmtTok(inst.tokensOut)}`,
      costRaw: rawCost,
      costExact,
      costText,
      quotaText,
      passAt1: cEntry?.passAt?.['1'] ?? null,
      elo: aEntry?.elo ?? null,
      checks: (inst.verify?.checks || []).map((c) => ({ name: c.name, ok: !!c.ok, detail: c.detail || '' })),
      notes: String(inst.notes || '').trim(),
    };
  });

  const ranked = [...rows].sort(cmpRankDesc);
  const leaderKey = ranked[0]?.key || null;
  const totalCost = isBlind ? null : rows.reduce((a, r) => a + (r.costRaw || 0), 0);

  return {
    kind: 'run',
    id: run.id,
    title: runTitleText(run),
    createdAt: run.createdAt,
    dateText: run.createdAt ? MMFmt.fmtDateTime(run.createdAt) : '',
    blind: isBlind,
    prompt: String(run.prompt || ''),
    hasVerify,
    hasChecklist: ckTotal > 0,
    hasQuotaDelta: !isBlind && Object.keys(qDeltas).length > 0,
    hasEstimatedCost,
    hasArena,
    hasConsistency,
    leaderKey,
    totalCostText: isBlind || totalCost === 0 ? '—' : `${hasEstimatedCost ? '~' : ''}${MMFmt.fmtUsd(totalCost)}`,
    rows: rows.map((r) => ({ ...r, isLeader: r.key === leaderKey && rows.length > 1 })),
  };
}

function buildSuiteReportData(suiteDetail, { blind = false } = {}) {
  const isBlind = !!blind;
  const runs = suiteDetail?.runs || [];
  const grpMap = new Map();
  let hasEstimatedCost = false;

  for (const r of runs) {
    const insts = isBlind
      ? [...(r.instances || [])].sort((a, b) => (a.blindOrder ?? 0) - (b.blindOrder ?? 0))
      : [...(r.instances || [])];
    insts.forEach((inst, idx) => {
      const k = isBlind ? `blind-slot-${idx}` : `${inst.provider}|${inst.model}|${inst.effort}|${inst.mode}|${(inst.skills || []).join(',')}`;
      const entry = grpMap.get(k) || {
        key: k,
        title: isBlind ? blindLabelOf(inst, idx) : `${inst.modelLabel || inst.model}${inst.effort ? ` · ${inst.effort}` : ''}`,
        toolText: isBlind ? (MODE_PT[inst.mode] || inst.mode) : `${inst.providerLabel || inst.provider} · ${MODE_PT[inst.mode] || inst.mode}`,
        provider: isBlind ? null : inst.provider,
        runsCount: 0,
        doneCount: 0,
        testsPassed: 0,
        testsTotal: 0,
        durSum: 0,
        durCount: 0,
        costSum: 0,
        costCount: 0,
        scoreSum: 0,
        scoreCount: 0,
      };
      entry.runsCount += 1;
      if (inst.status === 'done') entry.doneCount += 1;
      if (inst.verify?.status === 'done' && inst.verify.total > 0) {
        entry.testsPassed += inst.verify.passed;
        entry.testsTotal += inst.verify.total;
      }
      if (inst.durationMs != null) { entry.durSum += inst.durationMs; entry.durCount += 1; }
      if (!isBlind) {
        const c = inst.costUsd ?? inst.costEstimate ?? null;
        if (c != null) {
          if (inst.costUsd == null) hasEstimatedCost = true;
          entry.costSum += c;
          entry.costCount += 1;
        }
      }
      if (inst.score != null) { entry.scoreSum += inst.score; entry.scoreCount += 1; }
      grpMap.set(k, entry);
    });
  }

  const rows = [...grpMap.values()].map((e) => {
    const testsPct = e.testsTotal > 0 ? e.testsPassed / e.testsTotal : null;
    const avgScore = e.scoreCount > 0 ? e.scoreSum / e.scoreCount : null;
    const avgDur = e.durCount > 0 ? e.durSum / e.durCount : null;
    return {
      key: e.key,
      title: e.title,
      toolText: e.toolText,
      provider: e.provider,
      status: e.doneCount === e.runsCount ? 'done' : 'partial',
      testsPassed: e.testsPassed,
      testsTotal: e.testsTotal,
      testsPct,
      testsText: e.testsTotal > 0 ? `${e.testsPassed}/${e.testsTotal}` : `${e.doneCount}/${e.runsCount} ok`,
      checkScore: null,
      checkTotal: 0,
      checkRatio: null,
      checklistText: '—',
      score: avgScore,
      scoreText: avgScore != null ? MMFmt.fmtScore(avgScore) : '—',
      durationMs: avgDur,
      durationText: MMFmt.fmtDur(avgDur),
      tokensText: '—',
      costRaw: isBlind || !e.costCount ? null : e.costSum,
      costText: isBlind || !e.costCount ? '—' : MMFmt.fmtUsd(e.costSum),
      quotaText: '—',
      passAt1: null,
      elo: null,
    };
  }).sort(cmpRankDesc);

  const leaderKey = rows[0]?.key || null;
  const matrix = runs.map((r) => ({
    runId: r.id,
    title: r.name || r.title || r.id,
    cells: rows.map((row, idx) => {
      const inst = isBlind
        ? [...(r.instances || [])].sort((a, b) => (a.blindOrder ?? 0) - (b.blindOrder ?? 0))[idx]
        : (r.instances || []).find((i) => `${i.provider}|${i.model}|${i.effort}|${i.mode}|${(i.skills || []).join(',')}` === row.key);
      if (!inst) return '—';
      if (inst.verify?.status === 'done' && inst.verify.total > 0) return `${inst.verify.passed}/${inst.verify.total}`;
      return inst.status === 'done' ? (inst.score != null ? MMFmt.fmtScore(inst.score) : 'Concluída') : inst.status;
    }),
  }));

  return {
    kind: 'suite',
    id: suiteDetail.id,
    title: suiteDetail.name || 'Suíte de benchmarks',
    createdAt: suiteDetail.createdAt,
    dateText: suiteDetail.createdAt ? MMFmt.fmtDateTime(suiteDetail.createdAt) : '',
    blind: isBlind,
    prompt: `${runs.length} prompts na suíte`,
    hasVerify: rows.some((r) => r.testsTotal > 0),
    hasChecklist: false,
    hasQuotaDelta: false,
    hasEstimatedCost,
    hasArena: false,
    hasConsistency: false,
    leaderKey,
    rows: rows.map((r) => ({ ...r, isLeader: r.key === leaderKey && rows.length > 1 })),
    matrix,
  };
}

function renderRunMarkdown(data) {
  const lines = [
    `# ${data.title}`,
    '',
    `Data: ${data.dateText}${data.blind ? ' · Modo às cegas' : ''}`,
    '',
    '<details>',
    '<summary>Prompt enviado</summary>',
    '',
    '```markdown',
    data.prompt.replace(/```/g, '\\`\\`\\`'),
    '```',
    '',
    '</details>',
    '',
  ];

  const headers = ['Modelo', data.blind ? 'Modo' : 'Ferramenta / Modo'];
  if (data.hasVerify) headers.push('Testes');
  if (data.hasChecklist) headers.push('Checklist');
  headers.push('Nota', 'Tempo');
  if (!data.blind) headers.push('Tokens (In / Out)', 'Custo');
  if (data.hasQuotaDelta) headers.push('Cota 5h');
  if (data.hasConsistency) headers.push('pass@1');
  if (data.hasArena) headers.push('Elo');

  lines.push(`| ${headers.join(' | ')} |`);
  lines.push(`| ${headers.map((_, idx) => (idx <= 1 ? ':---' : '---:')).join(' | ')} |`);

  for (const r of data.rows) {
    const cells = [escMdCell(r.isLeader ? `**${r.title}**` : r.title), escMdCell(r.toolText)];
    if (data.hasVerify) cells.push(escMdCell(r.testsText));
    if (data.hasChecklist) cells.push(escMdCell(r.checklistText));
    cells.push(escMdCell(r.scoreText), escMdCell(r.durationText));
    if (!data.blind) cells.push(escMdCell(r.tokensText), escMdCell(r.costText));
    if (data.hasQuotaDelta) cells.push(escMdCell(r.quotaText));
    if (data.hasConsistency) cells.push(r.passAt1 != null ? MMFmt.pct(r.passAt1) : '—');
    if (data.hasArena) cells.push(r.elo != null ? String(r.elo) : '—');
    lines.push(`| ${cells.join(' | ')} |`);
  }

  const leader = data.rows.find((r) => r.isLeader) || data.rows[0];
  if (leader) {
    lines.push('', `Destaque: **${leader.title}** (${data.hasVerify ? `testes ${leader.testsText}` : `nota ${leader.scoreText}`}, tempo ${leader.durationText}${!data.blind && leader.costText !== '—' ? `, custo ${leader.costText}` : ''}).`);
  }
  if (!data.blind && data.hasEstimatedCost) {
    lines.push('', '_Observação: valores com prefixo `~` representam custo estimado por uso de tokens (assinatura)._');
  }
  return lines.join('\n') + '\n';
}

function renderSuiteMarkdown(data) {
  const lines = [
    `# ${data.title}`,
    '',
    `Data: ${data.dateText}${data.blind ? ' · Modo às cegas' : ''} · ${data.prompt}`,
    '',
  ];
  const headers = ['Configuração', data.blind ? 'Modo' : 'Ferramenta / Modo', 'Resultado', 'Nota média', 'Tempo médio'];
  if (!data.blind) headers.push('Custo total');
  lines.push(`| ${headers.join(' | ')} |`);
  lines.push(`| ${headers.map((_, idx) => (idx <= 1 ? ':---' : '---:')).join(' | ')} |`);
  for (const r of data.rows) {
    const cells = [escMdCell(r.isLeader ? `**${r.title}**` : r.title), escMdCell(r.toolText), escMdCell(r.testsText), escMdCell(r.scoreText), escMdCell(r.durationText)];
    if (!data.blind) cells.push(escMdCell(r.costText));
    lines.push(`| ${cells.join(' | ')} |`);
  }
  if (data.matrix?.length) {
    lines.push('', '## Matriz por prompt', '');
    const mHeaders = ['Prompt', ...data.rows.map((r) => escMdCell(r.title))];
    lines.push(`| ${mHeaders.join(' | ')} |`);
    lines.push(`| :--- | ${data.rows.map(() => '---:').join(' | ')} |`);
    for (const row of data.matrix) {
      lines.push(`| ${escMdCell(row.title)} | ${row.cells.map(escMdCell).join(' | ')} |`);
    }
  }
  if (!data.blind && data.hasEstimatedCost) {
    lines.push('', '_Observação: custos com `~` são estimados a partir de tokens._');
  }
  return lines.join('\n') + '\n';
}

function renderParetoPrintSvg(data) {
  const pts = data.rows.filter((r) => r.durationMs != null && (r.testsPct != null || r.score != null));
  if (pts.length < 2) return '';
  const W = 680, H = 190, PAD_L = 48, PAD_R = 24, PAD_T = 18, PAD_B = 34;
  const maxMs = Math.max(...pts.map((p) => p.durationMs), 1000);
  const useTests = pts.every((p) => p.testsPct != null);
  const items = pts.map((p) => {
    const x = PAD_L + ((p.durationMs / maxMs) * (W - PAD_L - PAD_R));
    const qual = useTests ? p.testsPct * 100 : (p.score || 0) * 10;
    const y = PAD_T + ((1 - Math.max(0, Math.min(100, qual)) / 100) * (H - PAD_T - PAD_B));
    return { x: Math.round(x), y: Math.round(y), title: p.title, isLeader: p.isLeader };
  });
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" style="display:block;border:1px solid var(--border);border-radius:8px;background:var(--card)">
    <line x1="${PAD_L}" y1="${H - PAD_B}" x2="${W - PAD_R}" y2="${H - PAD_B}" stroke="var(--border)"/>
    <line x1="${PAD_L}" y1="${PAD_T}" x2="${PAD_L}" y2="${H - PAD_B}" stroke="var(--border)"/>
    <text x="${PAD_L}" y="${H - 12}" fill="var(--muted)" font-size="11">${useTests ? '0s' : '0s'}</text>
    <text x="${W - PAD_R}" y="${H - 12}" fill="var(--muted)" font-size="11" text-anchor="end">${escHtml(MMFmt.fmtDur(maxMs))}</text>
    <text x="${PAD_L - 6}" y="${PAD_T + 8}" fill="var(--muted)" font-size="11" text-anchor="end">${useTests ? '100%' : '10'}</text>
    ${items.map((pt) => `
      <circle cx="${pt.x}" cy="${pt.y}" r="${pt.isLeader ? 6 : 4.5}" fill="${pt.isLeader ? 'var(--text)' : 'var(--muted)'}"/>
      <text x="${Math.min(W - 10, pt.x + 8)}" y="${Math.max(14, pt.y - 6)}" fill="var(--text)" font-size="11">${escHtml(pt.title.slice(0, 22))}</text>
    `).join('')}
  </svg>`;
}

function renderPrintHtml(data, { theme = 'light' } = {}) {
  const dark = theme === 'dark';
  const vars = dark
    ? '--bg:#09090B;--card:#131316;--border:#26262C;--text:#F4F4F5;--muted:#A1A1AA;'
    : '--bg:#FFFFFF;--card:#F8F8FA;--border:#E4E4E8;--text:#09090B;--muted:#52525B;';

  const tableHeaders = ['Modelo', data.blind ? 'Modo' : 'Ferramenta / Modo'];
  if (data.hasVerify) tableHeaders.push('Testes');
  if (data.hasChecklist) tableHeaders.push('Checklist');
  tableHeaders.push('Nota', 'Tempo');
  if (!data.blind) tableHeaders.push('Tokens', 'Custo');

  const bodyRows = data.rows.map((r) => `<tr>
    <td><strong>${escHtml(r.title)}</strong>${r.isLeader ? ' <span class="badge">Líder</span>' : ''}</td>
    <td class="muted">${escHtml(r.toolText)}</td>
    ${data.hasVerify ? `<td class="num">${escHtml(r.testsText)}</td>` : ''}
    ${data.hasChecklist ? `<td class="num">${escHtml(r.checklistText)}</td>` : ''}
    <td class="num">${escHtml(r.scoreText)}</td>
    <td class="num">${escHtml(r.durationText)}</td>
    ${!data.blind ? `<td class="num">${escHtml(r.tokensText)}</td><td class="num">${escHtml(r.costText)}</td>` : ''}
  </tr>`).join('');

  const checksHtml = data.kind === 'run' && data.rows.some((r) => r.checks?.length)
    ? `<section><h2>Detalhamento dos checks</h2>${data.rows.filter((r) => r.checks?.length).map((r) => `
      <div class="subcard">
        <div class="subhead"><strong>${escHtml(r.title)}</strong><span class="muted">${escHtml(r.testsText)}</span></div>
        <ul>${r.checks.map((c) => `<li>${c.ok ? 'Passou' : 'Falhou'} · ${escHtml(c.name)}${c.detail ? ` — ${escHtml(c.detail)}` : ''}</li>`).join('')}</ul>
      </div>`).join('')}</section>`
    : '';

  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<title>${escHtml(data.title)} — Crucible</title>
<style>
  :root{${vars}}
  @page{size:A4;margin:14mm;}
  @media print{body{padding:0}.subcard{break-inside:avoid}}
  *{box-sizing:border-box}
  body{margin:0;padding:24px;background:var(--bg);color:var(--text);font:13px/1.5 -apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif}
  header{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:1px solid var(--border);padding-bottom:12px;margin-bottom:16px}
  h1{margin:0;font-size:20px;line-height:1.25}
  h2{margin:18px 0 8px;font-size:14px}
  .muted{color:var(--muted)}
  .num{text-align:right;font-variant-numeric:tabular-nums;font-family:ui-monospace,SFMono-Regular,Consolas,monospace}
  .badge{display:inline-block;padding:1px 6px;border:1px solid var(--border);border-radius:4px;font-size:11px;font-weight:500}
  table{width:100%;border-collapse:collapse;margin-top:8px}
  th,td{padding:8px 10px;border-bottom:1px solid var(--border);text-align:left}
  th{font-weight:600;color:var(--muted)}
  pre{margin:0;padding:12px;background:var(--card);border:1px solid var(--border);border-radius:6px;white-space:pre-wrap;font:12px/1.45 ui-monospace,SFMono-Regular,Consolas,monospace}
  .subcard{border:1px solid var(--border);border-radius:6px;padding:10px;margin-bottom:8px;background:var(--card)}
  .subhead{display:flex;justify-content:space-between;margin-bottom:4px}
  ul{margin:4px 0 0;padding-left:18px}
</style>
</head>
<body>
  <header>
    <div>
      <div class="muted" style="font-size:11px">Crucible${data.blind ? ' · Avaliação às cegas' : ''}</div>
      <h1>${escHtml(data.title)}</h1>
    </div>
    <div class="muted num">${escHtml(data.dateText)}</div>
  </header>
  <section>
    <h2>Comparativo de resultados</h2>
    <table>
      <thead><tr>${tableHeaders.map((h, i) => `<th${i >= 2 ? ' class="num"' : ''}>${escHtml(h)}</th>`).join('')}</tr></thead>
      <tbody>${bodyRows}</tbody>
    </table>
  </section>
  ${renderParetoPrintSvg(data) ? `<section><h2>Qualidade vs. tempo</h2>${renderParetoPrintSvg(data)}</section>` : ''}
  ${checksHtml}
  <section><h2>Prompt enviado</h2><pre>${escHtml(data.prompt)}</pre></section>
  ${!data.blind && data.hasEstimatedCost ? '<p class="muted" style="margin-top:16px;font-size:11px">Observação: valores com ~ representam custo estimado por tokens (assinatura).</p>' : ''}
</body>
</html>`;
}

module.exports = {
  buildRunReportData,
  buildSuiteReportData,
  renderRunMarkdown,
  renderSuiteMarkdown,
  renderPrintHtml,
};
