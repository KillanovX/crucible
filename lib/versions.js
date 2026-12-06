// Versões dos CLIs. `--version` devolve textos variados ("2.1.3 (Claude Code)", "codex-cli 0.9.1", "1.5.19"); só o primeiro
// número com pontos interessa. testedVersion (providers.json) = versão do CLI da amostra gravada em scripts/tests/amostras/.
const parseVersion = (s) => {
  const m = String(s ?? '').match(/(\d+)\.(\d+)(?:\.(\d+))?/);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3] || 0)] : null;
};
// -1, 0 ou 1; null se alguma das duas não tiver número de versão.
function compareVersions(a, b) {
  const x = parseVersion(a), y = parseVersion(b);
  if (!x || !y) return null;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
  return 0;
}
// Texto do aviso quando o CLI instalado é mais novo que o da última amostra testada; '' quando não há o que avisar.
function untestedVersionNote(provider, installed) {
  const tested = provider?.testedVersion;
  if (!tested || compareVersions(installed, tested) !== 1) return '';
  return `Versão instalada ${parseVersion(installed).join('.')} é mais nova que a última testada (${tested}). Se o formato da saída mudou, tokens, custo ou sessão podem sair errados.`;
}
module.exports = { parseVersion, compareVersions, untestedVersionNote };
