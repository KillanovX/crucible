/* Crucible — formatação de números, tempos e datas (DNA: vírgula decimal, 1,24M · $2,91 · 34 > 41%).
   Um único lugar para o app (window.MMFmt), a página compartilhada (assets/format.js) e os testes no Node (require).
   Regra para tudo que separa unidades (min/s, h/min, k/M): arredondar o TOTAL antes de dividir, senão aparece "1m60s" ou "0h60".
   Funções que dependem do relógio aceitam `now` (ms) para serem testáveis. */
(function (root) {
  const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  const pad2 = (n) => String(n).padStart(2, '0');
  const dec = (s) => String(s).replace('.', ',');

  const fmtDate = (iso) => { const d = new Date(iso); return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`; };
  const fmtDateTime = (iso) => { const d = new Date(iso); return `${fmtDate(iso)}, ${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };

  // 59,6 s > "1m00s"; 119,6 s > "2m00s".
  const fmtDur = (ms) => {
    if (ms == null) return '—';
    const s = Math.round(ms / 1000);
    return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m${pad2(s % 60)}s`;
  };
  // Cronômetro com décimos: "12,3s", "1m 05,0s".
  const fmtElapsed = (ms) => {
    const t = Math.round(Math.max(0, ms) / 100); // décimos de segundo
    if (t < 600) return `${dec((t / 10).toFixed(1))}s`;
    const m = Math.floor(t / 600), r = t % 600;
    return `${m}m ${pad2(Math.floor(r / 10))},${r % 10}s`;
  };
  // Relógio da linha do tempo: "1:05".
  const fmtClock = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(s / 60)}:${pad2(s % 60)}`; };

  // Tokens: 999,96k vira "1,00M", não "1000,0k".
  const fmtTok = (n) => {
    if (n == null) return '—';
    const k = Math.round(n / 100) / 10; // milhares com 1 casa
    if (n >= 999950 || k >= 1000) return `${dec((n / 1e6).toFixed(2))}M`;
    if (Math.round(n) >= 1000) return `${dec(k.toFixed(1))}k`;
    return String(Math.round(n));
  };
  // Dólares: 4 casas abaixo de 1 centavo, 3 abaixo de 1 dólar, 2 acima. Decide pela casa já arredondada ($0,9996 > "$1,00").
  const fmtUsd = (v) => {
    if (v == null) return '—';
    if (Number(v.toFixed(4)) < 0.01) return `$${dec(v.toFixed(4))}`;
    if (Number(v.toFixed(3)) < 1) return `$${dec(v.toFixed(3))}`;
    return `$${dec(v.toFixed(2))}`;
  };

  const pctN = (u) => (u == null ? '—' : String(Math.round(u * 100)));
  const pct = (u) => (u == null ? '—' : `${Math.round(u * 100)}%`);
  const fromTo = (a, b) => (a == null ? pct(b) : b == null ? pct(a) : `${pctN(a)} > ${pct(b)}`);
  const fmtPctN = (x) => `${Math.round(x * 100)}%`;
  const fmtScore = (x) => dec(x.toFixed(1));
  const deltaPP = (a, b) => (a == null || b == null ? null : Math.round((b - a) * 100));

  // ts em segundos (epoch). Minutos arredondados no total: 59,6 min > "1h00".
  const fmtReset = (ts, now = Date.now()) => {
    if (!ts) return '';
    const diff = ts * 1000 - now;
    if (diff <= 0) return 'Janela reiniciada';
    const totalMin = Math.max(1, Math.round(diff / 60000));
    const h = Math.floor(totalMin / 60), m = totalMin % 60;
    return `Reinicia em ${h >= 24 ? `${Math.floor(h / 24)}d ${h % 24}h` : `${h}h${pad2(m)}`}`;
  };
  const agoText = (at, now = Date.now()) => {
    const ago = Math.round((now - new Date(at)) / 60000);
    return ago < 1 ? 'agora' : `há ${ago < 60 ? ago + ' min' : Math.round(ago / 60) + ' h'}`;
  };
  // Bytes: 1023,96 KB vira "1,0 MB", não "1024,0 KB".
  const fmtBytes = (b) => {
    const n = Number(b) || 0;
    const units = [['GB', 1024 ** 3, 2], ['MB', 1024 ** 2, 1], ['KB', 1024, 1]];
    if (n < 1024) return `${n} B`;
    for (let i = units.length - 1; i >= 0; i--) {
      const [u, size, places] = units[i];
      const next = units[i - 1];
      const v = Number((n / size).toFixed(places));
      if (!next || v < 1024) return `${dec(v.toFixed(places))} ${u}`;
    }
    return `${n} B`;
  };
  const codexWindowLabel = (mins) => {
    if (!Number.isFinite(mins) || mins <= 0) return 'Janela';
    if (mins % 1440 === 0) return `${mins / 1440} ${mins === 1440 ? 'dia' : 'dias'}`;
    if (mins % 60 === 0) return `${mins / 60} ${mins === 60 ? 'hora' : 'horas'}`;
    return `${mins} min`;
  };

  // Exibição de cota: alterna entre '% livre' e '% usada', mantendo healthFrac sempre igual à fração restante para coloração.
  const quotaDisplay = (remFrac, mode = 'free') => {
    if (remFrac == null || !Number.isFinite(remFrac)) {
      return { displayFrac: null, pctInt: null, text: '—', shortText: '—', healthFrac: null };
    }
    const healthFrac = Math.max(0, Math.min(1, remFrac));
    const usedMode = mode === 'used';
    const displayFrac = usedMode ? 1 - healthFrac : healthFrac;
    const pctInt = Math.round(displayFrac * 100);
    return {
      displayFrac,
      pctInt,
      text: usedMode ? `${pctInt}% usada` : `${pctInt}% livre`,
      shortText: `${pctInt}%`,
      healthFrac,
    };
  };

  const F = { MONTHS, dec, fmtDate, fmtDateTime, fmtDur, fmtElapsed, fmtClock, fmtTok, fmtUsd, pctN, pct, fromTo, fmtPctN, fmtScore, deltaPP, fmtReset, agoText, fmtBytes, codexWindowLabel, quotaDisplay };
  if (typeof module !== 'undefined' && module.exports) module.exports = F;
  else root.MMFmt = F;
})(typeof window !== 'undefined' ? window : globalThis);
