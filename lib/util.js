// Utilitários sem estado, usados pelo servidor e pelos módulos de lib/.
const fs = require('fs');
const os = require('os');

const expandHome = (p) => p.replace(/^~(?=[\\/]|$)/, os.homedir());
const short = (s, n = 160) => { s = String(s ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n) + '…' : s; };
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const slug = (s, n = 40) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9.]+/g, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, n).replace(/[-.]+$/g, '') || 'x';
function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

module.exports = { expandHome, short, readJson, slug, shuffle };
