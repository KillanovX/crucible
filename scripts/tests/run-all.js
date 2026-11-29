// Roda todos os testes de scripts/tests (um por vez) e mostra um resumo. Nenhum teste gasta cota: usam cópias do app nas portas >= 4399.
//   node scripts/tests/run-all.js                 todos
//   node scripts/tests/run-all.js ft cr02         só os arquivos cujo nome contém um dos termos
//   node scripts/tests/run-all.js --sem-navegador pula os testes que abrem Edge/Chrome headless
//   --verbose                                     mostra a saída completa de cada teste
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const noBrowser = args.includes('--sem-navegador');
const verbose = args.includes('--verbose');
const terms = args.filter((a) => !a.startsWith('--'));
const dir = __dirname;
const files = fs.readdirSync(dir)
  .filter((f) => f.endsWith('.js') && !f.startsWith('_') && f !== path.basename(__filename))
  .filter((f) => !terms.length || terms.some((t) => f.includes(t)))
  // Auxiliares de outro teste (processo hospedeiro, preload): não rodam sozinhos.
  .filter((f) => !/não rode direto|^\/\/ Uso interno/m.test(fs.readFileSync(path.join(dir, f), 'utf8').split('\n').slice(0, 3).join('\n')))
  .filter((f) => !noBrowser || !fs.readFileSync(path.join(dir, f), 'utf8').includes("require('./_browser')"))
  .sort();

const runOne = (f) => new Promise((resolve) => {
  const t0 = Date.now();
  // CRUCIBLE_STARTUP_QUOTA=0: nenhuma leitura de cota no início do servidor (chamaria os CLIs reais). O _helper também define.
  const child = spawn(process.execPath, [path.join(dir, f)], { cwd: path.resolve(dir, '..', '..'), env: { ...process.env, CRUCIBLE_STARTUP_QUOTA: '0' } });
  let out = '';
  child.stdout.on('data', (c) => (out += c));
  child.stderr.on('data', (c) => (out += c));
  const timer = setTimeout(() => { out += '\nFALHOU  tempo limite de 6 min do teste'; child.kill(); }, 6 * 60000);
  child.on('close', (code) => {
    clearTimeout(timer);
    const passed = (out.match(/^PASSOU/gm) || []).length, failed = (out.match(/^FALHOU/gm) || []).length;
    resolve({ f, code, passed, failed, ms: Date.now() - t0, out });
  });
});

(async () => {
  if (!files.length) { console.log('Nenhum teste encontrado com esse filtro.'); process.exitCode = 1; return; }
  console.log(`${files.length} arquivos de teste${noBrowser ? ', sem os de navegador' : ''}\n`);
  const results = [];
  for (const f of files) {
    const r = await runOne(f);
    results.push(r);
    const ok = r.code === 0 && r.failed === 0;
    console.log(`${ok ? 'PASSOU' : 'FALHOU'}  ${f}  ${r.passed} ok${r.failed ? `, ${r.failed} falha(s)` : ''}  ${(r.ms / 1000).toFixed(1)}s`);
    if (verbose || !ok) console.log(r.out.split('\n').filter((l) => verbose || /^FALHOU|Error|erro/i.test(l)).map((l) => `    ${l}`).join('\n'));
  }
  const bad = results.filter((r) => r.code !== 0 || r.failed);
  const total = results.reduce((a, r) => a + r.passed, 0);
  console.log(`\n${bad.length ? `RESULTADO: ${bad.length} de ${results.length} arquivos com falha` : `RESULTADO: tudo passou (${total} checagens em ${results.length} arquivos)`}`);
  process.exitCode = bad.length ? 1 : 0;
})();
