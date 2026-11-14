// Setup de um worktree novo do Orca: traz do checkout principal os dados locais
// que o git não versiona (data/, cloudflare/wrangler.toml). Sem dependências.
// runs/ e shares/ NÃO são copiados: cada worktree começa com benchmarks próprios.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const here = process.cwd();
const list = execFileSync('git', ['worktree', 'list', '--porcelain'], { cwd: here, encoding: 'utf8' });
const main = list.split(/\r?\n/).find(l => l.startsWith('worktree '))?.slice(9).trim();
if (!main || path.resolve(main) === path.resolve(here)) {
  console.log('Este é o checkout principal, nada a copiar.');
  process.exit(0);
}

for (const rel of ['data', path.join('cloudflare', 'wrangler.toml')]) {
  const from = path.join(main, rel), to = path.join(here, rel);
  if (!fs.existsSync(from)) continue;
  if (fs.existsSync(to)) { console.log('já existe:', rel); continue; }
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.cpSync(from, to, { recursive: true });
  console.log('copiado:', rel);
}

// Cada worktree sobe o servidor em uma porta própria (PORT já é lida pelo server.js).
let h = 0; for (const c of here) h = (h * 31 + c.charCodeAt(0)) >>> 0;
console.log(`Sugestão de porta para este worktree: PORT=${4400 + (h % 500)} node server.js`);
