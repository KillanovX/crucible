// CR-06 (revisão R1): no encerramento, cada processo recebe UM taskkill (o handler de exit não repete o do shutdown).
// Usa provider FALSO. Registra as chamadas a taskkill com um --require no processo hospedeiro (cr06-host.js).
// Fora do Windows o encerramento usa kill(-pid) (SIGTERM e depois SIGKILL no cancelamento): não é exercitado aqui.
const { spawn, spawnSync } = require('child_process');
const { cleanup, makeCopy, freePortNumber, sleep, checker, fs, path } = require('./_helper');
const killTree = (pid) => { try { if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(pid), '/T', '/F']); else process.kill(pid, 'SIGKILL'); } catch {} };
(async () => {
  const t = checker('CR-06 R1: um taskkill por processo');
  if (process.platform !== 'win32') { console.log('PULADO: só faz sentido no Windows'); return; }
  const app = makeCopy();
  const pidFile = path.join(app, 'fake-pids.json'); const log = path.join(app, 'kill.log');
  const fake = path.join(app, 'fake-cli.js');
  fs.writeFileSync(fake, [
    "const { spawn } = require('child_process');",
    "const g = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 120000)'], { stdio: 'ignore', detached: true });",
    `require('fs').writeFileSync(${JSON.stringify(pidFile)}, JSON.stringify({ child: process.pid, grandchild: g.pid }));`,
    'process.stdin.resume(); setTimeout(() => process.exit(0), 120000);',
  ].join('\n'));
  const pf = path.join(app, 'providers.json'); const prov = JSON.parse(fs.readFileSync(pf, 'utf8'));
  prov.fake = { label: 'Fake', command: process.execPath, shell: false, promptVia: 'stdin', args: [fake], models: [], efforts: [] };
  fs.writeFileSync(pf, JSON.stringify(prov));
  const port = await freePortNumber(4399);
  const host = spawn(process.execPath, ['--require', path.join(__dirname, 'cr06-preload-conta-taskkill.js'), path.join(__dirname, 'cr06-host.js'), app, String(port), pidFile],
    { cwd: app, env: { ...process.env, MM_KILL_LOG: log, PREVIEW_PORT: String(port + 9) }, stdio: 'ignore' });
  await new Promise((r) => host.on('exit', r));
  let pids = null; try { pids = JSON.parse(fs.readFileSync(pidFile, 'utf8')); } catch {}
  t.ok('a instância falsa foi iniciada', !!pids);
  const lines = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\n').filter(Boolean) : [];
  const count = (pid) => lines.filter((l) => l.split(' ')[1] === String(pid)).length;
  if (pids) {
    t.ok('o CLI filho recebeu exatamente 1 taskkill', count(pids.child) === 1, `${count(pids.child)} chamada(s) para o pid ${pids.child}`);
    killTree(pids.child); killTree(pids.grandchild);
  }
  await sleep(200); await cleanup(app);
  t.end();
})();
