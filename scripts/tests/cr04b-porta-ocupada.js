// CR-04 (revisão R1): com a porta ocupada, o 2º servidor deve sair com código != 0 e NÃO pode mexer nos run.json
// do servidor que já roda (marcar "interrupted" só depois do listen bem-sucedido).
const { spawn } = require('child_process');
const { cleanup, makeCopy, sleep, startServer, stopServer, makeRun, api, checker, state, fs, path } = require('./_helper');
(async () => {
  const t = checker('CR-04 R1: porta ocupada');
  const app = makeCopy();
  const a = await startServer(app); // servidor "que já roda"
  // Só depois de A subir existe um benchmark em andamento (A é quem o gerencia).
  makeRun(app, 'run-live', { instances: [{ id: 'i1', status: 'running', provider: 'fake', mode: 'pure', skills: [] }] });
  const file = path.join(app, 'runs', 'run-live', 'run.json');
  const before = fs.readFileSync(file, 'utf8');
  const b = spawn(process.execPath, [path.join(app, 'server.js')], { cwd: app, env: { ...process.env, PORT: String(state.port), PREVIEW_PORT: String(state.port + 7) } });
  let out = ''; let code = null; b.stdout.on('data', (c) => (out += c)); b.stderr.on('data', (c) => (out += c)); b.on('exit', (c) => (code = c ?? -1));
  for (let i = 0; i < 40 && code === null; i++) await sleep(100);
  const exited = code !== null;
  t.ok('o 2º servidor encerra sozinho', exited, exited ? `saiu com código ${code}` : 'continua VIVO sem servir nada');
  t.ok('e sai com código diferente de 0', exited && code !== 0, `código ${code}`);
  t.ok('o run.json do benchmark em andamento do 1º servidor NÃO foi alterado', fs.readFileSync(file, 'utf8') === before, JSON.parse(fs.readFileSync(file, 'utf8')).instances[0].status);
  t.ok('a mensagem diz que a porta está ocupada', /EADDRINUSE|ocupad/i.test(out), out.trim().split('\n').slice(-2).join(' / ').slice(0, 160));
  if (!exited) b.kill();
  try {
    // No início normal (porta livre) a marcação continua acontecendo: reinício com benchmark "running" vira interrupted.
    await stopServer(a);
    const c = await startServer(app);
    const st = (await api('GET', '/api/runs/run-live')).data?.instances?.[0]?.status;
    t.ok('com a porta livre, a marcação "interrupted" continua funcionando no início', st === 'interrupted', `status ${st}`);
    await stopServer(c);
  } finally { await stopServer(a); await cleanup(app); }
  t.end();
})();
