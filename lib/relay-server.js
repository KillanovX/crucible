// Servidor Relay autônomo em Node puro (zero dependências externas).
// Implementa o MESMO protocolo WebSocket do Cloudflare Worker Durable Object (cloudflare/relay/src/index.js):
//   - Serve para testes E2E reais offline (scripts/tests/ft18-remote-relay.js)
//   - Serve para qualquer usuário hospedar seu próprio relay em VPS/Docker com `node lib/relay-server.js`.
const http = require('http');
const crypto = require('crypto');

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const SAFE_ID = /^[A-Za-z0-9_-]{8,64}$/;
const MAX_PAYLOAD = 2 * 1024 * 1024;

function sha256Hex(v) {
  return crypto.createHash('sha256').update(String(v ?? ''), 'utf8').digest('hex');
}

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  try { return crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b)); } catch { return false; }
}

// Implementação RFC 6455 mínima para servidor WebSocket (frames texto, ping/pong, close, fragmentação).
function encodeFrame(opcode, payloadBuf) {
  const len = payloadBuf.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x80 | opcode;
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payloadBuf]);
}

function wrapWsSocket(socket) {
  let buf = Buffer.alloc(0);
  let closed = false;
  let fragOpcode = null;
  let fragChunks = [];

  const ws = {
    meta: {},
    onMessage: null,
    onClose: null,
    send(text) {
      if (closed || socket.destroyed) return false;
      try {
        socket.write(encodeFrame(0x1, Buffer.from(String(text), 'utf8')));
        return true;
      } catch {
        return false;
      }
    },
    sendJson(obj) {
      return ws.send(JSON.stringify(obj));
    },
    close(code = 1000, reason = '') {
      if (closed) return;
      closed = true;
      try {
        const rbuf = Buffer.from(String(reason).slice(0, 100), 'utf8');
        const body = Buffer.alloc(2 + rbuf.length);
        body.writeUInt16BE(code, 0);
        rbuf.copy(body, 2);
        socket.write(encodeFrame(0x8, body));
      } catch {}
      try { socket.end(); } catch {}
      if (typeof ws.onClose === 'function') ws.onClose();
    },
  };

  socket.on('data', (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    while (buf.length >= 2) {
      const b0 = buf[0];
      const b1 = buf[1];
      const fin = (b0 & 0x80) !== 0;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let payloadLen = b1 & 0x7f;
      let offset = 2;

      if (payloadLen === 126) {
        if (buf.length < 4) return;
        payloadLen = buf.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (buf.length < 10) return;
        const big = buf.readBigUInt64BE(2);
        if (big > BigInt(MAX_PAYLOAD)) { ws.close(1009, 'too big'); return; }
        payloadLen = Number(big);
        offset = 10;
      }
      if (payloadLen > MAX_PAYLOAD) { ws.close(1009, 'too big'); return; }

      const maskLen = masked ? 4 : 0;
      if (buf.length < offset + maskLen + payloadLen) return;

      const mask = masked ? buf.subarray(offset, offset + 4) : null;
      offset += maskLen;
      const payload = Buffer.from(buf.subarray(offset, offset + payloadLen));
      buf = buf.subarray(offset + payloadLen);

      if (mask) {
        for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
      }

      if (opcode === 0x8) {
        ws.close(1000, 'client close');
        return;
      }
      if (opcode === 0x9) {
        // Ping -> Pong
        if (!closed && !socket.destroyed) socket.write(encodeFrame(0xA, payload));
        continue;
      }
      if (opcode === 0xA) continue; // Pong

      if (opcode === 0x0) {
        if (fragOpcode === null) continue;
        fragChunks.push(payload);
        if (fin) {
          const full = Buffer.concat(fragChunks);
          fragOpcode = null;
          fragChunks = [];
          if (typeof ws.onMessage === 'function') ws.onMessage(full.toString('utf8'));
        }
      } else if (opcode === 0x1 || opcode === 0x2) {
        if (!fin) {
          fragOpcode = opcode;
          fragChunks = [payload];
        } else if (typeof ws.onMessage === 'function') {
          ws.onMessage(payload.toString('utf8'));
        }
      }
    }
  });

  const markClosed = () => {
    if (closed) return;
    closed = true;
    if (typeof ws.onClose === 'function') ws.onClose();
  };
  socket.on('close', markClosed);
  socket.on('end', markClosed);
  socket.on('error', markClosed);

  return ws;
}

function createRelayServer({ port = 0, host = '127.0.0.1' } = {}) {
  // rooms: Map<hostId, { hostSecretHash, hostName, hostWs, devices: Map<id, hash>, clients: Map<id, Set<ws>>, offers: Map<id, {secretHash, expiresAt}>, pairs: Map<pairReqId, ws> }>
  const rooms = new Map();
  const allSockets = new Set();

  function getRoom(hostId) {
    let r = rooms.get(hostId);
    if (!r) {
      r = {
        hostSecretHash: null,
        hostName: null,
        hostWs: null,
        devices: new Map(),
        clients: new Map(),
        offers: new Map(),
        pairs: new Map(),
      };
      rooms.set(hostId, r);
    }
    return r;
  }

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/health' || url.pathname === '/') {
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify({ ok: true, service: 'crucible-relay', version: 1 }));
      return;
    }
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('Not found');
  });

  server.on('upgrade', (req, socket) => {
    const url = new URL(req.url, 'http://x');
    const parts = url.pathname.split('/').filter(Boolean);
    const key = req.headers['sec-websocket-key'];
    if (!key || parts[0] !== 'ws' || parts.length < 3) {
      socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
      socket.destroy();
      return;
    }
    const role = parts[1];
    const hostId = parts[2];
    const deviceId = parts[3] || null;
    if (!['host', 'client', 'pair'].includes(role) || !SAFE_ID.test(hostId) || (role === 'client' && !SAFE_ID.test(deviceId || ''))) {
      socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
      socket.destroy();
      return;
    }

    const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n' +
      'Upgrade: websocket\r\n' +
      'Connection: Upgrade\r\n' +
      `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
    );

    const ws = wrapWsSocket(socket);
    allSockets.add(ws);
    const room = getRoom(hostId);
    const pairReqId = role === 'pair' ? crypto.randomBytes(8).toString('hex') : null;
    ws.meta = { role, hostId, deviceId, pairReqId, authed: false };
    if (role === 'pair') room.pairs.set(pairReqId, ws);

    ws.onMessage = (text) => {
      if (text === 'ping') { ws.send('pong'); return; }
      let msg;
      try { msg = JSON.parse(text); } catch { return; }
      if (!msg || typeof msg !== 'object') return;

      if (role === 'host') {
        if (msg.t === 'auth_host') {
          const secret = String(msg.hostSecret || '');
          if (secret.length < 16) {
            ws.sendJson({ t: 'auth_error', error: 'Segredo do host inválido.' });
            ws.close(4001, 'invalid');
            return;
          }
          const hash = sha256Hex(secret);
          if (room.hostSecretHash && !safeEqual(room.hostSecretHash, hash)) {
            ws.sendJson({ t: 'auth_error', error: 'Host não autorizado para esta sala.' });
            ws.close(4001, 'unauthorized');
            return;
          }
          room.hostSecretHash = hash;
          if (msg.hostName) room.hostName = String(msg.hostName).slice(0, 80);
          if (Array.isArray(msg.devices)) {
            room.devices.clear();
            for (const d of msg.devices) {
              if (d && SAFE_ID.test(String(d.id || '')) && typeof d.relayTokenHash === 'string') {
                room.devices.set(String(d.id), d.relayTokenHash);
              }
            }
          }
          if (room.hostWs && room.hostWs !== ws) room.hostWs.close(4000, 'replaced');
          room.hostWs = ws;
          ws.meta.authed = true;

          const onlineClients = [...room.clients.entries()].filter(([, set]) => set.size > 0).map(([id]) => id);
          ws.sendJson({ t: 'host_ready', hostId, onlineClients });
          for (const set of room.clients.values()) {
            for (const c of set) c.sendJson({ t: 'host_status', online: true });
          }
          return;
        }
        if (!ws.meta.authed) { ws.close(4001, 'auth required'); return; }

        if (msg.t === 'register_offer') {
          const id = String(msg.offerId || '');
          const secretHash = String(msg.offerSecretHash || '');
          const expiresAt = Number(msg.expiresAt) || 0;
          if (SAFE_ID.test(id) && secretHash.length === 64 && expiresAt > Date.now()) {
            room.offers.set(id, { secretHash, expiresAt });
          }
        } else if (msg.t === 'clear_offers') {
          room.offers.clear();
        } else if (msg.t === 'register_device') {
          const id = String(msg.id || '');
          const hash = String(msg.relayTokenHash || '');
          if (SAFE_ID.test(id) && hash.length === 64) room.devices.set(id, hash);
        } else if (msg.t === 'revoke_device') {
          const id = String(msg.id || '');
          room.devices.delete(id);
          const set = room.clients.get(id);
          if (set) {
            for (const c of [...set]) {
              c.sendJson({ t: 'revoked', error: 'Acesso revogado no PC.' });
              c.close(4003, 'revoked');
            }
          }
        } else if (msg.t === 'pair_reply') {
          const pws = room.pairs.get(String(msg.pairReqId || ''));
          if (pws) {
            room.pairs.delete(String(msg.pairReqId || ''));
            pws.sendJson({ t: 'pair_reply', ok: !!msg.ok, iv: msg.iv, ct: msg.ct, error: msg.error });
            pws.close(1000, 'done');
          }
        } else if (msg.t === 'e2e' && typeof msg.to === 'string' && typeof msg.iv === 'string' && typeof msg.ct === 'string') {
          const set = room.clients.get(msg.to);
          if (set) {
            for (const c of set) c.sendJson({ t: 'e2e', from: 'host', iv: msg.iv, ct: msg.ct });
          }
        }
        return;
      }

      if (role === 'client') {
        if (msg.t === 'auth_client') {
          const expected = room.devices.get(deviceId);
          const got = sha256Hex(String(msg.relayToken || ''));
          if (!expected || !safeEqual(expected, got)) {
            ws.sendJson({ t: 'auth_error', code: 'revoked', error: 'Dispositivo não autorizado ou revogado.' });
            ws.close(4003, 'unauthorized');
            return;
          }
          ws.meta.authed = true;
          if (!room.clients.has(deviceId)) room.clients.set(deviceId, new Set());
          room.clients.get(deviceId).add(ws);
          ws.sendJson({ t: 'client_ready', hostOnline: !!room.hostWs, deviceId });
          if (room.hostWs) room.hostWs.sendJson({ t: 'client_status', deviceId, online: true });
          return;
        }
        if (!ws.meta.authed) { ws.close(4001, 'auth required'); return; }
        if (msg.t === 'e2e' && typeof msg.iv === 'string' && typeof msg.ct === 'string') {
          if (!room.hostWs) {
            ws.sendJson({ t: 'host_offline', error: 'O Crucible no PC está offline.' });
            return;
          }
          room.hostWs.sendJson({ t: 'e2e', from: deviceId, iv: msg.iv, ct: msg.ct });
        }
        return;
      }

      if (role === 'pair' && msg.t === 'pair_req') {
        const offerId = String(msg.offerId || '');
        const offerSecret = String(msg.offerSecret || '');
        const offer = room.offers.get(offerId);
        if (!offer || offer.expiresAt < Date.now()) {
          ws.sendJson({ t: 'pair_reply', ok: false, error: 'Código de pareamento expirado ou inválido.' });
          ws.close(4004, 'expired');
          return;
        }
        if (!safeEqual(offer.secretHash, sha256Hex(offerSecret))) {
          ws.sendJson({ t: 'pair_reply', ok: false, error: 'Código de pareamento inválido.' });
          ws.close(4001, 'invalid');
          return;
        }
        if (!room.hostWs) {
          ws.sendJson({ t: 'pair_reply', ok: false, error: 'O Crucible no PC está offline.' });
          ws.close(4005, 'offline');
          return;
        }
        room.offers.delete(offerId);
        room.hostWs.sendJson({
          t: 'pair_req',
          pairReqId,
          offerId,
          offerSecret,
          deviceName: String(msg.deviceName || 'Celular Android').slice(0, 80),
          deviceModel: String(msg.deviceModel || '').slice(0, 80),
          platform: String(msg.platform || 'android').slice(0, 24),
        });
      }
    };

    ws.onClose = () => {
      allSockets.delete(ws);
      if (role === 'host' && room.hostWs === ws) {
        room.hostWs = null;
        for (const set of room.clients.values()) {
          for (const c of set) c.sendJson({ t: 'host_status', online: false });
        }
      } else if (role === 'client') {
        const set = room.clients.get(deviceId);
        if (set) {
          set.delete(ws);
          if (set.size === 0) {
            room.clients.delete(deviceId);
            if (room.hostWs) room.hostWs.sendJson({ t: 'client_status', deviceId, online: false });
          }
        }
      } else if (role === 'pair') {
        room.pairs.delete(pairReqId);
      }
    };
  });

  return {
    server,
    start() {
      return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, host, () => {
          const addr = server.address();
          resolve({ port: addr.port, host: addr.address, url: `http://${addr.address === '0.0.0.0' ? '127.0.0.1' : addr.address}:${addr.port}` });
        });
      });
    },
    close() {
      for (const ws of [...allSockets]) ws.close(1001, 'shutdown');
      allSockets.clear();
      return new Promise((resolve) => (server.listening ? server.close(() => resolve()) : resolve()));
    },
  };
}

module.exports = { createRelayServer };

if (require.main === module) {
  const port = Number(process.env.PORT) || 8787;
  const host = process.env.HOST || '0.0.0.0';
  createRelayServer({ port, host }).start().then((info) => {
    console.log(`Crucible Relay ouvindo em http://${host}:${info.port}`);
  });
}
