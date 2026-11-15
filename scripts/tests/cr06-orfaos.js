// CR-06: ao encerrar o servidor, os CLIs filhos (e netos) não podem ficar órfãos.
// Usa um provider FALSO (script Node que cria um neto e espera). Nenhum CLI real, nenhuma cota.
const { spawn, spawnSync } = require('child_process');
const { cleanup, makeCopy, freePortNumber, sleep, checker, fs, path } = require('./_helper');
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
const killTree = (pid) => { try { if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(pid), '/T', '/F']); else process.kill(pid, 'SIGKILL'); } catch {} };
(async () => {
  const t = checker('CR-06 processos órfãos');
  const app = makeCopy();
  const pidFile = path.join(app, 'fake-pids.json');
  const fake = path.join(app, 'fake-cli.js');
  fs.writeFileSync(fake, [
    "const { spawn } = require('child_process');",
    "const g = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 120000)'], { stdio: 'ignore', detached: true });",
    `require('fs').writeFileSync(${JSON.stringify(pidFile)}, JSON.stringify({ child: process.pid, grandchild: g.pid }));`,
    'process.stdin.resume(); setTimeout(() => process.exit(0), 120000);',
  ].join('\n'));
  const pf = path.join(app, 'providers.json');
  const prov = JSON.parse(fs.readFileSync(pf, 'utf8'));
  prov.fake = { label: 'Fake', command: process.execPath, shell: false, promptVia: 'stdin', args: [fake], models: [], efforts: [] };
  fs.writeFileSync(pf, JSON.stringify(prov, null, 2));
  const port = await freePortNumber(4399);
  const host = spawn(process.execPath, [path.join(__dirname, 'cr06-host.js'), app, String(port), pidFile], { cwd: app, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = ''; host.stdout.on('data', (c) => (out += c)); host.stderr.on('data', (c) => (out += c));
  await new Promise((r) => host.on('exit', r));
  let pids = null;
  try { pids = JSON.parse(fs.readFileSync(pidFile, 'utf8')); } catch {}
  t.ok('a instância falsa foi iniciada (pids gravados)', !!pids, out.split('\n').filter((l) => l.startsWith('HOST')).join(' | '));
  if (pids) {
    await sleep(2500);
    const a = alive(pids.child), b = alive(pids.grandchild);
    t.ok('o CLI filho foi encerrado junto com o servidor', !a, a ? `pid ${pids.child} ORFÃO` : 'encerrado');
    t.ok('o processo neto DESTACADO (ex.: servidor de dev que o agente deixou rodando) foi encerrado', !b, b ? `pid ${pids.grandchild} ORFÃO` : 'encerrado');
    killTree(pids.child); killTree(pids.grandchild); // não deixa lixo do próprio teste
  }
  await cleanup(app);
  t.end();
})();
