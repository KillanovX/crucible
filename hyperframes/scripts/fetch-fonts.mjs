import fs from 'node:fs';
import path from 'node:path';

const OUT = 'C:/Users/Flavio/Downloads/modelmark-video/assets/fonts';
fs.mkdirSync(OUT, { recursive: true });

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const URL = 'https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600;700&family=Geist+Mono:wght@400;500;600&display=swap';

const css = await (await fetch(URL, { headers: { 'User-Agent': UA } })).text();
const blocks = [...css.matchAll(/\/\*\s*latin\s*\*\/\s*@font-face\s*\{([^}]+)\}/g)];

let count = 0;
let localCss = '';
for (const b of blocks) {
  const body = b[1];
  const fam = body.match(/font-family:\s*'([^']+)'/)?.[1];
  const weight = body.match(/font-weight:\s*(\d+)/)?.[1];
  const src = body.match(/url\((https:[^)]+\.woff2)\)/)?.[1];
  if (!fam || !weight || !src) continue;
  const fname = `${fam.toLowerCase().replace(/\s+/g, '-')}-${weight}.woff2`;
  const buf = Buffer.from(await (await fetch(src)).arrayBuffer());
  fs.writeFileSync(path.join(OUT, fname), buf);
  localCss += `@font-face {\n  font-family: '${fam}';\n  font-style: normal;\n  font-weight: ${weight};\n  font-display: swap;\n  src: url('assets/fonts/${fname}') format('woff2');\n}\n`;
  count++;
}

fs.writeFileSync(path.join(OUT, 'fonts.css'), localCss, 'utf8');
console.log('DOWNLOADED_FONTS:', count);
console.log(localCss);
