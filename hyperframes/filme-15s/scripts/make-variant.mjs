// Gera uma variante do filme em .variants/<nome>/, sem tocar no master.
// Uso: node scripts/make-variant.mjs <claro-16x9|escuro-9x16|claro-9x16>
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VARIANTS = {
  'claro-16x9': { theme: 'light', format: '16x9' },
  'escuro-9x16': { theme: 'dark', format: '9x16' },
  'claro-9x16': { theme: 'light', format: '9x16' },
};
const name = process.argv[2];
const v = VARIANTS[name];
if (!v) {
  console.error('Variante desconhecida. Use: ' + Object.keys(VARIANTS).join(', '));
  process.exit(1);
}

const dir = path.join(ROOT, '.variants', name);
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });
for (const item of ['assets', 'index.html', 'hyperframes.json', 'meta.json', 'package.json']) {
  fs.cpSync(path.join(ROOT, item), path.join(dir, item), { recursive: true });
}
fs.writeFileSync(path.join(dir, 'assets/config.js'), `window.FILM = ${JSON.stringify(v)};\n`);

if (v.format === '9x16') {
  const file = path.join(dir, 'index.html');
  const html = fs.readFileSync(file, 'utf8')
    .replace('width=1920, height=1080', 'width=1080, height=1920')
    .replace('data-width="1920" data-height="1080"', 'data-width="1080" data-height="1920"');
  fs.writeFileSync(file, html);
  const css = path.join(dir, 'assets/film.css');
  fs.writeFileSync(css, fs.readFileSync(css, 'utf8').replace('html, body { width: 1920px; height: 1080px;', 'html, body { width: 1080px; height: 1920px;'));
}
console.log(dir);
