// Uso interno: grava uma amostra real da saída de um CLI para o teste ft16 (não é um teste; o run-all ignora arquivos com "_").
//
//   node scripts/tests/_capturar-amostra.js <arquivo .raw.log> <provider> [--versao 1.2.3]
//
// O .raw.log é a saída bruta de uma instância (pasta logs/ do benchmark). Rode um benchmark curto no app com o CLI desejado e
// aponte para o log dela. A versão vem do run.json vizinho (cliVersion da instância) ou de --versao.
// Antes de gravar, a amostra é ANONIMIZADA (o repositório é público): pasta do usuário vira "~", o nome do usuário vira "usuario",
// e textos longos (conteúdo de arquivos gerados) são encurtados. Depois, atualiza testedVersion no providers.json se a versão for
// mais nova. Confira o .jsonl gerado antes de commitar.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { summarize, readLines, DIR, REPO } = require('./_amostras');
const { parseVersion, compareVersions } = require(path.join(REPO, 'lib', 'versions.js'));

const [rawFile, provider, ...rest] = process.argv.slice(2);
if (!rawFile || !provider) { console.error('Uso: node scripts/tests/_capturar-amostra.js <arquivo .raw.log> <provider> [--versao x.y.z]'); process.exit(2); }
const providersFile = path.join(REPO, 'providers.json');
const prov = JSON.parse(fs.readFileSync(providersFile, 'utf8'))[provider];
if (!prov) { console.error(`provider desconhecido: ${provider}`); process.exit(2); }

// Versão: --versao, ou o cliVersion da instância no run.json (logs/<instância>.raw.log > ../run.json).
let version = rest[rest.indexOf('--versao') + 1] && rest.includes('--versao') ? rest[rest.indexOf('--versao') + 1] : null;
let instInfo = null;
if (!version) {
  const runJson = path.join(path.dirname(path.dirname(path.resolve(rawFile))), 'run.json');
  const instId = path.basename(rawFile).replace(/\.raw\.log$/, '');
  if (fs.existsSync(runJson)) instInfo = JSON.parse(fs.readFileSync(runJson, 'utf8')).instances.find((i) => i.id === instId) || null;
  version = instInfo?.cliVersion || null;
}
if (!parseVersion(version)) { console.error('Não achei a versão do CLI; use --versao x.y.z'); process.exit(2); }
version = parseVersion(version).join('.');

// Anonimização: as formas do caminho da pasta do usuário que aparecem em JSON (\\ escapado, \ e /) e o nome do usuário.
const home = os.homedir();
const user = os.userInfo().username;
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const homeForms = [home.replace(/\\/g, '\\\\'), home, home.replace(/\\/g, '/')];
const anonymize = (s) => {
  for (const h of homeForms) s = s.replace(new RegExp(esc(h), 'gi'), '~');
  return user.length >= 3 ? s.replace(new RegExp(esc(user), 'gi'), 'usuario') : s;
};
const MAX = 400;
const shorten = (v) => (typeof v === 'string' ? (v.length > MAX ? v.slice(0, MAX) + '…[encurtado]' : v)
  : Array.isArray(v) ? v.map(shorten) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, shorten(x)])) : v);
const lines = readLines(rawFile).map((l) => { try { return JSON.stringify(shorten(JSON.parse(anonymize(l)))); } catch { return anonymize(l).slice(0, MAX); } });

const emails = lines.join('\n').match(/[\w.+-]+@[\w-]+\.[\w.]+/g);
if (emails) console.warn(`ATENÇÃO: a amostra tem o que parece e-mail (${[...new Set(emails)].slice(0, 3).join(', ')}). Remova antes de commitar.`);

const expect = summarize(prov.parser, lines);
if (!expect.session || !expect.usage || !(expect.usage.input > 0) || !(expect.usage.output > 0)) {
  console.error('O parser não extraiu sessão e tokens desta saída. Isso é justamente o que o teste pega: corrija o parser antes de gravar.');
  console.error(JSON.stringify(expect, null, 2));
  process.exit(1);
}
if (instInfo && (instInfo.tokensIn != null)) {
  const same = instInfo.tokensIn === expect.usage.input + (expect.usage.cacheRead || 0) + (expect.usage.cacheWrite5m || 0) + (expect.usage.cacheWrite1h || 0)
    || instInfo.tokensIn === expect.usage.input;
  if (!same) console.warn(`Aviso: tokens de entrada no run.json (${instInfo.tokensIn}) diferem do que o parser extraiu (${JSON.stringify(expect.usage)}). Confira.`);
}

fs.mkdirSync(DIR, { recursive: true });
const base = `${provider}-${version}`;
fs.writeFileSync(path.join(DIR, `${base}.jsonl`), lines.join('\n') + '\n');
fs.writeFileSync(path.join(DIR, `${base}.json`), JSON.stringify({ provider, parser: prov.parser, cliVersion: version, capturedAt: new Date().toISOString().slice(0, 10), expect }, null, 2) + '\n');
console.log(`Gravado: scripts/tests/amostras/${base}.jsonl (${lines.length} linhas) e .json`);
console.log(JSON.stringify(expect));

// testedVersion no providers.json: edição de texto pontual (o arquivo não é reescrito inteiro, para não mexer na formatação).
if (compareVersions(version, prov.testedVersion) === 1 || !prov.testedVersion) {
  let s = fs.readFileSync(providersFile, 'utf8');
  const nl = s.includes('\r\n') ? '\r\n' : '\n';
  const blockStart = s.search(new RegExp(`\\n  "${esc(provider)}": \\{`));
  const labelRe = /(\n    "label": [^\n]*\n)/;
  const head = s.slice(0, blockStart), body = s.slice(blockStart);
  const next = prov.testedVersion
    ? body.replace(/\n    "testedVersion": "[^"]*",/, `\n    "testedVersion": "${version}",`)
    : body.replace(labelRe, (m) => `${m.replace(/\r?\n$/, '')}${nl}    "testedVersion": "${version}",${nl}`);
  if (next === body) console.warn('Não consegui atualizar testedVersion no providers.json; faça à mão.');
  else { fs.writeFileSync(providersFile, head + next); console.log(`providers.json: ${provider}.testedVersion = ${version}`); }
}
