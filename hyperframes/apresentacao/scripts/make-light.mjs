// Gera a versão clara do vídeo em ../apresentacao-claro: copia este projeto e troca cada cor do tema escuro pela
// equivalente do tema claro do DNA (fundo branco, detalhes em preto). A animação, o texto e os tempos ficam idênticos.
// As mini landing pages dos cards (cores #4F46E5, #0B1220...) não mudam: são a saída dos modelos, não a interface.
// Uso: node scripts/make-light.mjs   (depois: cd ../apresentacao-claro && npx hyperframes render)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DST = path.resolve(SRC, '..', 'apresentacao-claro');
const SKIP = new Set(['.hyperframes', 'node_modules', 'renders', 'snapshots']);

// Tokens escuros > claros (DNA, seção 4)
const HEX = {
  '#08080a': '#ffffff', // fundo do vídeo
  '#0a0a0a': '#ffffff', // --bg / texto sobre botão primário
  '#0c0c0c': '#f7f7f7', // barra da janela
  '#0f0f0f': '#ffffff', // --surface
  '#131313': '#f7f7f7', // cabeçalho de tabela
  '#141414': '#f2f2f2',
  '#161616': '#f2f2f2', // trilho da linha do tempo
  '#171717': '#ffffff', // menus (elevated)
  '#1a1a1a': '#f2f2f2', // --field
  '#1c1c1c': '#f2f2f2', // --primary-subtle
  '#262626': '#e6e6e6', // --border
  '#2a2a2a': '#e6e6e6',
  '#333333': '#d4d4d4',
  '#525252': '#8c8c8c',
  '#5c5c5c': '#8c8c8c', // categoria leitura
  '#666666': '#8c8c8c', // --border-strong
  '#858585': '#6b6b6b', // --text-muted
  '#8c8c8c': '#474747',
  '#9a9a9a': '#b3b3b3', // categoria shell
  '#a3a3a3': '#474747', // --text-secondary
  '#cfcfcf': '#333333', // botão primário pressionado
  '#ededed': '#111111', // --text / --primary
  '#3dd68c': '#17784c', // --success
};
const RGBA = [
  [/rgba\(8, 8, 10, ([\d.]+)\)/g, (_, a) => `rgba(255, 255, 255, ${a})`],
  [/rgba\(255, 255, 255, 0\.06\)/g, () => 'rgba(0, 0, 0, 0.06)'],
  [/rgba\(255, 255, 255, 0\.03\)/g, () => 'rgba(0, 0, 0, 0.06)'],
  [/rgba\(237, 237, 237, ([\d.]+)\)/g, (_, a) => `rgba(17, 17, 17, ${a})`],
  [/rgba\(15, 15, 15, 0\.85\)/g, () => 'rgba(255, 255, 255, 0.9)'],
  [/rgba\(0, 0, 0, 0\.7\)/g, () => 'rgba(0, 0, 0, 0.12)'],
  [/rgba\(0, 0, 0, 0\.5\)/g, () => 'rgba(0, 0, 0, 0.1)'],
  [/rgba\(38,38,38,([\d.]+)\)/g, (_, a) => `rgba(242,242,242,${a})`],
];
const hexRe = new RegExp(`(${Object.keys(HEX).join('|')})(?![0-9a-f])`, 'gi');
const recolor = (s) => RGBA.reduce((acc, [re, fn]) => acc.replace(re, fn), s.replace(hexRe, (m) => HEX[m.toLowerCase()]));

// Cena 3D: fundo branco, grid e molduras em cinza/preto, placas claras com aresta preta
const SCENE = [
  ['scene.background = new THREE.Color(0x08080a);', 'scene.background = new THREE.Color(0xffffff);'],
  ['scene.fog = new THREE.FogExp2(0x08080a, 0.05);', 'scene.fog = new THREE.FogExp2(0xffffff, 0.05);'],
  ['envScene.background = new THREE.Color(0x09090b);', 'envScene.background = new THREE.Color(0xf4f4f5);'],
  ['new THREE.GridHelper(40, 40, 0x2a2a2e, 0x16161a)', 'new THREE.GridHelper(40, 40, 0xc4c4c8, 0xe4e4e7)'],
  ['new THREE.GridHelper(40, 40, 0x202024, 0x121215)', 'new THREE.GridHelper(40, 40, 0xd4d4d8, 0xececef)'],
  ["new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.07 })", "new THREE.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.07 })"],
  ['new THREE.MeshBasicMaterial({ color: 0x8a8a93, transparent: true, opacity: 0.24 })', 'new THREE.MeshBasicMaterial({ color: 0x52525b, transparent: true, opacity: 0.22 })'],
  ['new THREE.MeshStandardMaterial({ color: 0x1a1a1d, metalness: 0.8, roughness: 0.32, transparent: true, opacity: 0.95 })', 'new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95 })'],
  ["new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35 })", "new THREE.LineBasicMaterial({ color: 0x111111, transparent: true, opacity: 0.35 })"],
  ['new THREE.MeshBasicMaterial({ color: 0x3a3a3f, transparent: true })', 'new THREE.MeshBasicMaterial({ color: 0xe6e6e6, transparent: true })'],
  ['renderer.toneMapping = THREE.ACESFilmicToneMapping;', 'renderer.toneMapping = THREE.NoToneMapping;'],
];

fs.rmSync(DST, { recursive: true, force: true });
fs.cpSync(SRC, DST, { recursive: true, filter: (f) => !SKIP.has(path.basename(f)) && !/\.mp4$/.test(f) && !/make-light\.mjs$/.test(f) });
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === 'vendor' || e.name === 'fonts' || e.name === 'audio' ? [] : walk(path.join(d, e.name))) : [path.join(d, e.name)]));
let changed = 0;
for (const f of walk(DST)) {
  if (!/\.(html|css|js)$/.test(f)) continue;
  let s = fs.readFileSync(f, 'utf8');
  const before = s;
  if (path.basename(f) === 'scene3d.js') {
    for (const [a, b] of SCENE) { if (!s.includes(a)) throw new Error(`scene3d.js: trecho não encontrado: ${a}`); s = s.replace(a, b); }
  } else s = recolor(s);
  if (s !== before) { fs.writeFileSync(f, s); changed++; }
}
const meta = path.join(DST, 'meta.json');
fs.writeFileSync(meta, fs.readFileSync(meta, 'utf8').replace(/modelmark-apresentacao/g, 'modelmark-apresentacao-claro'));
const pkg = path.join(DST, 'package.json');
fs.writeFileSync(pkg, fs.readFileSync(pkg, 'utf8').replace(/modelmark-apresentacao/g, 'modelmark-apresentacao-claro'));
const idx = path.join(DST, 'index.html');
fs.writeFileSync(idx, fs.readFileSync(idx, 'utf8').replace('Apresentação 9:16', 'Apresentação 9:16, tema claro'));
console.log(`versão clara em ${DST} (${changed} arquivos recoloridos)`);
