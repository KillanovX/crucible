// CR-05: roda cada prompts/*/verify.js numa pasta vazia com o ambiente completo e com o ambiente mínimo do servidor
// e compara o resultado (passou/total). Garante que a lista de variáveis permitidas não quebra nenhum verificador.
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const root = path.resolve(__dirname, '..', '..');
const src = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
const list = src.match(/VERIFY_ENV_ALLOW = new Set\(\[([\s\S]*?)\]\);/)[1].match(/'[^']+'/g).map((x) => x.slice(1, -1));
const minimal = {};
for (const [k, v] of Object.entries(process.env)) if (list.includes(k.toUpperCase())) minimal[k] = v;
minimal.FORCE_COLOR = '0'; minimal.NO_COLOR = '1';
const summary = (env, script) => {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-vws-')); const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-vcwd-'));
  const r = spawnSync(process.execPath, [script, ws], { cwd, env, encoding: 'utf8', timeout: 120000, windowsHide: true });
  fs.rmSync(ws, { recursive: true, force: true }); fs.rmSync(cwd, { recursive: true, force: true });
  const line = String(r.stdout).split(/\r?\n/).reverse().find((l) => l.startsWith('{'));
  try { const j = JSON.parse(line); return `${j.checks.filter((c) => c.ok).length}/${j.checks.length}`; } catch { return 'sem resultado: ' + String(r.stderr).trim().split('\n').pop().slice(0, 80); }
};
let bad = 0;
for (const d of fs.readdirSync(path.join(root, 'prompts')).sort()) {
  const script = path.join(root, 'prompts', d, 'verify.js');
  if (!fs.existsSync(script)) continue;
  const a = summary(process.env, script), b = summary(minimal, script);
  const same = a === b; if (!same) bad++;
  console.log(`${same ? 'PASSOU ' : 'FALHOU '} ${d}: ambiente completo ${a} | ambiente mínimo ${b}`);
}
console.log(bad ? `RESULTADO: ${bad} divergência(s)` : 'RESULTADO: tudo igual');
process.exitCode = bad ? 1 : 0;
