// Crucible Relay — Cloudflare Worker + Durable Object (SQLite + WebSocket Hibernation).
// Funciona no plano gratuito do Cloudflare Workers (new_sqlite_classes) e suporta múltiplos
// hosts isolados por hostId, de forma que qualquer usuário pode usar sua própria instância
// na Cloudflare ou um relay compartilhado com criptografia ponta a ponta (AES-256-GCM).
import { DurableObject } from 'cloudflare:workers';

const SAFE_ID = /^[A-Za-z0-9_-]{8,64}$/;
const MAX_FRAME_CHARS = 900_000;

async function sha256Hex(str) {
  const buf = new TextEncoder().encode(String(str ?? ''));
  const digest = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function sendJson(ws, obj) {
  try {
    ws.send(JSON.stringify(obj));
    return true;
  } catch {
    return false;
  }
}

export class CrucibleRelayRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.ctx = ctx;
    this.env = env;
    // Responde keepalive "ping" -> "pong" sem acordar o Durable Object hibernado.
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    this.sql = ctx.storage.sql;
    this._ensureSchema();
  }

  _ensureSchema() {
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS meta (
        k TEXT PRIMARY KEY,
        v TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS devices (
        id TEXT PRIMARY KEY,
        relay_token_hash TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS offers (
        id TEXT PRIMARY KEY,
        secret_hash TEXT NOT NULL,
        expires_at INTEGER NOT NULL
      );
    `);
  }

  _getMeta(k) {
    const rows = [...this.sql.exec('SELECT v FROM meta WHERE k = ?', k)];
    return rows.length ? rows[0].v : null;
  }

  _setMeta(k, v) {
    this.sql.exec('INSERT OR REPLACE INTO meta (k, v) VALUES (?, ?)', k, String(v));
  }

  _getDeviceHash(id) {
    const rows = [...this.sql.exec('SELECT relay_token_hash FROM devices WHERE id = ?', id)];
    return rows.length ? rows[0].relay_token_hash : null;
  }

  _getOffer(id) {
    const rows = [...this.sql.exec('SELECT secret_hash, expires_at FROM offers WHERE id = ?', id)];
    return rows.length ? { secretHash: rows[0].secret_hash, expiresAt: Number(rows[0].expires_at) } : null;
  }

  _findHostSocket() {
    const list = this.ctx.getWebSockets('host');
    for (const ws of list) {
      const att = ws.deserializeAttachment();
      if (att && att.role === 'host' && att.authed) return ws;
    }
    return null;
  }

  _findClientSockets(deviceId) {
    const tag = deviceId ? `client:${deviceId}` : 'client';
    return this.ctx.getWebSockets(tag).filter((ws) => {
      const att = ws.deserializeAttachment();
      return att && att.role === 'client' && att.authed;
    });
  }

  _findPairSocket(pairReqId) {
    const list = this.ctx.getWebSockets(`pair:${pairReqId}`);
    return list.length ? list[0] : null;
  }

  async fetch(request) {
    const url = new URL(request.url);
    const upgrade = request.headers.get('Upgrade');
    if (!upgrade || upgrade.toLowerCase() !== 'websocket') {
      return new Response(JSON.stringify({ ok: true, hostOnline: !!this._findHostSocket() }), {
        headers: { 'content-type': 'application/json' },
      });
    }

    const parts = url.pathname.split('/').filter(Boolean);
    // /ws/host/:hostId | /ws/client/:hostId/:deviceId | /ws/pair/:hostId
    const role = parts[1];
    const hostId = parts[2];
    const deviceId = parts[3] || null;

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);

    if (role === 'host') {
      this.ctx.acceptWebSocket(server, ['host']);
      server.serializeAttachment({ role: 'host', hostId, authed: false });
    } else if (role === 'client' && deviceId && SAFE_ID.test(deviceId)) {
      this.ctx.acceptWebSocket(server, ['client', `client:${deviceId}`]);
      server.serializeAttachment({ role: 'client', hostId, deviceId, authed: false });
    } else if (role === 'pair') {
      const pairReqId = crypto.randomUUID().replace(/-/g, '').slice(0, 16);
      this.ctx.acceptWebSocket(server, ['pair', `pair:${pairReqId}`]);
      server.serializeAttachment({ role: 'pair', hostId, pairReqId, authed: false });
    } else {
      return new Response('Invalid route', { status: 400 });
    }

    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, message) {
    if (typeof message !== 'string') return;
    if (message === 'ping') {
      ws.send('pong');
      return;
    }
    if (message.length > MAX_FRAME_CHARS) {
      sendJson(ws, { t: 'error', error: 'Mensagem excede o limite do relay.' });
      return;
    }
    let msg;
    try {
      msg = JSON.parse(message);
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;

    const att = ws.deserializeAttachment() || {};

    // ---- HOST ----
    if (att.role === 'host') {
      if (msg.t === 'auth_host') {
        const secret = String(msg.hostSecret || '');
        if (secret.length < 16) {
          sendJson(ws, { t: 'auth_error', error: 'Segredo do host inválido.' });
          ws.close(4001, 'invalid secret');
          return;
        }
        const hash = await sha256Hex(secret);
        const existing = this._getMeta('hostSecretHash');
        if (existing && !safeEqual(existing, hash)) {
          sendJson(ws, { t: 'auth_error', error: 'Host não autorizado para esta sala.' });
          ws.close(4001, 'unauthorized');
          return;
        }
        if (!existing) this._setMeta('hostSecretHash', hash);
        if (msg.hostName) this._setMeta('hostName', String(msg.hostName).slice(0, 80));

        // Sincroniza dispositivos autorizados
        if (Array.isArray(msg.devices)) {
          this.sql.exec('DELETE FROM devices');
          for (const d of msg.devices) {
            if (d && SAFE_ID.test(String(d.id || '')) && typeof d.relayTokenHash === 'string') {
              this.sql.exec('INSERT OR REPLACE INTO devices (id, relay_token_hash) VALUES (?, ?)', String(d.id), d.relayTokenHash);
            }
          }
        }

        // Fecha hosts antigos se houver
        for (const other of this.ctx.getWebSockets('host')) {
          if (other !== ws) {
            try { other.close(4000, 'replaced'); } catch {}
          }
        }

        ws.serializeAttachment({ ...att, authed: true });
        const onlineClients = [...new Set(this._findClientSockets().map((c) => c.deserializeAttachment()?.deviceId).filter(Boolean))];
        sendJson(ws, { t: 'host_ready', hostId: att.hostId, onlineClients });

        // Notifica clientes já conectados que o host voltou
        for (const c of this._findClientSockets()) {
          sendJson(c, { t: 'host_status', online: true });
        }
        return;
      }

      if (!att.authed) {
        ws.close(4001, 'auth required');
        return;
      }

      if (msg.t === 'register_offer') {
        const id = String(msg.offerId || '');
        const secretHash = String(msg.offerSecretHash || '');
        const expiresAt = Number(msg.expiresAt) || 0;
        if (SAFE_ID.test(id) && secretHash.length === 64 && expiresAt > Date.now()) {
          this.sql.exec('DELETE FROM offers WHERE expires_at < ?', Date.now());
          this.sql.exec('INSERT OR REPLACE INTO offers (id, secret_hash, expires_at) VALUES (?, ?, ?)', id, secretHash, expiresAt);
        }
        return;
      }

      if (msg.t === 'clear_offers') {
        this.sql.exec('DELETE FROM offers');
        return;
      }

      if (msg.t === 'register_device') {
        const id = String(msg.id || '');
        const hash = String(msg.relayTokenHash || '');
        if (SAFE_ID.test(id) && hash.length === 64) {
          this.sql.exec('INSERT OR REPLACE INTO devices (id, relay_token_hash) VALUES (?, ?)', id, hash);
        }
        return;
      }

      if (msg.t === 'revoke_device') {
        const id = String(msg.id || '');
        if (id) {
          this.sql.exec('DELETE FROM devices WHERE id = ?', id);
          for (const c of this.ctx.getWebSockets(`client:${id}`)) {
            sendJson(c, { t: 'revoked', error: 'Acesso revogado no PC.' });
            try { c.close(4003, 'revoked'); } catch {}
          }
        }
        return;
      }

      if (msg.t === 'pair_reply') {
        const pairWs = this._findPairSocket(String(msg.pairReqId || ''));
        if (pairWs) {
          sendJson(pairWs, {
            t: 'pair_reply',
            ok: !!msg.ok,
            iv: msg.iv,
            ct: msg.ct,
            error: msg.error,
          });
          try { pairWs.close(1000, 'done'); } catch {}
        }
        return;
      }

      if (msg.t === 'e2e' && typeof msg.to === 'string' && typeof msg.iv === 'string' && typeof msg.ct === 'string') {
        const targets = this._findClientSockets(msg.to);
        const frame = { t: 'e2e', from: 'host', iv: msg.iv, ct: msg.ct };
        for (const c of targets) sendJson(c, frame);
        return;
      }
      return;
    }

    // ---- CLIENT (ANDROID) ----
    if (att.role === 'client') {
      if (msg.t === 'auth_client') {
        const token = String(msg.relayToken || '');
        const expected = this._getDeviceHash(att.deviceId);
        const got = await sha256Hex(token);
        if (!expected || !safeEqual(expected, got)) {
          sendJson(ws, { t: 'auth_error', code: 'revoked', error: 'Dispositivo não autorizado ou revogado.' });
          ws.close(4003, 'unauthorized');
          return;
        }
        ws.serializeAttachment({ ...att, authed: true });
        const hostWs = this._findHostSocket();
        sendJson(ws, { t: 'client_ready', hostOnline: !!hostWs, deviceId: att.deviceId });
        if (hostWs) sendJson(hostWs, { t: 'client_status', deviceId: att.deviceId, online: true });
        return;
      }

      if (!att.authed) {
        ws.close(4001, 'auth required');
        return;
      }

      if (msg.t === 'e2e' && typeof msg.iv === 'string' && typeof msg.ct === 'string') {
        const hostWs = this._findHostSocket();
        if (!hostWs) {
          sendJson(ws, { t: 'host_offline', error: 'O Crucible no PC está offline.' });
          return;
        }
        sendJson(hostWs, { t: 'e2e', from: att.deviceId, iv: msg.iv, ct: msg.ct });
        return;
      }
      return;
    }

    // ---- PAIR (TEMP WS) ----
    if (att.role === 'pair' && msg.t === 'pair_req') {
      const offerId = String(msg.offerId || '');
      const offerSecret = String(msg.offerSecret || '');
      const offer = SAFE_ID.test(offerId) ? this._getOffer(offerId) : null;
      if (!offer || offer.expiresAt < Date.now()) {
        sendJson(ws, { t: 'pair_reply', ok: false, error: 'Código de pareamento expirado ou inválido.' });
        ws.close(4004, 'expired');
        return;
      }
      const hash = await sha256Hex(offerSecret);
      if (!safeEqual(offer.secretHash, hash)) {
        sendJson(ws, { t: 'pair_reply', ok: false, error: 'Código de pareamento inválido.' });
        ws.close(4001, 'invalid');
        return;
      }
      const hostWs = this._findHostSocket();
      if (!hostWs) {
        sendJson(ws, { t: 'pair_reply', ok: false, error: 'O Crucible no PC está offline.' });
        ws.close(4005, 'offline');
        return;
      }
      // Oferta de uso único: consome no relay antes de encaminhar ao host
      this.sql.exec('DELETE FROM offers WHERE id = ?', offerId);
      sendJson(hostWs, {
        t: 'pair_req',
        pairReqId: att.pairReqId,
        offerId,
        offerSecret,
        deviceName: String(msg.deviceName || 'Celular Android').slice(0, 80),
        deviceModel: String(msg.deviceModel || '').slice(0, 80),
        platform: String(msg.platform || 'android').slice(0, 24),
      });
    }
  }

  async webSocketClose(ws) {
    const att = ws.deserializeAttachment() || {};
    if (att.role === 'host' && att.authed) {
      // Só notifica offline se nenhum outro host substituiu
      const active = this._findHostSocket();
      if (!active || active === ws) {
        for (const c of this._findClientSockets()) {
          sendJson(c, { t: 'host_status', online: false });
        }
      }
    } else if (att.role === 'client' && att.authed) {
      const hostWs = this._findHostSocket();
      const remaining = this._findClientSockets(att.deviceId).filter((c) => c !== ws);
      if (hostWs && remaining.length === 0) {
        sendJson(hostWs, { t: 'client_status', deviceId: att.deviceId, online: false });
      }
    }
  }

  async webSocketError(ws) {
    await this.webSocketClose(ws);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/health' || url.pathname === '/') {
      return new Response(JSON.stringify({ ok: true, service: 'crucible-relay', version: 1 }), {
        headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
      });
    }

    const parts = url.pathname.split('/').filter(Boolean);
    // /ws/host/:hostId | /ws/client/:hostId/:deviceId | /ws/pair/:hostId
    if (parts[0] === 'ws' && parts.length >= 3) {
      const role = parts[1];
      const hostId = parts[2];
      if (!['host', 'client', 'pair'].includes(role) || !SAFE_ID.test(hostId)) {
        return new Response('Invalid hostId or route', { status: 400 });
      }
      const id = env.RELAY_ROOM.idFromName(hostId);
      const stub = env.RELAY_ROOM.get(id);
      return stub.fetch(request);
    }

    return new Response('Not found', { status: 404 });
  },
};
