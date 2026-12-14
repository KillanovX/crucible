// Gerador de card visual SVG monocromático (16:9, 4:5 e compacto) pronto para exportação PNG e docs.
function escXml(s) {
  return String(s ?? '')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
    .replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function wrapLines(text, maxChars, maxLines) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const words = clean.split(' ');
  const lines = [];
  let cur = '';
  for (const w of words) {
    if (!cur) { cur = w; continue; }
    if ((cur + ' ' + w).length <= maxChars) cur += ' ' + w;
    else {
      lines.push(cur);
      cur = w;
      if (lines.length === maxLines) break;
    }
  }
  if (cur && lines.length < maxLines) lines.push(cur);
  if (lines.length === maxLines && words.join(' ').length > lines.join(' ').length) {
    lines[maxLines - 1] = lines[maxLines - 1].slice(0, Math.max(0, maxChars - 1)) + '…';
  }
  return lines;
}

const HARNESS_PATHS = {
  claude: {
    vb: '0 0 24 24',
    d: 'M4.709 15.955l4.72-2.647.08-.23-.08-.128H9.2l-.79-.048-2.698-.073-2.339-.097-2.266-.122-.571-.121L0 11.784l.055-.352.48-.321.686.06 1.52.103 2.278.158 1.652.097 2.449.255h.389l.055-.157-.134-.098-.103-.097-2.358-1.596-2.552-1.688-1.336-.972-.724-.491-.364-.462-.158-1.008.656-.722.881.06.225.061.893.686 1.908 1.476 2.491 1.833.365.304.145-.103.019-.073-.164-.274-1.355-2.446-1.446-2.49-.644-1.032-.17-.619a2.97 2.97 0 01-.104-.729L6.283.134 6.696 0l.996.134.42.364.62 1.414 1.002 2.229 1.555 3.03.456.898.243.832.091.255h.158V9.01l.128-1.706.237-2.095.23-2.695.08-.76.376-.91.747-.492.584.28.48.685-.067.444-.286 1.851-.559 2.903-.364 1.942h.212l.243-.242.985-1.306 1.652-2.064.73-.82.85-.904.547-.431h1.033l.76 1.129-.34 1.166-1.064 1.347-.881 1.142-1.264 1.7-.79 1.36.073.11.188-.02 2.856-.606 1.543-.28 1.841-.315.833.388.091.395-.328.807-1.969.486-2.309.462-3.439.813-.042.03.049.061 1.549.146.662.036h1.622l3.02.225.79.522.474.638-.079.485-1.215.62-1.64-.389-3.829-.91-1.312-.329h-.182v.11l1.093 1.068 2.006 1.81 2.509 2.33.127.578-.322.455-.34-.049-2.205-1.657-.851-.747-1.926-1.62h-.128v.17l.444.649 2.345 3.521.122 1.08-.17.353-.608.213-.668-.122-1.374-1.925-1.415-2.167-1.143-1.943-.14.08-.674 7.254-.316.37-.729.28-.607-.461-.322-.747.322-1.476.389-1.924.315-1.53.286-1.9.17-.632-.012-.042-.14.018-1.434 1.967-2.18 2.945-1.726 1.845-.414.164-.717-.37.067-.662.401-.589 2.388-3.036 1.44-1.882.93-1.086-.006-.158h-.055L4.132 18.56l-1.13.146-.487-.456.061-.746.231-.243 1.908-1.312-.006.006z',
  },
  antigravity: {
    vb: '-1 0 26 24',
    d: 'M21.751 22.607c1.34 1.005 3.35.335 1.508-1.508C17.73 15.74 18.904 1 12.037 1 5.17 1 6.342 15.74.815 21.1c-2.01 2.009.167 2.511 1.507 1.506 5.192-3.517 4.857-9.714 9.715-9.714 4.857 0 4.522 6.197 9.714 9.715z',
  },
  codex: {
    vb: '0 0 24 24',
    d: 'M9.205 8.658v-2.26c0-.19.072-.333.238-.428l4.543-2.616c.619-.357 1.356-.523 2.117-.523 2.854 0 4.662 2.212 4.662 4.566 0 .167 0 .357-.024.547l-4.71-2.759a.797.797 0 00-.856 0l-5.97 3.473zm10.609 8.8V12.06c0-.333-.143-.57-.429-.737l-5.97-3.473 1.95-1.118a.433.433 0 01.476 0l4.543 2.617c1.309.76 2.189 2.378 2.189 3.948 0 1.808-1.07 3.473-2.76 4.163zM7.802 12.703l-1.95-1.142c-.167-.095-.239-.238-.239-.428V5.899c0-2.545 1.95-4.472 4.591-4.472 1 0 1.927.333 2.712.928L8.23 5.067c-.285.166-.428.404-.428.737v6.898zM12 15.128l-2.795-1.57v-3.33L12 8.658l2.795 1.57v3.33L12 15.128zm1.796 7.23c-1 0-1.927-.332-2.712-.927l4.686-2.712c.285-.166.428-.404.428-.737v-6.898l1.974 1.142c.167.095.238.238.238.428v5.233c0 2.545-1.974 4.472-4.614 4.472zm-5.637-5.303l-4.544-2.617c-1.308-.761-2.188-2.378-2.188-3.948A4.482 4.482 0 014.21 6.327v5.423c0 .333.143.571.428.738l5.947 3.449-1.95 1.118a.432.432 0 01-.476 0zm-.262 3.9c-2.688 0-4.662-2.021-4.662-4.519 0-.19.024-.38.047-.57l4.686 2.71c.286.167.571.167.856 0l5.97-3.448v2.26c0 .19-.07.333-.237.428l-4.543 2.616c-.619.357-1.356.523-2.117.523zm5.899 2.83a5.947 5.947 0 005.827-4.756C22.287 18.339 24 15.84 24 13.296c0-1.665-.713-3.282-1.998-4.448.119-.5.19-.999.19-1.498 0-3.401-2.759-5.947-5.946-5.947-.642 0-1.26.095-1.88.31A5.962 5.962 0 0010.205 0a5.947 5.947 0 00-5.827 4.757C1.713 5.447 0 7.945 0 10.49c0 1.666.713 3.283 1.998 4.448-.119.5-.19 1-.19 1.499 0 3.401 2.759 5.946 5.946 5.946.642 0 1.26-.095 1.88-.309a5.96 5.96 0 004.162 1.713z',
  },
  opencode: { vb: '0 0 24 24', d: 'M16 6H8v12h8V6zm4 16H4V2h16v20z' },
};

function renderReportCardSvg(data, { theme = 'dark', aspect = 'landscape', showPrompt = true, maxRows = 6 } = {}) {
  const isPortrait = aspect === 'portrait';
  const isCompact = aspect === 'compact';
  const rows = (data?.rows || []).slice(0, Math.max(1, maxRows));
  const rowH = isPortrait ? 116 : 64;
  const W = isPortrait ? 1080 : 1200;
  const H = isPortrait ? 1350 : isCompact ? Math.max(320, 224 + rows.length * rowH) : 675;

  const dark = theme !== 'light';
  const C = dark
    ? { bg: '#09090B', card: '#131316', rowAlt: '#18181C', border: '#26262C', text: '#F4F4F5', muted: '#A1A1AA', track: '#27272A', leaderBg: '#1C1C22' }
    : { bg: '#F3F3F5', card: '#FFFFFF', rowAlt: '#F8F8FA', border: '#E4E4E8', text: '#09090B', muted: '#52525B', track: '#E4E4E8', leaderBg: '#EFEFF3' };

  const padX = isPortrait ? 52 : 56;
  const cardW = W - padX * 2;
  const promptLines = showPrompt ? wrapLines(data?.prompt || '', isPortrait ? 66 : 88, 2) : [];
  const headY = isPortrait ? 62 : 48;
  const titleY = headY + 58;
  const promptY = titleY + 34;
  const tableTop = showPrompt && promptLines.length ? promptY + promptLines.length * 22 + 20 : titleY + 28;

  const colTests = W - padX - (data.blind ? 260 : 380);
  const colScore = W - padX - (data.blind ? 160 : 280);
  const colDur = W - padX - (data.blind ? 52 : 172);
  const colCost = W - padX - 44;

  const titleText = wrapLines(data?.title || 'Benchmark Crucible', isPortrait ? 38 : 54, 1)[0] || 'Benchmark Crucible';

  const rowBlocks = rows.map((r, idx) => {
    const ry = tableTop + 34 + idx * rowH;
    const ico = !data.blind && r.provider && HARNESS_PATHS[r.provider]
      ? `<svg x="${padX + 16}" y="${ry + (isPortrait ? 20 : 16)}" width="18" height="18" viewBox="${HARNESS_PATHS[r.provider].vb}"><path fill="${C.text}" fill-rule="evenodd" d="${HARNESS_PATHS[r.provider].d}"/></svg>`
      : '';
    const textX = ico ? padX + 44 : padX + 18;
    const progress = r.testsPct != null ? r.testsPct : (r.score != null ? Math.max(0, Math.min(1, r.score / 10)) : (r.status === 'done' ? 1 : 0.15));
    const barW = Math.max(4, Math.round(140 * Math.max(0, Math.min(1, progress))));
    const barY = ry + (isPortrait ? 78 : 42);
    const barX = textX;
    const modelClip = wrapLines(r.title, isPortrait ? 30 : 36, 1)[0] || r.title;
    return `
      <rect x="${padX}" y="${ry}" width="${cardW}" height="${rowH - 8}" rx="10" fill="${r.isLeader ? C.leaderBg : C.card}" stroke="${r.isLeader ? C.muted : C.border}"/>
      ${ico}
      <text x="${textX}" y="${ry + (isPortrait ? 34 : 28)}" fill="${C.text}" font-family="Sora, Inter, system-ui, sans-serif" font-size="${isPortrait ? 18 : 16}" font-weight="600">${escXml(modelClip)}</text>
      <text x="${textX + (isPortrait ? 0 : 0)}" y="${ry + (isPortrait ? 58 : 28)}" fill="${C.muted}" font-family="Inter, system-ui, sans-serif" font-size="12" ${isPortrait ? '' : `dx="300"`}>${isPortrait ? escXml(r.toolText) : ''}</text>
      ${r.isLeader ? `<rect x="${barX + 152}" y="${barY - 8}" width="46" height="18" rx="4" fill="${C.text}"/><text x="${barX + 175}" y="${barY + 5}" fill="${C.bg}" font-family="Inter, system-ui, sans-serif" font-size="10.5" font-weight="600" text-anchor="middle">Líder</text>` : ''}
      <rect x="${barX}" y="${barY}" width="140" height="5" rx="2.5" fill="${C.track}"/>
      <rect x="${barX}" y="${barY}" width="${barW}" height="5" rx="2.5" fill="${C.text}"/>
      <text x="${colTests}" y="${ry + (isPortrait ? 44 : 36)}" fill="${C.text}" font-family="'Geist Mono', ui-monospace, monospace" font-size="${isPortrait ? 17 : 15}" text-anchor="end">${escXml(r.testsText)}</text>
      <text x="${colScore}" y="${ry + (isPortrait ? 44 : 36)}" fill="${C.text}" font-family="'Geist Mono', ui-monospace, monospace" font-size="${isPortrait ? 17 : 15}" text-anchor="end">${escXml(r.scoreText)}</text>
      <text x="${colDur}" y="${ry + (isPortrait ? 44 : 36)}" fill="${C.text}" font-family="'Geist Mono', ui-monospace, monospace" font-size="${isPortrait ? 17 : 15}" text-anchor="end">${escXml(r.durationText)}</text>
      ${data.blind ? '' : `<text x="${colCost}" y="${ry + (isPortrait ? 44 : 36)}" fill="${C.text}" font-family="'Geist Mono', ui-monospace, monospace" font-size="${isPortrait ? 17 : 15}" text-anchor="end">${escXml(r.costText)}</text>`}
    `;
  }).join('');

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${escXml(data?.title || 'Relatório Crucible')}">
  <rect width="${W}" height="${H}" fill="${C.bg}"/>
  <g transform="translate(${padX}, ${headY - 14}) scale(0.85)">
    <path fill="${C.text}" d="M8.5 4h10.5l-6.5 24H2z"/><path fill="${C.text}" d="M21 12h10l-4.3 16H16.7z"/>
  </g>
  <text x="${padX + 36}" y="${headY + 6}" fill="${C.text}" font-family="Sora, Inter, system-ui, sans-serif" font-size="18" font-weight="600">Crucible</text>
  <text x="${W - padX}" y="${headY + 6}" fill="${C.muted}" font-family="Inter, system-ui, sans-serif" font-size="13" text-anchor="end">${escXml(data?.dateText || '')}${data?.blind ? ' · Às cegas' : ''}</text>

  <text x="${padX}" y="${titleY}" fill="${C.text}" font-family="Sora, Inter, system-ui, sans-serif" font-size="${isPortrait ? 32 : 28}" font-weight="600">${escXml(titleText)}</text>
  ${promptLines.map((line, i) => `<text x="${padX}" y="${promptY + i * 22}" fill="${C.muted}" font-family="Inter, system-ui, sans-serif" font-size="15">${escXml(line)}</text>`).join('')}

  <text x="${padX + 18}" y="${tableTop + 20}" fill="${C.muted}" font-family="Inter, system-ui, sans-serif" font-size="12">Modelo</text>
  <text x="${colTests}" y="${tableTop + 20}" fill="${C.muted}" font-family="Inter, system-ui, sans-serif" font-size="12" text-anchor="end">Testes</text>
  <text x="${colScore}" y="${tableTop + 20}" fill="${C.muted}" font-family="Inter, system-ui, sans-serif" font-size="12" text-anchor="end">Nota</text>
  <text x="${colDur}" y="${tableTop + 20}" fill="${C.muted}" font-family="Inter, system-ui, sans-serif" font-size="12" text-anchor="end">Tempo</text>
  ${data.blind ? '' : `<text x="${colCost}" y="${tableTop + 20}" fill="${C.muted}" font-family="Inter, system-ui, sans-serif" font-size="12" text-anchor="end">Custo</text>`}

  ${rowBlocks}

  <line x1="${padX}" y1="${H - 48}" x2="${W - padX}" y2="${H - 48}" stroke="${C.border}"/>
  <text x="${padX}" y="${H - 22}" fill="${C.muted}" font-family="Inter, system-ui, sans-serif" font-size="12">${data?.blind ? 'Avaliação comparativa às cegas' : 'Comparativo de modelos e ferramentas CLI'}</text>
  <text x="${W - padX}" y="${H - 22}" fill="${C.muted}" font-family="'Geist Mono', ui-monospace, monospace" font-size="12" text-anchor="end">${!data?.blind && data?.hasEstimatedCost ? '~ Custo estimado por tokens' : 'Crucible'}</text>
</svg>`;
}

module.exports = { renderReportCardSvg, escXml };
