// FT-15: formatadores de public/format.js (o mesmo módulo do app e da página compartilhada). Além de exemplos, percorre faixas
// inteiras de valores procurando o erro que já apareceu duas vezes: separar unidades antes de arredondar ("1m60s", "0h60").
// Não sobe servidor.
const { checker, path } = require('./_helper');
const F = require(path.join(__dirname, '..', '..', 'public', 'format.js'));

const t = checker('FT-15: formatação de tempos, tokens, dólares, bytes e cota');
const sweep = (name, from, to, step, fn, bad) => {
  const hits = [];
  for (let v = from; v <= to; v += step) { const o = fn(v); if (bad(o, v)) { hits.push(`${v} > ${o}`); if (hits.length > 3) break; } }
  t.ok(name, !hits.length, hits.join(' | '));
};
const eq = (name, got, want) => t.ok(`${name}: ${JSON.stringify(want)}`, got === want, `veio ${JSON.stringify(got)}`);

// Duração
eq('fmtDur null', F.fmtDur(null), '—');
eq('fmtDur 0', F.fmtDur(0), '0s');
eq('fmtDur 59,6 s', F.fmtDur(59600), '1m00s');
eq('fmtDur 119,6 s', F.fmtDur(119600), '2m00s');
eq('fmtDur 125 s', F.fmtDur(125000), '2m05s');
sweep('fmtDur nunca mostra 60 segundos (0 a 3 h, passo 0,1 s)', 0, 3 * 3600e3, 100, F.fmtDur, (o) => /(^|m)60s$/.test(o));

// Cronômetro com décimos
eq('fmtElapsed 12,34 s', F.fmtElapsed(12340), '12,3s');
eq('fmtElapsed 59,96 s', F.fmtElapsed(59960), '1m 00,0s');
eq('fmtElapsed 65 s', F.fmtElapsed(65000), '1m 05,0s');
sweep('fmtElapsed nunca mostra 60,0 s nem ponto decimal (0 a 2 h, passo 10 ms)', 0, 2 * 3600e3, 10, F.fmtElapsed, (o) => /(^| )60,\ds$/.test(o) || o.includes('.'));

// Relógio da linha do tempo
eq('fmtClock 59,6 s', F.fmtClock(59600), '1:00');
sweep('fmtClock nunca mostra :60 (0 a 2 h, passo 0,1 s)', 0, 2 * 3600e3, 100, F.fmtClock, (o) => /:60$/.test(o));

// Reinício da cota (ts em segundos; relógio fixo)
const now = Date.UTC(2026, 11, 5, 12, 0, 0);
eq('fmtReset sem ts', F.fmtReset(null, now), '');
eq('fmtReset vencido', F.fmtReset(now / 1000 - 1, now), 'Janela reiniciada');
eq('fmtReset 59,6 min', F.fmtReset((now + 59.6 * 60000) / 1000, now), 'Reinicia em 1h00');
eq('fmtReset 3h18', F.fmtReset((now + (3 * 60 + 18) * 60000) / 1000, now), 'Reinicia em 3h18');
eq('fmtReset 2 dias', F.fmtReset((now + 49 * 3600e3) / 1000, now), 'Reinicia em 2d 1h');
sweep('fmtReset nunca mostra h60 (1 s a 8 dias, passo 1 s)', 1, 8 * 86400, 1, (s) => F.fmtReset(now / 1000 + s, now), (o) => /h60$/.test(o) || /d 24h$/.test(o));

// Tokens
eq('fmtTok 999', F.fmtTok(999), '999');
eq('fmtTok 999,6', F.fmtTok(999.6), '1,0k');
eq('fmtTok 1234', F.fmtTok(1234), '1,2k');
eq('fmtTok 999.960', F.fmtTok(999960), '1,00M');
eq('fmtTok 1.240.000', F.fmtTok(1240000), '1,24M');
sweep('fmtTok nunca mostra 1000 sem mudar de unidade (0 a 3M)', 0, 3e6, 7, F.fmtTok, (o) => /^1000(,|$|k)/.test(o));
sweep('fmtTok usa vírgula, nunca ponto', 0, 3e6, 97, F.fmtTok, (o) => o.includes('.'));

// Dólares
eq('fmtUsd 0,00123', F.fmtUsd(0.00123), '$0,0012');
eq('fmtUsd 0,5', F.fmtUsd(0.5), '$0,500');
eq('fmtUsd 0,9996', F.fmtUsd(0.9996), '$1,00');
eq('fmtUsd 2,91', F.fmtUsd(2.91), '$2,91');
sweep('fmtUsd: a partir de $1 sempre 2 casas, e $0,0100 vira 3 casas ($0 a $20)', 0, 20, 0.00007, F.fmtUsd, (o) => /^\$[1-9]\d*,\d{3,}$/.test(o) || o === '$0,0100' || o === '$1,000');

// Bytes
eq('fmtBytes 512', F.fmtBytes(512), '512 B');
eq('fmtBytes 1536', F.fmtBytes(1536), '1,5 KB');
eq('fmtBytes 1023,96 KB', F.fmtBytes(1048535), '1,0 MB');
sweep('fmtBytes nunca mostra 1024 de uma unidade (até 3 GB)', 0, 3 * 1024 ** 3, 3331, F.fmtBytes, (o) => /^1024,/.test(o));

// Porcentagens e outros
eq('fromTo', F.fromTo(0.34, 0.41), '34 > 41%');
eq('fromTo sem início', F.fromTo(null, 0.41), '41%');
eq('deltaPP', F.deltaPP(0.34, 0.41), 7);
eq('fmtScore', F.fmtScore(7.25), '7,3');
eq('agoText agora', F.agoText(new Date(now - 20000).toISOString(), now), 'agora');
eq('agoText 59,6 min', F.agoText(new Date(now - 59.6 * 60000).toISOString(), now), 'há 1 h');
eq('codexWindowLabel 7 dias', F.codexWindowLabel(10080), '7 dias');

// Exibição de cota (% livre vs % usada)
const qFree = F.quotaDisplay(0.75, 'free');
eq('quotaDisplay free 0.75 text', qFree.text, '75% livre');
eq('quotaDisplay free 0.75 displayFrac', qFree.displayFrac, 0.75);
eq('quotaDisplay free 0.75 healthFrac', qFree.healthFrac, 0.75);
const qUsed = F.quotaDisplay(0.75, 'used');
eq('quotaDisplay used 0.75 text', qUsed.text, '25% usada');
t.ok('quotaDisplay used 0.75 displayFrac ~0.25', Math.abs(qUsed.displayFrac - 0.25) < 1e-9);
t.ok('quotaDisplay used 0.75 mantém healthFrac = 0.75', Math.abs(qUsed.healthFrac - 0.75) < 1e-9);
eq('quotaDisplay used 0.256 (100-25.6=74.4 -> 74%)', F.quotaDisplay(0.256, 'used').text, '74% usada');
eq('quotaDisplay clamp <0 livre', F.quotaDisplay(-0.4, 'free').text, '0% livre');
eq('quotaDisplay clamp >1 usada', F.quotaDisplay(1.5, 'used').text, '0% usada');
eq('quotaDisplay null', F.quotaDisplay(null, 'used').text, '—');

t.end();
