// Verificação automática: abre o index.html num Edge/Chrome headless e joga com teclas reais.
const { pathToFileURL } = require('url');
const { createKit, assert, eq, openBrowser } = require('../_lib/kit');

const LEVEL = ['P..#...C', '.#.#.#..', '.#.C.#.#', 'C#.#.#..', '...#.C.#', '.#.##.#.', '.#C...#C', '...#....'];
const KIND = { P: 'player', '#': 'wall', C: 'coin', '.': 'empty' };
const DIRS = [['ArrowUp', -1, 0], ['ArrowDown', 1, 0], ['ArrowLeft', 0, -1], ['ArrowRight', 0, 1]];
const free = (r, c) => r >= 0 && r < 8 && c >= 0 && c < 8 && LEVEL[r][c] !== '#';
// Caminho mínimo (BFS) até a moeda mais próxima, repetido até pegar todas.
function plan() {
  let pos = [0, 0]; const coins = new Set(); const steps = [];
  LEVEL.forEach((row, r) => [...row].forEach((ch, c) => { if (ch === 'C') coins.add(`${r}-${c}`); }));
  while (coins.size) {
    const prev = new Map([[pos.join('-'), null]]); const q = [pos]; let hit = null;
    while (q.length && !hit) {
      const [r, c] = q.shift();
      for (const [k, dr, dc] of DIRS) {
        const n = `${r + dr}-${c + dc}`;
        if (!free(r + dr, c + dc) || prev.has(n)) continue;
        prev.set(n, [`${r}-${c}`, k]); q.push([r + dr, c + dc]);
        if (coins.has(n)) { hit = n; break; }
      }
    }
    assert(hit, 'nível sem caminho (erro do verificador)');
    const keys = []; for (let at = hit; prev.get(at); at = prev.get(at)[0]) keys.unshift(prev.get(at)[1]);
    steps.push({ coin: hit, keys }); coins.delete(hit); pos = hit.split('-').map(Number);
  }
  return steps;
}

(async () => {
  const kit = createKit();
  const N = ['index.html sem recursos externos', 'Tabuleiro inicial 8×8 igual ao nível', 'Placar inicial: 0 pontos, 0 movimentos, 6 moedas, Playing, best "-"',
    'Parede e borda bloqueiam sem contar movimento', 'Setas e W/A/S/D movem e contam movimentos', 'Reset volta ao início', 'Partida completa: +10 por moeda e "You win!"',
    'Teclas ignoradas depois de vencer', 'Best salvo em localStorage e mostrado após recarregar', 'Cabe em 375 px sem rolagem horizontal', 'Sem erros de JavaScript'];
  if (!kit.exists('index.html')) { kit.failAll(N, 'index.html não encontrado'); return kit.done(); }
  await kit.check(N[0], () => {
    const html = kit.text('index.html');
    const ext = html.match(/(?:src|href)\s*=\s*["']?(?:https?:)?\/\/[^"'\s>]+|@import\s+url\(\s*["']?https?:|url\(\s*["']?https?:/gi);
    assert(!ext, `recurso externo: ${ext?.[0]}`);
  });
  let b;
  try { b = await openBrowser(kit); } catch (e) { kit.failAll(N.slice(1), e.message); return kit.done(); }
  const url = pathToFileURL(kit.file('index.html')).href;
  await b.go(url);
  await b.eval('localStorage.clear()'); await b.reload();
  const state = () => b.eval(`(() => {
    const t = (s) => document.querySelector(s)?.textContent.trim() ?? null;
    const cells = {}; document.querySelectorAll('[data-cell]').forEach((el) => { cells[el.getAttribute('data-cell')] = el.getAttribute('data-kind'); });
    const player = Object.keys(cells).filter((k) => cells[k] === 'player');
    return { cells, n: Object.keys(cells).length, player: player.join(','), score: t('#score'), moves: t('#moves'), left: t('#coins-left'), status: t('#status'), best: t('#best') };
  })()`);
  const num = (v, what) => { const n = Number(String(v ?? '').replace(/[^\d-]/g, '')); assert(v != null && Number.isFinite(n), `${what} ausente ou não numérico: ${JSON.stringify(v)}`); return n; };

  await kit.check(N[1], async () => {
    const s = await state();
    eq(s.n, 64, 'células com data-cell');
    const wrong = [];
    LEVEL.forEach((row, r) => [...row].forEach((ch, c) => { if (s.cells[`${r}-${c}`] !== KIND[ch]) wrong.push(`${r}-${c}: ${s.cells[`${r}-${c}`]} em vez de ${KIND[ch]}`); }));
    assert(!wrong.length, `${wrong.length} células erradas. Ex.: ${wrong.slice(0, 3).join('; ')}`);
  });
  await kit.check(N[2], async () => {
    const s = await state();
    eq(num(s.score, '#score'), 0, 'score'); eq(num(s.moves, '#moves'), 0, 'moves'); eq(num(s.left, '#coins-left'), 6, 'coins-left');
    eq(s.status, 'Playing', '#status'); eq(s.best, '-', '#best');
  });
  await kit.check(N[3], async () => {
    await b.key('ArrowUp'); await b.key('ArrowLeft');
    let s = await state(); eq(s.player, '0-0', 'jogador depois de tentar sair do tabuleiro'); eq(num(s.moves, '#moves'), 0, 'moves');
    await b.key('ArrowRight'); await b.key('ArrowDown'); // (1,1) é parede
    s = await state(); eq(s.player, '0-1', 'jogador depois de bater na parede'); eq(num(s.moves, '#moves'), 1, 'moves');
  });
  await kit.check(N[4], async () => {
    await b.key('d'); let s = await state(); eq(s.player, '0-2', 'depois de D'); eq(num(s.moves, '#moves'), 2, 'moves');
    await b.key('s'); s = await state(); eq(s.player, '1-2', 'depois de S');
    await b.key('w'); await b.key('a'); await b.key('a'); s = await state(); eq(s.player, '0-0', 'depois de W, A, A'); eq(num(s.moves, '#moves'), 6, 'moves');
    const scrolled = await b.eval('window.scrollY'); eq(scrolled, 0, 'rolagem da página com as setas');
  });
  await kit.check(N[5], async () => {
    await b.eval(`document.querySelector('button#reset').click()`); await b.sleep(100);
    const s = await state(); eq(s.player, '0-0', 'jogador'); eq(num(s.moves, '#moves'), 0, 'moves'); eq(num(s.score, '#score'), 0, 'score'); eq(s.status, 'Playing', 'status');
  });
  const steps = plan();
  const total = steps.reduce((a, s) => a + s.keys.length, 0);
  let won = false;
  await kit.check(N[6], async () => {
    let collected = 0;
    for (const st of steps) {
      for (const k of st.keys) await b.key(k);
      collected++;
      const s = await state();
      eq(s.player, st.coin, `jogador na moeda ${collected}`);
      eq(num(s.score, '#score'), collected * 10, `score depois da moeda ${collected}`);
      eq(num(s.left, '#coins-left'), 6 - collected, `coins-left depois da moeda ${collected}`);
    }
    const s = await state();
    eq(s.status, 'You win!', '#status'); eq(num(s.moves, '#moves'), total, 'moves');
    assert(!Object.values(s.cells).includes('coin'), 'ainda há células com moeda');
    won = true;
    return `${total} movimentos`;
  });
  await kit.check(N[7], async () => {
    assert(won, 'a partida não terminou');
    await b.key('ArrowLeft'); await b.key('a');
    const s = await state(); eq(num(s.moves, '#moves'), total, 'moves depois de vencer');
  });
  await kit.check(N[8], async () => {
    assert(won, 'a partida não terminou');
    eq(num((await state()).best, '#best'), total, '#best depois de vencer');
    eq(Number(await b.eval(`localStorage.getItem('coleta.best')`)), total, 'localStorage coleta.best');
    await b.reload();
    eq(num((await state()).best, '#best'), total, '#best depois de recarregar');
  });
  await kit.check(N[9], async () => {
    await b.size(375, 740); await b.reload();
    const r = await b.eval(`(() => { const cells = [...document.querySelectorAll('[data-cell]')].map((e) => e.getBoundingClientRect());
      return { sw: document.documentElement.scrollWidth, right: Math.max(...cells.map((c) => c.right)), left: Math.min(...cells.map((c) => c.left)), w: cells[0]?.width, h: cells[0]?.height }; })()`);
    assert(r.sw <= 376, `largura da página ${r.sw}px em tela de 375px`);
    assert(r.left >= 0 && r.right <= 375.5, `tabuleiro de ${Math.round(r.left)} a ${Math.round(r.right)}px, fora da tela`);
    assert(Math.abs(r.w - r.h) <= 1.5, `células não quadradas (${r.w}×${r.h})`);
  });
  await kit.check(N[10], () => { assert(!b.errors.length, b.errors.slice(0, 2).join(' | ')); });
  kit.done();
})();
