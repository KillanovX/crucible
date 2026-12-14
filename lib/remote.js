// Motor de controle remoto do Crucible (LAN fast-path + Relay WSS com criptografia E2E AES-256-GCM).
// Gerencia:
//   - Identidade criptográfica única do host (hostId + hostSecret)
//   - Pareamento por QR code / código de uso único (TTL 10 min) com chave E2E por dispositivo
//   - Servidor HTTP/SSE dedicado para LAN/Tailscale (autenticação Bearer por dispositivo)
//   - Cliente WebSocket outbound persistente para qualquer Crucible Relay (Cloudflare DO ou self-hosted)
//   - Allowlist estrita de rotas remotas (protege filesystem local, credenciais Cloudflare e shell do PC)
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const {
  randomHex,
  randomBase64Url,
  sha256Hex,
  safeEqualHex,
  encryptJson,
  decryptJson,
  encodePairingUri,
} = require('./remote-crypto');
const { qrToSvg } = require('./qr');

const DEFAULT_LAN_PORT = 4319;
const OFFER_TTL_MS = 10 * 60 * 1000;
const CHUNK_RAW_BYTES = 192 * 1024;
const MAX_REMOTE_BODY = 16 * 1024 * 1024;

function isTailscaleIp(ip) {
  const parts = String(ip || '').split('.').map(Number);
  return parts.length === 4 && parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127;
}

function isPrivateLanIp(ip) {
  const parts = String(ip || '').split('.').map(Number);
  if (parts.length !== 4) return false;
  if (parts[0] === 10) return true;
  if (parts[0] === 192 && parts[1] === 168) return true;
  if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
  return false;
}

function detectLanAddresses(port) {
  const ifaces = os.networkInterfaces();
  const out = [];
  const seen = new Set();
  for (const [ifaceName, list] of Object.entries(ifaces || {})) {
    for (const info of list || []) {
      if (!info || info.internal || info.family !== 'IPv4' || !info.address) continue;
      if (seen.has(info.address)) continue;
      seen.add(info.address);
      const kind = isTailscaleIp(info.address) ? 'tailscale' : (isPrivateLanIp(info.address) ? 'lan' : 'other');
      out.push({
        address: info.address,
        iface: ifaceName,
        kind,
        label: kind === 'tailscale' ? 'Tailscale' : (kind === 'lan' ? 'Wi-Fi / LAN' : 'Rede'),
        url: port ? `http://${info.address}:${port}` : null,
      });
    }
  }
  const rank = { lan: 0, tailscale: 1, other: 2 };
  out.sort((a, b) => (rank[a.kind] - rank[b.kind]) || a.address.localeCompare(b.address));
  return out;
}

function normalizeRelayHttpUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  let candidate = s;
  if (/^wss?:\/\//i.test(candidate)) {
    candidate = candidate.replace(/^ws:/i, 'http:').replace(/^wss:/i, 'https:');
  } else if (!/^https?:\/\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }
  const u = new URL(candidate);
  if (!['http:', 'https:'].includes(u.protocol)) throw new Error('Endereço de relay inválido. Use https:// ou http://.');
  return `${u.origin}${u.pathname.replace(/\/+$/, '')}`;
}

function httpToWsUrl(httpUrl) {
  return String(httpUrl || '').replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:');
}

// Allowlist estrita do que um dispositivo móvel pareado pode chamar no PC.
function isRemoteRouteAllowed(method, rawPath) {
  const m = String(method || 'GET').toUpperCase();
  let p;
  try {
    p = decodeURIComponent(new URL(rawPath, 'http://x').pathname);
  } catch {
    return false;
  }

  // Bloqueios explícitos: nunca expor controle de pareamento, credenciais cloud, restore/backup de disco ou abrir Explorer.
  if (p.startsWith('/api/remote/')) return false;
  if (p.startsWith('/api/storage/backup') || p.startsWith('/api/storage/restore') || p.startsWith('/api/storage/migrate-legacy')) return false;
  if (p === '/api/cloud/config' || p === '/api/cloud/reset') return false;
  if (p === '/api/shares/open') return false;
  if (/^\/api\/runs\/[^/]+\/[^/]+\/open$/.test(p)) return false;

  if (m === 'GET' || m === 'HEAD') {
    if (p.startsWith('/runs/')) return true;
    if ([
      '/api/config',
      '/api/prompts',
      '/api/custom-prompts',
      '/api/quota',
      '/api/runs',
      '/api/suites',
      '/api/folders',
      '/api/tags',
      '/api/search',
      '/api/presets',
      '/api/history',
      '/api/storage',
      '/api/cloud/status',
      '/api/settings',
      '/api/settings/guardrails',
      '/api/alerts',
      '/api/baselines',
      '/api/arena/leaderboard',
      '/api/git/repos',
      '/api/schedules',
    ].includes(p)) return true;
    if (/^\/api\/runs\/[^/]+$/.test(p)) return true;
    if (/^\/api\/runs\/[^/]+\/(report|regressions|arena|diff)$/.test(p)) return true;
    if (/^\/api\/runs\/[^/]+\/[^/]+\/(log|files|timeline|git-diff)$/.test(p)) return true;
    if (/^\/api\/runs\/[^/]+\/shares\/[a-f0-9]{8}\/votes$/.test(p)) return true;
    if (/^\/api\/suites\/[^/]+$/.test(p)) return true;
    if (/^\/api\/suites\/[^/]+\/report$/.test(p)) return true;
    if (/^\/api\/folders\/[^/]+$/.test(p)) return true;
    return false;
  }

  if (m === 'POST') {
    if ([
      '/api/runs',
      '/api/suites',
      '/api/estimate',
      '/api/folders',
      '/api/folders/move',
      '/api/tags',
      '/api/presets',
      '/api/presets/reorder',
      '/api/providers/recheck',
      '/api/pricing/sync',
      '/api/baselines',
      '/api/schedules',
    ].includes(p)) return true;
    if (/^\/api\/alerts\/[^/]+\/ack$/.test(p)) return true;
    if (/^\/api\/schedules\/[^/]+\/(pause|resume|run-now|cancel)$/.test(p)) return true;
    if (/^\/api\/runs\/[^/]+\/arena\/vote$/.test(p)) return true;
    if (/^\/api\/runs\/[^/]+\/(rename|resume|purge-workspace|share|tags)$/.test(p)) return true;
    if (/^\/api\/runs\/[^/]+\/shares\/[a-f0-9]{8}\/revoke$/.test(p)) return true;
    if (/^\/api\/runs\/[^/]+\/[^/]+\/(cancel|rate|rerun|retry|verify)$/.test(p)) return true;
    if (/^\/api\/suites\/[^/]+\/(cancel|resume|rename|tags)$/.test(p)) return true;
    if (/^\/api\/folders\/[^/]+\/rename$/.test(p)) return true;
    if (/^\/api\/presets\/[^/]+\/(update|quick-run|reorder)$/.test(p)) return true;
    return false;
  }

  if (m === 'PATCH') {
    return p === '/api/settings';
  }

  if (m === 'DELETE') {
    if (/^\/api\/runs\/[^/]+$/.test(p)) return true;
    if (/^\/api\/runs\/[^/]+\/arena\/votes\/[^/]+$/.test(p)) return true;
    if (/^\/api\/suites\/[^/]+$/.test(p)) return true;
    if (/^\/api\/folders\/[^/]+$/.test(p)) return true;
    if (/^\/api\/tags\/[^/]+$/.test(p)) return true;
    if (/^\/api\/presets\/[^/]+$/.test(p)) return true;
    if (/^\/api\/baselines\/[^/]+$/.test(p)) return true;
    if (/^\/api\/schedules\/[^/]+$/.test(p)) return true;
    return false;
  }

  return false;
}

const SAFE_UI_PREF_KEYS = new Set([
  'previewRealtime',
  'previewHover',
  'runningGlyphAnim',
  'showExperimental',
  'blindHideTime',
  'blindHideTokens',
  'blindHideActivity',
  'blindHideInspect',
]);

const SAFE_UI_PREF_ENUMS = {
  quotaDisplayMode: new Set(['free', 'used']),
};

function sanitizeRemoteSettingsPatch(bodyBuf) {
  try {
    const parsed = JSON.parse(bodyBuf.toString('utf8') || '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return Buffer.from('{}');
    const safe = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (String(k).startsWith('ui.')) {
        safe[k] = v;
      } else if (k === 'mm.prefs' && v && typeof v === 'object' && !Array.isArray(v)) {
        const cleanPrefs = {};
        for (const [pk, pv] of Object.entries(v)) {
          if (SAFE_UI_PREF_KEYS.has(pk) && typeof pv === 'boolean') cleanPrefs[pk] = pv;
          else if (SAFE_UI_PREF_ENUMS[pk] && typeof pv === 'string' && SAFE_UI_PREF_ENUMS[pk].has(pv)) cleanPrefs[pk] = pv;
        }
        if (Object.keys(cleanPrefs).length > 0) safe['mm.prefs'] = cleanPrefs;
      }
    }
    return Buffer.from(JSON.stringify(safe), 'utf8');
  } catch {
    return Buffer.from('{}');
  }
}

function createRemoteManager({
  dataDir,
  secretStore = null,
  getStore,
  getLocalPort,
  getBuildInfo,
  relayCloud,
  remoteInternalToken = '',
  onStatusChange = null,
  broadcastLocal = null,
}) {
  const hostSecretFile = path.join(path.resolve(dataDir), 'remote-host.json');

  let hostIdentity = null;
  let lanServer = null;
  let actualLanPort = null;
  let lanError = null;

  let relayWs = null;
  let relayState = 'disabled'; // disabled | connecting | connected | error
  let relayError = null;
  let relayReconnectTimer = null;
  let relayPingTimer = null;
  let relayAttempt = 0;

  let activeOffer = null; // { offerId, offerSecret, offerSecretHash, e2eKey, createdAt, expiresAt, uri, lanUrls, relayUrl }
  const lanSseClients = new Map(); // deviceId -> Set<res>
  const onlineRelayClients = new Set(); // deviceId
  let stopped = false;

  function loadOrCreateIdentity() {
    if (hostIdentity) return hostIdentity;
    let saved = null;
    if (secretStore) {
      try { saved = secretStore.get('remote_host'); } catch {}
    } else if (fs.existsSync(hostSecretFile)) {
      try { saved = JSON.parse(fs.readFileSync(hostSecretFile, 'utf8')); } catch {}
    }
    if (saved && typeof saved.hostId === 'string' && typeof saved.hostSecret === 'string' && saved.hostId.length >= 16) {
      hostIdentity = saved;
      return hostIdentity;
    }
    hostIdentity = {
      hostId: randomHex(16),
      hostSecret: randomHex(32),
      createdAt: new Date().toISOString(),
    };
    if (secretStore) {
      try { secretStore.set('remote_host', hostIdentity); } catch {}
    } else {
      fs.mkdirSync(path.dirname(hostSecretFile), { recursive: true });
      fs.writeFileSync(hostSecretFile, JSON.stringify(hostIdentity, null, 2), { mode: 0o600 });
    }
    return hostIdentity;
  }

  function getSettings() {
    const st = getStore?.();
    const enabled = st?.getSetting('remote.enabled', false) === true;
    const machineName = String(st?.getSetting('remote.machineName', '') || '').trim() || os.hostname() || 'Meu PC';
    const rawLanPort = st?.getSetting('remote.lanPort', DEFAULT_LAN_PORT);
    const lanPort = rawLanPort !== null && rawLanPort !== undefined && rawLanPort !== '' && Number.isInteger(Number(rawLanPort))
      ? Number(rawLanPort)
      : DEFAULT_LAN_PORT;
    const keepAwake = String(st?.getSetting('remote.keepAwake', 'always') || 'always');
    const relayMode = String(st?.getSetting('remote.relayMode', 'none') || 'none'); // none | cloudflare | custom
    const customRelayUrl = String(st?.getSetting('remote.customRelayUrl', '') || '').trim();
    const preferredLanAddress = String(st?.getSetting('remote.preferredLanAddress', '') || '').trim();
    const cfStatus = relayCloud ? relayCloud.status() : { deployed: false, relayUrl: null };
    let effectiveRelayUrl = null;
    if (relayMode === 'cloudflare' && cfStatus.relayUrl) effectiveRelayUrl = cfStatus.relayUrl;
    else if (relayMode === 'custom' && customRelayUrl) {
      try { effectiveRelayUrl = normalizeRelayHttpUrl(customRelayUrl); } catch { effectiveRelayUrl = null; }
    }
    return {
      enabled,
      machineName,
      lanPort,
      keepAwake: ['always', 'when_active', 'off'].includes(keepAwake) ? keepAwake : 'always',
      relayMode: ['none', 'cloudflare', 'custom'].includes(relayMode) ? relayMode : 'none',
      customRelayUrl,
      preferredLanAddress,
      effectiveRelayUrl,
      cloudflareRelay: cfStatus,
    };
  }

  function notifyChange() {
    const snap = getStatus();
    try { onStatusChange?.(snap); } catch {}
    try { broadcastLocal?.({ type: 'remote_status', remote: snap }); } catch {}
  }

  function getConnectedDeviceIds() {
    const map = new Map();
    for (const [id, set] of lanSseClients.entries()) {
      if (set.size > 0) map.set(id, 'lan');
    }
    for (const id of onlineRelayClients) {
      if (!map.has(id)) map.set(id, 'relay');
    }
    return map;
  }

  function listPublicDevices() {
    const st = getStore?.();
    if (!st) return [];
    const onlineMap = getConnectedDeviceIds();
    return st.listRemoteDevices().map((d) => ({
      id: d.id,
      name: d.name,
      model: d.model,
      platform: d.platform,
      createdAt: d.createdAt,
      lastSeenAt: d.lastSeenAt,
      lastTransport: d.lastTransport,
      online: onlineMap.has(d.id),
      activeTransport: onlineMap.get(d.id) || null,
    }));
  }

  function getStatus() {
    const cfg = getSettings();
    const id = loadOrCreateIdentity();
    const devices = listPublicDevices();
    const lanAddresses = detectLanAddresses(actualLanPort || cfg.lanPort);
    const activeOfferPublic = activeOffer && activeOffer.expiresAt > Date.now()
      ? {
          offerId: activeOffer.offerId,
          expiresAt: activeOffer.expiresAt,
          uri: activeOffer.uri,
          qrSvg: activeOffer.qrSvg,
          lanUrls: activeOffer.lanUrls,
          relayUrl: activeOffer.relayUrl,
        }
      : null;

    return {
      enabled: cfg.enabled,
      hostId: id.hostId,
      machineName: cfg.machineName,
      platform: process.platform,
      keepAwake: cfg.keepAwake,
      lanPort: actualLanPort,
      configuredLanPort: cfg.lanPort,
      lanListening: !!lanServer?.listening,
      lanError,
      lanAddresses,
      preferredLanAddress: cfg.preferredLanAddress,
      relayMode: cfg.relayMode,
      customRelayUrl: cfg.customRelayUrl,
      relayUrl: cfg.effectiveRelayUrl,
      relayState: cfg.enabled && cfg.effectiveRelayUrl ? relayState : 'disabled',
      relayError,
      cloudflareRelay: cfg.cloudflareRelay,
      devices,
      connectedCount: devices.filter((d) => d.online).length,
      activeOffer: activeOfferPublic,
    };
  }

  // ---- Chamada interna ao servidor local (127.0.0.1:<localPort>) ----
  function dispatchLocalHttp({ method = 'GET', reqPath = '/', headers = {}, bodyBuf = null }) {
    return new Promise((resolve) => {
      const localPort = getLocalPort?.();
      if (!localPort) {
        return resolve({
          status: 503,
          headers: { 'content-type': 'application/json' },
          bodyBuf: Buffer.from(JSON.stringify({ error: 'Servidor local indisponível.' })),
        });
      }

      const upperMethod = String(method || 'GET').toUpperCase();
      if (!isRemoteRouteAllowed(upperMethod, reqPath)) {
        return resolve({
          status: 403,
          headers: { 'content-type': 'application/json' },
          bodyBuf: Buffer.from(JSON.stringify({ error: 'Rota não permitida pelo acesso remoto.' })),
        });
      }

      let finalBody = bodyBuf;
      if (upperMethod === 'PATCH' && reqPath.split('?')[0] === '/api/settings') {
        finalBody = sanitizeRemoteSettingsPatch(bodyBuf || Buffer.alloc(0));
      }

      const outHeaders = {
        host: `127.0.0.1:${localPort}`,
        origin: `http://127.0.0.1:${localPort}`,
        ...(remoteInternalToken ? { 'x-crucible-remote-secret': remoteInternalToken } : {}),
      };
      if (upperMethod !== 'GET' && upperMethod !== 'HEAD') {
        outHeaders['content-type'] = headers['content-type'] || 'application/json';
      }
      if (finalBody && finalBody.length) {
        outHeaders['content-length'] = String(finalBody.length);
      }

      const req = http.request(
        {
          host: '127.0.0.1',
          port: localPort,
          method: upperMethod,
          path: reqPath,
          headers: outHeaders,
        },
        (res) => {
          const chunks = [];
          res.on('data', (c) => chunks.push(c));
          res.on('end', () => {
            const respHeaders = {};
            if (res.headers['content-type']) respHeaders['content-type'] = res.headers['content-type'];
            if (res.headers['cache-control']) respHeaders['cache-control'] = res.headers['cache-control'];
            resolve({
              status: res.statusCode || 500,
              headers: respHeaders,
              bodyBuf: Buffer.concat(chunks),
            });
          });
        }
      );
      req.on('error', (err) => {
        resolve({
          status: 502,
          headers: { 'content-type': 'application/json' },
          bodyBuf: Buffer.from(JSON.stringify({ error: `Erro interno: ${err.message}` })),
        });
      });
      if (finalBody && finalBody.length && upperMethod !== 'GET' && upperMethod !== 'HEAD') {
        req.write(finalBody);
      }
      req.end();
    });
  }

  // ---- Pareamento ----
  function createPairingOffer({ lanAddress = '' } = {}) {
    const cfg = getSettings();
    if (!cfg.enabled) {
      throw Object.assign(new Error('Ative o acesso remoto antes de gerar um QR code de pareamento.'), { status: 400 });
    }
    const id = loadOrCreateIdentity();
    const offerId = randomHex(12);
    const offerSecret = randomBase64Url(24);
    const offerSecretHash = sha256Hex(offerSecret);
    const e2eKey = randomBase64Url(32);
    const now = Date.now();
    const expiresAt = now + OFFER_TTL_MS;

    const detected = detectLanAddresses(actualLanPort || cfg.lanPort);
    const chosen = String(lanAddress || cfg.preferredLanAddress || '').trim();
    const lanUrls = [];
    if (chosen && actualLanPort) {
      lanUrls.push(`http://${chosen}:${actualLanPort}`);
    }
    for (const a of detected) {
      if (a.url && !lanUrls.includes(a.url)) lanUrls.push(a.url);
    }

    const payload = {
      v: 1,
      hostId: id.hostId,
      hostName: cfg.machineName,
      platform: process.platform,
      offerId,
      offerSecret,
      e2eKey,
      lan: lanUrls.slice(0, 4),
      relay: cfg.effectiveRelayUrl || '',
    };
    const uri = encodePairingUri(payload);
    const qrSvg = qrToSvg(uri);

    activeOffer = {
      offerId,
      offerSecret,
      offerSecretHash,
      e2eKey,
      createdAt: now,
      expiresAt,
      uri,
      qrSvg,
      lanUrls: payload.lan,
      relayUrl: payload.relay || null,
    };

    if (relayWs && relayState === 'connected') {
      sendRelayJson({
        t: 'register_offer',
        offerId,
        offerSecretHash,
        expiresAt,
      });
    }

    notifyChange();
    return {
      offerId,
      expiresAt,
      uri,
      qrSvg,
      lanUrls: payload.lan,
      relayUrl: payload.relay || null,
    };
  }

  function cancelPairingOffer() {
    activeOffer = null;
    if (relayWs && relayState === 'connected') sendRelayJson({ t: 'clear_offers' });
    notifyChange();
  }

  function completePairing({ offerId, offerSecret, deviceName, deviceModel, platform = 'android', transport = 'lan' }) {
    if (!activeOffer || activeOffer.expiresAt < Date.now()) {
      activeOffer = null;
      return { ok: false, status: 410, error: 'Código de pareamento expirado. Gere um novo no PC.' };
    }
    if (String(offerId || '') !== activeOffer.offerId) {
      return { ok: false, status: 400, error: 'Código de pareamento inválido.' };
    }
    if (!safeEqualHex(activeOffer.offerSecretHash, sha256Hex(String(offerSecret || '')))) {
      return { ok: false, status: 401, error: 'Código de pareamento incorreto.' };
    }

    // Oferta de uso único: consome imediatamente.
    const offer = activeOffer;
    activeOffer = null;

    const st = getStore?.();
    const cfg = getSettings();
    const host = loadOrCreateIdentity();

    const deviceId = randomHex(12);
    const deviceToken = randomBase64Url(32);
    const relayToken = randomBase64Url(32);
    const tokenHash = sha256Hex(deviceToken);
    const relayTokenHash = sha256Hex(relayToken);
    // Normaliza e2eKey para base64 padrão (32 bytes)
    const e2eKeyB64 = Buffer.from(offer.e2eKey, 'base64url').toString('base64');

    st.saveRemoteDevice({
      id: deviceId,
      name: String(deviceName || 'Celular Android').trim().slice(0, 80) || 'Celular Android',
      model: String(deviceModel || '').trim().slice(0, 80),
      platform: String(platform || 'android').trim().slice(0, 24),
      tokenHash,
      relayTokenHash,
      e2eKeyB64,
      lastTransport: transport,
    });

    if (relayWs && relayState === 'connected') {
      sendRelayJson({ t: 'register_device', id: deviceId, relayTokenHash });
      sendRelayJson({ t: 'clear_offers' });
    }

    const credentials = {
      deviceId,
      deviceToken,
      relayToken,
      hostId: host.hostId,
      hostName: cfg.machineName,
      platform: process.platform,
      lanUrls: offer.lanUrls,
      relayUrl: cfg.effectiveRelayUrl || '',
    };
    const encrypted = encryptJson(credentials, e2eKeyB64, offer.offerId);
    notifyChange();
    return { ok: true, status: 200, iv: encrypted.iv, ct: encrypted.ct, deviceId };
  }

  function revokeDevice(deviceId) {
    const st = getStore?.();
    if (!st) return false;
    const ok = st.revokeRemoteDevice(deviceId);
    const set = lanSseClients.get(deviceId);
    if (set) {
      for (const res of [...set]) {
        try { res.end(); } catch {}
      }
      lanSseClients.delete(deviceId);
    }
    onlineRelayClients.delete(deviceId);
    if (relayWs && relayState === 'connected') {
      sendRelayJson({ t: 'revoke_device', id: deviceId });
    }
    notifyChange();
    return ok;
  }

  // ---- Servidor HTTP/SSE dedicado para LAN / Tailscale ----
  function readRawBody(req) {
    return new Promise((resolve, reject) => {
      const chunks = [];
      let total = 0;
      req.on('data', (c) => {
        total += c.length;
        if (total > MAX_REMOTE_BODY) {
          reject(Object.assign(new Error('Corpo da requisição grande demais.'), { status: 413 }));
          req.destroy();
          return;
        }
        chunks.push(c);
      });
      req.on('end', () => resolve(Buffer.concat(chunks)));
      req.on('error', reject);
    });
  }

  function authenticateLanRequest(req) {
    const auth = String(req.headers.authorization || '');
    const m = auth.match(/^Bearer\s+([A-Za-z0-9._~+/-]+=*)$/i);
    if (!m) return null;
    const hash = sha256Hex(m[1]);
    return getStore?.()?.getRemoteDeviceByTokenHash(hash) || null;
  }

  function startLanServer(preferredPort) {
    return new Promise((resolve) => {
      if (lanServer?.listening) {
        if (!preferredPort || actualLanPort === preferredPort) return resolve();
      }
      stopLanServer().then(() => {
        lanError = null;
        const srv = http.createServer(async (req, res) => {
          let url;
          try { url = new URL(req.url, 'http://x'); } catch {
            res.writeHead(400, { 'content-type': 'application/json' });
            return res.end(JSON.stringify({ error: 'URL inválida' }));
          }
          const p = decodeURIComponent(url.pathname);

          // Descoberta LAN sem dados sensíveis
          if (p === '/api/remote/ping' && req.method === 'GET') {
            const cfg = getSettings();
            const host = loadOrCreateIdentity();
            const bi = getBuildInfo?.() || {};
            res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
            return res.end(JSON.stringify({
              ok: true,
              hostId: host.hostId,
              hostName: cfg.machineName,
              platform: process.platform,
              version: bi.version || '0.2.0',
            }));
          }

          // Pareamento direto na LAN
          if (p === '/api/remote/pair/complete' && req.method === 'POST') {
            try {
              const buf = await readRawBody(req);
              const body = JSON.parse(buf.toString('utf8') || '{}');
              const out = completePairing({
                offerId: body.offerId,
                offerSecret: body.offerSecret,
                deviceName: body.deviceName,
                deviceModel: body.deviceModel,
                platform: body.platform || 'android',
                transport: 'lan',
              });
              res.writeHead(out.status || (out.ok ? 200 : 400), { 'content-type': 'application/json', 'cache-control': 'no-store' });
              return res.end(JSON.stringify(out.ok ? { ok: true, iv: out.iv, ct: out.ct } : { ok: false, error: out.error }));
            } catch (e) {
              res.writeHead(e.status || 400, { 'content-type': 'application/json' });
              return res.end(JSON.stringify({ ok: false, error: e.message }));
            }
          }

          // Daqui para baixo exige dispositivo pareado autenticado
          const device = authenticateLanRequest(req);
          if (!device) {
            res.writeHead(401, { 'content-type': 'application/json', 'cache-control': 'no-store' });
            return res.end(JSON.stringify({ error: 'Dispositivo não autorizado ou revogado.', code: 'unauthorized' }));
          }
          getStore?.()?.touchRemoteDevice(device.id, 'lan');

          if (p === '/api/remote/whoami' && req.method === 'GET') {
            const cfg = getSettings();
            const host = loadOrCreateIdentity();
            res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
            return res.end(JSON.stringify({
              ok: true,
              deviceId: device.id,
              deviceName: device.name,
              hostId: host.hostId,
              hostName: cfg.machineName,
              transport: 'lan',
              relayUrl: cfg.effectiveRelayUrl || '',
            }));
          }

          if (p === '/api/events' && req.method === 'GET') {
            res.writeHead(200, {
              'Content-Type': 'text/event-stream',
              'Cache-Control': 'no-store',
              Connection: 'keep-alive',
            });
            res.write(': ok\n\n');
            if (!lanSseClients.has(device.id)) lanSseClients.set(device.id, new Set());
            const set = lanSseClients.get(device.id);
            const wasEmpty = set.size === 0;
            set.add(res);
            if (wasEmpty) notifyChange();
            const ka = setInterval(() => { try { res.write(': ping\n\n'); } catch {} }, 25000);
            req.on('close', () => {
              clearInterval(ka);
              set.delete(res);
              if (set.size === 0) {
                lanSseClients.delete(device.id);
                notifyChange();
              }
            });
            return;
          }

          // Proxy interno autenticado com allowlist estrita
          try {
            const bodyBuf = (req.method !== 'GET' && req.method !== 'HEAD') ? await readRawBody(req) : null;
            const out = await dispatchLocalHttp({
              method: req.method,
              reqPath: req.url,
              headers: req.headers,
              bodyBuf,
            });
            res.writeHead(out.status, { ...out.headers, 'cache-control': 'no-store' });
            res.end(out.bodyBuf);
          } catch (e) {
            res.writeHead(e.status || 500, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ error: e.message }));
          }
        });

        const tryListen = (portToTry, allowFallback) => {
          srv.once('error', (err) => {
            if (allowFallback && err.code === 'EADDRINUSE') {
              tryListen(0, false);
              return;
            }
            lanError = err.message;
            lanServer = null;
            actualLanPort = null;
            notifyChange();
            resolve();
          });
          srv.listen(portToTry, '0.0.0.0', () => {
            lanServer = srv;
            actualLanPort = srv.address().port;
            lanError = null;
            notifyChange();
            resolve();
          });
        };
        const targetPort = (preferredPort !== undefined && preferredPort !== null) ? preferredPort : DEFAULT_LAN_PORT;
        tryListen(targetPort, targetPort !== 0);
      });
    });
  }

  function stopLanServer() {
    for (const set of lanSseClients.values()) {
      for (const res of [...set]) { try { res.end(); } catch {} }
    }
    lanSseClients.clear();
    const srv = lanServer;
    lanServer = null;
    actualLanPort = null;
    if (!srv || !srv.listening) return Promise.resolve();
    return new Promise((resolve) => srv.close(() => resolve()));
  }

  // ---- Cliente WebSocket outbound para o Relay ----
  function sendRelayJson(obj) {
    if (!relayWs || relayWs.readyState !== 1) return false;
    try {
      relayWs.send(JSON.stringify(obj));
      return true;
    } catch {
      return false;
    }
  }

  function sendEncryptedToDevice(device, payloadObj) {
    if (!relayWs || relayState !== 'connected') return false;
    try {
      const enc = encryptJson(payloadObj, device.e2eKeyB64, device.id);
      return sendRelayJson({ t: 'e2e', to: device.id, iv: enc.iv, ct: enc.ct });
    } catch {
      return false;
    }
  }

  async function handleRelayE2eMessage(deviceId, envelope) {
    const st = getStore?.();
    const device = st?.getRemoteDevice(deviceId);
    if (!device || device.revokedAt) {
      sendRelayJson({ t: 'revoke_device', id: deviceId });
      return;
    }
    let msg;
    try {
      msg = decryptJson(envelope, device.e2eKeyB64, device.id);
    } catch {
      return;
    }
    st.touchRemoteDevice(device.id, 'relay');

    if (msg.op === 'ping') {
      sendEncryptedToDevice(device, { op: 'pong', ts: msg.ts || Date.now() });
      return;
    }

    if (msg.op === 'whoami') {
      const cfg = getSettings();
      const host = loadOrCreateIdentity();
      sendEncryptedToDevice(device, {
        op: 'res',
        id: msg.id,
        status: 200,
        headers: { 'content-type': 'application/json' },
        bodyB64: Buffer.from(JSON.stringify({
          ok: true,
          deviceId: device.id,
          deviceName: device.name,
          hostId: host.hostId,
          hostName: cfg.machineName,
          transport: 'relay',
          relayUrl: cfg.effectiveRelayUrl || '',
        })).toString('base64'),
      });
      return;
    }

    if (msg.op === 'req' && typeof msg.id === 'string') {
      const bodyBuf = msg.bodyB64 ? Buffer.from(String(msg.bodyB64), 'base64') : null;
      const out = await dispatchLocalHttp({
        method: msg.method || 'GET',
        reqPath: msg.path || '/',
        headers: msg.headers || {},
        bodyBuf,
      });

      if (out.bodyBuf.length <= CHUNK_RAW_BYTES) {
        sendEncryptedToDevice(device, {
          op: 'res',
          id: msg.id,
          status: out.status,
          headers: out.headers,
          bodyB64: out.bodyBuf.toString('base64'),
        });
      } else {
        // Chunked transfer para manter cada frame bem abaixo do limite de 1 MiB do Cloudflare Worker WS
        sendEncryptedToDevice(device, {
          op: 'res_start',
          id: msg.id,
          status: out.status,
          headers: out.headers,
          totalBytes: out.bodyBuf.length,
        });
        let seq = 0;
        for (let off = 0; off < out.bodyBuf.length; off += CHUNK_RAW_BYTES) {
          const slice = out.bodyBuf.subarray(off, Math.min(out.bodyBuf.length, off + CHUNK_RAW_BYTES));
          sendEncryptedToDevice(device, {
            op: 'res_chunk',
            id: msg.id,
            seq: seq++,
            dataB64: slice.toString('base64'),
          });
        }
        sendEncryptedToDevice(device, { op: 'res_end', id: msg.id });
      }
    }
  }

  function disconnectRelay() {
    if (relayReconnectTimer) { clearTimeout(relayReconnectTimer); relayReconnectTimer = null; }
    if (relayPingTimer) { clearInterval(relayPingTimer); relayPingTimer = null; }
    onlineRelayClients.clear();
    const ws = relayWs;
    relayWs = null;
    if (ws) {
      try { ws.onclose = null; ws.onerror = null; ws.onmessage = null; ws.close(); } catch {}
    }
    relayState = 'disabled';
    relayError = null;
  }

  function scheduleRelayReconnect() {
    if (stopped || relayReconnectTimer) return;
    const cfg = getSettings();
    if (!cfg.enabled || !cfg.effectiveRelayUrl) return;
    const delay = Math.min(30000, 1000 * Math.pow(2, Math.min(relayAttempt, 5)));
    relayAttempt++;
    relayReconnectTimer = setTimeout(() => {
      relayReconnectTimer = null;
      connectRelay();
    }, delay);
  }

  function connectRelay() {
    if (stopped) return;
    const cfg = getSettings();
    if (!cfg.enabled || !cfg.effectiveRelayUrl) {
      disconnectRelay();
      notifyChange();
      return;
    }
    if (typeof WebSocket !== 'function') {
      relayState = 'error';
      relayError = 'WebSocket nativo indisponível nesta versão do Node.';
      notifyChange();
      return;
    }

    disconnectRelay();
    const host = loadOrCreateIdentity();
    const wsUrl = `${httpToWsUrl(cfg.effectiveRelayUrl)}/ws/host/${encodeURIComponent(host.hostId)}`;
    relayState = 'connecting';
    relayError = null;
    notifyChange();

    let ws;
    try {
      ws = new WebSocket(wsUrl);
    } catch (e) {
      relayState = 'error';
      relayError = e.message;
      notifyChange();
      scheduleRelayReconnect();
      return;
    }
    relayWs = ws;

    ws.onopen = () => {
      if (relayWs !== ws) return;
      const devices = (getStore?.()?.listRemoteDevices() || []).map((d) => ({
        id: d.id,
        relayTokenHash: d.relayTokenHash,
      }));
      sendRelayJson({
        t: 'auth_host',
        hostSecret: host.hostSecret,
        hostName: cfg.machineName,
        devices,
      });
    };

    ws.onmessage = (ev) => {
      if (relayWs !== ws) return;
      const raw = typeof ev.data === 'string' ? ev.data : '';
      if (!raw || raw === 'pong') return;
      let msg;
      try { msg = JSON.parse(raw); } catch { return; }
      if (!msg || typeof msg !== 'object') return;

      if (msg.t === 'host_ready') {
        relayState = 'connected';
        relayError = null;
        relayAttempt = 0;
        onlineRelayClients.clear();
        if (Array.isArray(msg.onlineClients)) {
          for (const cid of msg.onlineClients) onlineRelayClients.add(String(cid));
        }
        if (activeOffer && activeOffer.expiresAt > Date.now()) {
          sendRelayJson({
            t: 'register_offer',
            offerId: activeOffer.offerId,
            offerSecretHash: activeOffer.offerSecretHash,
            expiresAt: activeOffer.expiresAt,
          });
        }
        if (relayPingTimer) clearInterval(relayPingTimer);
        relayPingTimer = setInterval(() => {
          if (relayWs === ws && ws.readyState === 1) {
            try { ws.send('ping'); } catch {}
          }
        }, 25000);
        notifyChange();
        return;
      }

      if (msg.t === 'auth_error') {
        relayState = 'error';
        relayError = msg.error || 'Falha de autenticação no relay.';
        notifyChange();
        return;
      }

      if (msg.t === 'client_status' && msg.deviceId) {
        if (msg.online) onlineRelayClients.add(String(msg.deviceId));
        else onlineRelayClients.delete(String(msg.deviceId));
        notifyChange();
        return;
      }

      if (msg.t === 'pair_req' && msg.pairReqId) {
        const res = completePairing({
          offerId: msg.offerId,
          offerSecret: msg.offerSecret,
          deviceName: msg.deviceName,
          deviceModel: msg.deviceModel,
          platform: msg.platform || 'android',
          transport: 'relay',
        });
        sendRelayJson({
          t: 'pair_reply',
          pairReqId: msg.pairReqId,
          ok: res.ok,
          iv: res.iv,
          ct: res.ct,
          error: res.error,
        });
        return;
      }

      if (msg.t === 'e2e' && msg.from) {
        handleRelayE2eMessage(String(msg.from), msg).catch(() => {});
      }
    };

    ws.onerror = () => {
      if (relayWs !== ws) return;
      if (relayState !== 'error') {
        relayState = 'error';
        relayError = 'Não foi possível conectar ao servidor relay.';
        notifyChange();
      }
    };

    ws.onclose = () => {
      if (relayWs !== ws) return;
      if (relayPingTimer) { clearInterval(relayPingTimer); relayPingTimer = null; }
      relayWs = null;
      onlineRelayClients.clear();
      const latest = getSettings();
      if (latest.enabled && latest.effectiveRelayUrl && !stopped) {
        relayState = 'connecting';
        notifyChange();
        scheduleRelayReconnect();
      } else {
        relayState = 'disabled';
        notifyChange();
      }
    };
  }

  // ---- Fan-out de eventos em tempo real (SSE LAN + E2E Relay) ----
  function pushEvent(evt) {
    if (!evt || typeof evt !== 'object') return;
    // Eventos internos do painel de configurações não precisam ir aos celulares
    if (evt.type === 'remote_status') return;

    if (lanSseClients.size > 0) {
      const payload = `data: ${JSON.stringify(evt)}\n\n`;
      for (const [devId, set] of lanSseClients.entries()) {
        for (const res of [...set]) {
          try { res.write(payload); }
          catch { set.delete(res); }
        }
        if (set.size === 0) lanSseClients.delete(devId);
      }
    }

    if (relayState === 'connected' && onlineRelayClients.size > 0) {
      const st = getStore?.();
      for (const devId of [...onlineRelayClients]) {
        const dev = st?.getRemoteDevice(devId);
        if (!dev || dev.revokedAt) {
          onlineRelayClients.delete(devId);
          continue;
        }
        sendEncryptedToDevice(dev, { op: 'evt', event: evt });
      }
    }
  }

  // ---- Ciclo de vida e atualização de configurações ----
  async function syncFromSettings() {
    if (stopped) return getStatus();
    const cfg = getSettings();
    loadOrCreateIdentity();
    if (!cfg.enabled) {
      activeOffer = null;
      disconnectRelay();
      await stopLanServer();
      notifyChange();
      return getStatus();
    }
    await startLanServer(cfg.lanPort);
    if (cfg.effectiveRelayUrl) {
      connectRelay();
    } else {
      disconnectRelay();
    }
    notifyChange();
    return getStatus();
  }

  async function updateConfig(patch = {}) {
    const st = getStore?.();
    if (!st) throw new Error('Banco de dados ainda não inicializado.');
    const toSave = {};
    if ('enabled' in patch) toSave['remote.enabled'] = !!patch.enabled;
    if ('machineName' in patch) {
      const name = String(patch.machineName || '').replace(/\s+/g, ' ').trim().slice(0, 60);
      toSave['remote.machineName'] = name || os.hostname() || 'Meu PC';
    }
    if ('lanPort' in patch) {
      const p = Number(patch.lanPort);
      if (Number.isInteger(p) && ((p >= 1024 && p <= 65535) || p === 0)) {
        toSave['remote.lanPort'] = p;
      }
    }
    if ('keepAwake' in patch && ['always', 'when_active', 'off'].includes(patch.keepAwake)) {
      toSave['remote.keepAwake'] = patch.keepAwake;
    }
    if ('relayMode' in patch && ['none', 'cloudflare', 'custom'].includes(patch.relayMode)) {
      toSave['remote.relayMode'] = patch.relayMode;
    }
    if ('customRelayUrl' in patch) {
      const raw = String(patch.customRelayUrl || '').trim();
      toSave['remote.customRelayUrl'] = raw ? normalizeRelayHttpUrl(raw) : '';
    }
    if ('preferredLanAddress' in patch) {
      toSave['remote.preferredLanAddress'] = String(patch.preferredLanAddress || '').trim();
    }
    st.patchSettings(toSave);
    return syncFromSettings();
  }

  async function close() {
    stopped = true;
    activeOffer = null;
    disconnectRelay();
    await stopLanServer();
  }

  return {
    syncFromSettings,
    updateConfig,
    getStatus,
    createPairingOffer,
    cancelPairingOffer,
    revokeDevice,
    pushEvent,
    close,
    isEnabled: () => getSettings().enabled,
    getKeepAwakeMode: () => getSettings().keepAwake,
  };
}

module.exports = {
  createRemoteManager,
  detectLanAddresses,
  isRemoteRouteAllowed,
  normalizeRelayHttpUrl,
  sanitizeRemoteSettingsPatch,
  DEFAULT_LAN_PORT,
};
