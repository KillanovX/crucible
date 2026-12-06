// FT-16: parsers contra saídas REAIS dos CLIs (scripts/tests/amostras/, gravadas com _capturar-amostra.js) e o aviso de versão
// não testada (lib/versions.js). Pega duas coisas que o ft04 (linhas escritas à mão) não pega: uma mudança no parser que quebra
// uma saída real já conhecida, e o providers.json dizendo que uma versão foi testada sem ter a amostra dela. Não sobe servidor.
const { checker, fs, path } = require('./_helper');
const { summarize, readLines, listSamples, REPO } = require('./_amostras');
const { parseVersion, compareVersions, untestedVersionNote } = require(path.join(REPO, 'lib', 'versions.js'));

const t = checker('FT-16: amostras reais dos CLIs e versão testada');
const providers = JSON.parse(fs.readFileSync(path.join(REPO, 'providers.json'), 'utf8'));
const samples = listSamples();
t.ok('existe ao menos uma amostra', samples.length > 0, `${samples.length}`);

for (const s of samples) {
  const name = `${s.provider} ${s.cliVersion}`;
  t.ok(`${name}: arquivo .jsonl existe`, fs.existsSync(s.file));
  if (!fs.existsSync(s.file)) continue;
  t.ok(`${name}: parser do providers.json é o da amostra`, providers[s.provider]?.parser === s.parser, `${providers[s.provider]?.parser} x ${s.parser}`);
  let got;
  try { got = summarize(s.parser, readLines(s.file)); } catch (e) { t.ok(`${name}: parser roda sem erro`, false, e.message); continue; }
  t.ok(`${name}: sessão capturada`, !!got.session);
  t.ok(`${name}: tokens de entrada e saída > 0`, got.usage?.input > 0 && got.usage?.output > 0, JSON.stringify(got.usage));
  t.ok(`${name}: turnos informados`, got.turns >= 1, String(got.turns));
  t.ok(`${name}: igual ao gabarito gravado`, JSON.stringify(got) === JSON.stringify(s.expect), `veio ${JSON.stringify(got)}`);
  const text = fs.readFileSync(s.file, 'utf8');
  t.ok(`${name}: anonimizada (sem C:\\Users\\<nome> nem /home/<nome>)`, !/[A-Za-z]:\\\\?Users\\\\?(?!usuario)[A-Za-z]|\/(home|Users)\/(?!usuario)[a-z]/i.test(text));
}

// testedVersion: só pode apontar para uma amostra que existe, e deve ser a mais nova de cada provider.
for (const [key, p] of Object.entries(providers)) {
  const mine = samples.filter((s) => s.provider === key);
  if (!p.testedVersion) { t.ok(`${key}: sem testedVersion, sem amostra`, !mine.length, mine.map((s) => s.cliVersion).join(', ')); continue; }
  const newest = mine.map((s) => s.cliVersion).sort((a, b) => compareVersions(a, b)).pop();
  t.ok(`${key}: testedVersion ${p.testedVersion} é a amostra mais nova`, newest === p.testedVersion, `amostras: ${mine.map((s) => s.cliVersion).join(', ') || 'nenhuma'}`);
}

// lib/versions.js
t.ok('parseVersion "2.1.3 (Claude Code)"', JSON.stringify(parseVersion('2.1.3 (Claude Code)')) === '[2,1,3]');
t.ok('parseVersion "codex-cli 0.9"', JSON.stringify(parseVersion('codex-cli 0.9')) === '[0,9,0]');
t.ok('parseVersion sem número', parseVersion('desconhecida') === null);
t.ok('compareVersions 1.10.0 > 1.9.9', compareVersions('1.10.0', '1.9.9') === 1);
t.ok('compareVersions igual', compareVersions('v1.5.19', '1.5.19') === 0);
t.ok('aviso quando instalada é mais nova', /1\.6\.0 é mais nova que a última testada \(1\.5\.19\)/.test(untestedVersionNote({ testedVersion: '1.5.19' }, 'agy 1.6.0')));
t.ok('sem aviso na mesma versão, em versão antiga ou sem testedVersion',
  !untestedVersionNote({ testedVersion: '1.5.19' }, '1.5.19') && !untestedVersionNote({ testedVersion: '1.5.19' }, '1.4.0') && !untestedVersionNote({}, '9.0.0'));

t.end();
