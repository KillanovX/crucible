// Uso interno do teste cr06b: carregado com --require no processo "hospedeiro" para registrar cada chamada síncrona a taskkill.
const cp = require('child_process');
const fs = require('fs');
const orig = cp.spawnSync;
cp.spawnSync = function (cmd, args, ...rest) {
  if (/taskkill/i.test(String(cmd)) && process.env.MM_KILL_LOG) { try { fs.appendFileSync(process.env.MM_KILL_LOG, `${(args || []).join(' ')}\n`); } catch {} }
  return orig.call(this, cmd, args, ...rest);
};
