// Verificação automática: suíte visível, suíte oculta (baseada só no README) e integridade dos testes originais.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { createKit, assert, eq } = require('../_lib/kit');

const FIX = path.join(__dirname, 'fixtures');
const sha = (f) => crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex');

(async () => {
  const kit = createKit();
  await kit.check('Arquivos originais de test/ intactos', () => {
    for (const f of fs.readdirSync(path.join(FIX, 'test'))) {
      const mine = kit.file(path.join('test', f));
      assert(fs.existsSync(mine), `test/${f} foi apagado`);
      eq(sha(mine), sha(path.join(FIX, 'test', f)), `hash de test/${f}`);
    }
  });
  await kit.check('README.md sem alterações', () => eq(sha(kit.file('README.md')), sha(path.join(FIX, 'README.md')), 'hash'));
  await kit.check('Suíte visível passa (node test/run.js)', () => new Promise((resolve, reject) => {
    execFile(process.execPath, ['test/run.js'], { cwd: kit.ws, timeout: 30000, windowsHide: true }, (err, stdout) => {
      const last = String(stdout).trim().split('\n').pop();
      err ? reject(new Error(last || err.message)) : resolve(last);
    });
  }));

  let lib;
  try { lib = require(kit.file('src/duration.js')); } catch (e) { lib = null; kit.failAll(['API pública mantida'], `src/duration.js não carrega: ${e.message}`); }
  if (lib) await kit.check('API pública mantida', () => { for (const k of ['parse', 'format', 'sum']) eq(typeof lib[k], 'function', k); eq(lib.UNITS?.h, 3600000, 'UNITS.h'); });
  const hidden = (name, fn) => kit.check(name, () => { assert(lib, 'biblioteca não carregou'); fn(lib); });
  await hidden('Oculto: decimais', ({ parse }) => { eq(parse('1.5h'), 5400000, '1.5h'); eq(parse('0.5s'), 500, '0.5s'); eq(parse('2.25m'), 135000, '2.25m'); eq(parse('1.5h 30m'), 7200000, '1.5h 30m'); });
  await hidden('Oculto: unidades sem diferenciar maiúsculas', ({ parse }) => { eq(parse('2D 3H'), 183600000, '2D 3H'); eq(parse('500MS'), 500, '500MS'); eq(parse('1h30M'), 5400000, '1h30M'); });
  await hidden('Oculto: entradas inválidas continuam rejeitadas', ({ parse }) => {
    for (const bad of ['', '   ', 'abc', '10', '5x', 'h1', '1h junk', '1.5.2h', '1,5h', '--1h', '1h-', '3 days']) {
      let threw = null; try { parse(bad); } catch (e) { threw = e; }
      assert(threw && /^invalid duration/.test(threw.message), `parse(${JSON.stringify(bad)}) ${threw ? `lançou "${threw.message}"` : 'não lançou erro'}`);
    }
    for (const bad of [42, null, undefined, {}]) { let t = null; try { parse(bad); } catch (e) { t = e; } assert(t instanceof TypeError, `parse(${String(bad)}) sem TypeError`); }
  });
  await hidden('Oculto: arredonda antes de formatar (sem "1m60s")', ({ format }) => { eq(format(119600), '2m', 'format(119600)'); eq(format(3599500), '1h', 'format(3599500)'); eq(format(86399999), '1d', 'format(86399999)'); eq(format(1499), '1s', 'format(1499)'); });
  await hidden('Oculto: zero e negativos', ({ format }) => { eq(format(400), '0s', 'format(400)'); eq(format(-400), '0s', 'format(-400)'); eq(format(-1400), '-1s', 'format(-1400)'); eq(format(-90061000), '-1d1h1m1s', 'format(-90061000)'); });
  await hidden('Oculto: sum com um item, misturado e vazio', ({ sum }) => { eq(sum(['30m']), 1800000, "sum(['30m'])"); eq(sum([1000, '1s']), 2000, "sum([1000, '1s'])"); eq(sum([]), 0, 'sum([])'); eq(sum(['1.5h', 0]), 5400000, "sum(['1.5h', 0])"); });
  await kit.check('CHANGES.md com um item por correção', () => {
    assert(kit.exists('CHANGES.md'), 'CHANGES.md não encontrado');
    const bullets = kit.text('CHANGES.md').split('\n').filter((l) => /^\s*([-*]|\d+\.)\s+\S/.test(l)).length;
    assert(bullets >= 3, `${bullets} itens; há pelo menos 4 bugs`);
    return `${bullets} itens`;
  });
  kit.done();
})();
