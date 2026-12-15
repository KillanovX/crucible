// FT-33: OpenCode CLI (`opencode run`) não usa flag inválida `--archived`, separa `-f <arquivo>` da mensagem posicional
// com `--format json` (evitando que o parser `[array]` do yargs engula a mensagem como arquivo), usa `--pure` no modo
// Só o modelo e continua turnos seguintes com `--session` + `-f turno-2.md`.
const { api, waitFor, cleanup, makeCopy, startServer, stopServer, checker, fs, path } = require('./_helper');

(async () => {
  const t = checker('FT-33: argumentos do OpenCode CLI (sem --archived, -f separado da mensagem)');
  const app = makeCopy();
  let s;
  try {
    const argvLog = path.join(app, 'opencode-argv.jsonl');
    const fakeOpencode = path.join(app, 'fake-opencode.js');
    fs.writeFileSync(fakeOpencode, `
const fs = require('fs');
const args = process.argv.slice(2);
if (args.includes('--version')) { console.log('1.18.17'); process.exit(0); }
if (args[0] === 'stats' || args[0] === 'models') { process.exit(0); }
fs.appendFileSync(${JSON.stringify(argvLog)}, JSON.stringify(args) + '\\n');

// Simula a validação estrita do yargs do opencode run 1.18.17:
// - rejeita --archived (flag inexistente)
// - trata -f/--file como [array], engolindo argumentos posicionais subsequentes até a próxima flag
if (args[0] !== 'run' || args.includes('--archived')) {
  console.error('opencode run [message..]');
  process.exit(1);
}
const files = [];
const messages = [];
const valueFlags = new Set(['--model', '-m', '--format', '--session', '-s', '--agent', '--variant', '--title', '--dir', '--log-level', '--command', '--attach', '--password', '-p', '--username', '-u', '--port']);
const boolFlags = new Set(['--auto', '--pure', '--thinking', '--print-logs', '-c', '--continue', '--fork', '--share', '-i', '--interactive']);
for (let i = 1; i < args.length; i++) {
  const a = args[i];
  if (a === '-f' || a === '--file') {
    while (i + 1 < args.length && !args[i + 1].startsWith('-')) files.push(args[++i]);
  } else if (valueFlags.has(a)) {
    i++;
  } else if (boolFlags.has(a)) {
    // boolean
  } else if (a.startsWith('-')) {
    console.error('Unknown argument: ' + a);
    process.exit(1);
  } else {
    messages.push(a);
  }
}
if (!messages.length) {
  console.error('Missing positional message (provavelmente engolida por -f)');
  process.exit(1);
}
for (const f of files) {
  if (!fs.existsSync(f)) {
    console.error('File not found: ' + f);
    process.exit(1);
  }
}
const turnIdx = args.includes('--session') ? 2 : 1;
console.log(JSON.stringify({ type: 'step_start', sessionID: 'ses_oc_1' }));
console.log(JSON.stringify({ type: 'text', sessionID: 'ses_oc_1', part: { text: 'ok turno ' + turnIdx } }));
console.log(JSON.stringify({ type: 'step_finish', sessionID: 'ses_oc_1', part: { cost: 0.001, tokens: { input: 50, output: 10, cache: { read: 0, write: 0 } } } }));
process.exit(0);
`);

    const pf = path.join(app, 'providers.json');
    const provs = JSON.parse(fs.readFileSync(pf, 'utf8'));
    provs.opencode.command = process.execPath;
    provs.opencode.shell = false;
    provs.opencode.args = [fakeOpencode, ...provs.opencode.args];
    fs.writeFileSync(pf, JSON.stringify(provs, null, 2));

    s = await startServer(app);
    const cr = await api('POST', '/api/runs', {
      prompt: 'Crie um jogo Block Breakers em HTML',
      followUps: ['Adicione placar de recorde'],
      instances: [
        { provider: 'opencode', model: 'opencode/deepseek-v4.1-flash-free', effort: '', mode: 'pure', skills: [], options: { thinking: true } },
      ],
      settings: { permissions: 'full', timeoutMin: 2, schedule: 'parallel', maxParallel: 2, repeats: 1, measureQuota: false },
    });
    t.ok('POST /api/runs cria benchmark no OpenCode com 2 turnos', cr.status === 200, JSON.stringify(cr.data).slice(0, 200));

    const run = await waitFor(async () => {
      const r = (await api('GET', `/api/runs/${cr.data.id}`)).data;
      return r?.finishedAt && r;
    }, 20000);
    const inst = run?.instances?.[0];
    const logTxt = (await api('GET', `/api/runs/${cr.data.id}/${inst?.id}/log`)).data || '';
    t.ok('instância OpenCode concluiu os 2 turnos sem erro', inst?.status === 'done' && inst?.sessionId === 'ses_oc_1', `${inst?.status} | ${String(logTxt).slice(0, 400)}`);

    const calls = fs.readFileSync(argvLog, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    t.ok('OpenCode foi chamado 2 vezes (turno 1 e turno 2)', calls.length === 2, String(calls.length));
    const [t1, t2] = calls;
    t.ok('turno 1 não passa --archived', !t1.includes('--archived'), JSON.stringify(t1));
    t.ok('turno 1 passa --pure no modo pure, --auto em full e --thinking',
      t1.includes('--pure') && t1.includes('--auto') && t1.includes('--thinking'), JSON.stringify(t1));
    t.ok('turno 1 coloca --format json entre -f <prompt.md> e a mensagem posicional',
      t1.indexOf('-f') > 0 && t1.indexOf('--format') > t1.indexOf('-f') + 1 && t1[t1.length - 1].includes('prompt.md'),
      JSON.stringify(t1));
    t.ok('turno 2 retoma com --session ses_oc_1 e anexa turno-2.md antes de --format json',
      t2.includes('--session') && t2[t2.indexOf('--session') + 1] === 'ses_oc_1'
      && t2.includes('-f') && /turno-2\.md$/.test(t2[t2.indexOf('-f') + 1])
      && t2.indexOf('--format') > t2.indexOf('-f') + 1,
      JSON.stringify(t2));
  } finally {
    if (s) await stopServer(s);
    await cleanup(app);
  }
  t.end();
})();
