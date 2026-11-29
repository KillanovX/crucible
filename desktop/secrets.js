// Armazenamento seguro de credenciais locais via DPAPI do Windows (electron.safeStorage) em <dataDir>/secrets.enc.
const fs = require('fs');
const path = require('path');

function createSecretStore(dataDir) {
  let safeStorage = null;
  try {
    ({ safeStorage } = require('electron'));
  } catch {
    safeStorage = null;
  }

  const file = path.join(path.resolve(dataDir), 'secrets.enc');

  function isAvailable() {
    try {
      return !!(safeStorage && safeStorage.isEncryptionAvailable());
    } catch {
      return false;
    }
  }

  function readAll() {
    if (!isAvailable() || !fs.existsSync(file)) return {};
    try {
      const b64 = fs.readFileSync(file, 'utf8').trim();
      if (!b64) return {};
      const json = safeStorage.decryptString(Buffer.from(b64, 'base64'));
      const parsed = JSON.parse(json);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }

  function writeAll(obj) {
    if (!isAvailable()) throw new Error('Criptografia local (safeStorage) indisponível neste ambiente.');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const buf = safeStorage.encryptString(JSON.stringify(obj || {}));
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, buf.toString('base64'));
    fs.renameSync(tmp, file);
  }

  return {
    file,
    isAvailable,
    get(key) {
      const all = readAll();
      return Object.prototype.hasOwnProperty.call(all, key) ? all[key] : null;
    },
    set(key, value) {
      const all = readAll();
      all[key] = value;
      writeAll(all);
    },
    delete(key) {
      const all = readAll();
      if (!(key in all)) return;
      delete all[key];
      writeAll(all);
    },
  };
}

module.exports = { createSecretStore };
