// Gera design/prompt-template.md = cabeçalho do pedido + DNA.md completo embutido.
// Rode depois de qualquer mudança no DNA: node design/build-prompt-template.js
const fs = require('fs');
const path = require('path');
const dir = __dirname;
const tplPath = path.join(dir, 'prompt-template.md');
const MARK = '## DNA de design (obrigatório)\n';

const current = fs.readFileSync(tplPath, 'utf8').replace(/\r\n/g, '\n'); // o arquivo pode estar com CRLF (git no Windows)
const cut = current.indexOf(MARK);
if (cut < 0) throw new Error('Marcador do DNA não encontrado em prompt-template.md');
const head = current.slice(0, cut);

let dna = fs.readFileSync(path.join(dir, 'DNA.md'), 'utf8').replace(/\r\n/g, '\n');
dna = dna
  .replace(/^# DNA de design\n/, '')
  .replace(/^## /gm, '### ')
  .replace(/^### (\d\.\d+ )/gm, '#### $1')
  // o template é colado numa conversa nova: nada de caminhos de arquivo locais
  .replace(/\(`design\/monocromo\.html` e o próprio app em `public\/`\)/, '(os tokens completos estão na seção 4 abaixo)')
  .replace(/\(`design\/monocromo\.html`\)/, '(os tokens completos estão na seção 4 abaixo)');

const out = head + MARK + dna.trimEnd() + '\n';
const leftovers = out.match(/`[\w./-]+\.(html|js|css)`/g);
if (leftovers) throw new Error('Caminhos locais no template: ' + leftovers.join(', '));
fs.writeFileSync(tplPath, out);
console.log(`prompt-template.md gerado (${out.split('\n').length} linhas)`);
