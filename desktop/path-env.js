// Enriquece process.env.PATH no Windows quando o app roda fora do terminal (Explorer / Menu Iniciar / Atalho).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

function readRegPath(key) {
  try {
    const out = execFileSync('reg', ['query', key, '/v', 'Path'], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 3000,
    });
    const m = out.match(/Path\s+REG_(?:EXPAND_)?SZ\s+(.+)/i);
    return m ? m[1].trim() : '';
  } catch {
    return '';
  }
}

function expandWinVars(str, env) {
  return String(str || '').replace(/%([^%]+)%/g, (all, name) => {
    const found = Object.keys(env).find((k) => k.toLowerCase() === name.toLowerCase());
    return found ? env[found] : all;
  });
}

function enrichWindowsPath() {
  if (process.platform !== 'win32') return process.env.PATH || '';
  const env = process.env;
  const home = os.homedir();
  const localApp = env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
  const roamingApp = env.APPDATA || path.join(home, 'AppData', 'Roaming');

  const rawParts = [
    ...(env.PATH || env.Path || '').split(';'),
    ...readRegPath('HKCU\\Environment').split(';'),
    ...readRegPath('HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment').split(';'),
    path.join(home, '.local', 'bin'),
    path.join(localApp, 'agy', 'bin'),
    path.join(localApp, 'Programs', 'OpenAI', 'Codex', 'bin'),
    path.join(roamingApp, 'npm'),
    path.join(home, '.cargo', 'bin'),
    path.join(home, '.opencode', 'bin'),
    path.join(localApp, 'Microsoft', 'WinGet', 'Links'),
  ];

  const seen = new Set();
  const finalParts = [];
  for (const part of rawParts) {
    const expanded = expandWinVars(part, env).trim().replace(/^"+|"+$/g, '');
    if (!expanded) continue;
    const key = expanded.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    if (fs.existsSync(expanded)) finalParts.push(expanded);
  }

  const joined = finalParts.join(';');
  env.PATH = joined;
  if ('Path' in env && 'PATH' !== 'Path') env.Path = joined;
  return joined;
}

module.exports = { enrichWindowsPath };
