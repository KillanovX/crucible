// Criptografia E2E (AES-256-GCM) e utilitários criptográficos para controle remoto e relay.
// Formato de envelope compatível com javax.crypto.Cipher("AES/GCM/NoPadding") no Android:
//   iv: 12 bytes em base64
//   ct: ciphertext || authTag(16 bytes) em base64
const crypto = require('crypto');

const IV_BYTES = 12;
const TAG_BYTES = 16;

function randomHex(bytes = 16) {
  return crypto.randomBytes(bytes).toString('hex');
}

function randomBase64Url(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url');
}

function sha256Hex(value) {
  return crypto.createHash('sha256').update(String(value ?? ''), 'utf8').digest('hex');
}

function safeEqualHex(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
  } catch {
    return false;
  }
}

function keyFromBase64(keyB64) {
  const buf = Buffer.from(String(keyB64 || ''), 'base64');
  if (buf.length !== 32) {
    // Também aceita base64url (usado no QR code)
    const bufUrl = Buffer.from(String(keyB64 || ''), 'base64url');
    if (bufUrl.length === 32) return bufUrl;
    throw new Error('Chave E2E inválida (esperado 32 bytes).');
  }
  return buf;
}

function encryptJson(obj, keyB64, aad = '') {
  const key = keyFromBase64(keyB64);
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv, { authTagLength: TAG_BYTES });
  if (aad) cipher.setAAD(Buffer.from(String(aad), 'utf8'));
  const plain = Buffer.from(JSON.stringify(obj), 'utf8');
  const enc = Buffer.concat([cipher.update(plain), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    iv: iv.toString('base64'),
    ct: Buffer.concat([enc, tag]).toString('base64'),
  };
}

function decryptJson(envelope, keyB64, aad = '') {
  if (!envelope || typeof envelope.iv !== 'string' || typeof envelope.ct !== 'string') {
    throw new Error('Envelope cifrado inválido.');
  }
  const key = keyFromBase64(keyB64);
  const iv = Buffer.from(envelope.iv, 'base64');
  const raw = Buffer.from(envelope.ct, 'base64');
  if (iv.length !== IV_BYTES || raw.length < TAG_BYTES) {
    throw new Error('Envelope cifrado truncado.');
  }
  const enc = raw.subarray(0, raw.length - TAG_BYTES);
  const tag = raw.subarray(raw.length - TAG_BYTES);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv, { authTagLength: TAG_BYTES });
  if (aad) decipher.setAAD(Buffer.from(String(aad), 'utf8'));
  decipher.setAuthTag(tag);
  const plain = Buffer.concat([decipher.update(enc), decipher.final()]);
  return JSON.parse(plain.toString('utf8'));
}

function encodePairingUri(payload) {
  const json = JSON.stringify(payload);
  const b64 = Buffer.from(json, 'utf8').toString('base64url');
  return `crucible://pair?d=${b64}`;
}

function decodePairingUri(uriOrCode) {
  const s = String(uriOrCode || '').trim();
  let b64 = s;
  if (s.startsWith('crucible://')) {
    const u = new URL(s);
    b64 = u.searchParams.get('d') || '';
  }
  if (!b64) throw new Error('Código de pareamento vazio.');
  const json = Buffer.from(b64, 'base64url').toString('utf8');
  const parsed = JSON.parse(json);
  if (!parsed || typeof parsed !== 'object') throw new Error('Código de pareamento inválido.');
  return parsed;
}

module.exports = {
  randomHex,
  randomBase64Url,
  sha256Hex,
  safeEqualHex,
  keyFromBase64,
  encryptJson,
  decryptJson,
  encodePairingUri,
  decodePairingUri,
};
